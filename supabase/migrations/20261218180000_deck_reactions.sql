-- Deck reactions: a private thumbs up or down and tags per signed-in user. Only totals are public.
-- Not wiki content, so these skip revisions.
create table deck_votes (
  result_id uuid not null references results on delete cascade,
  profile_id uuid not null references profiles on delete cascade,
  vote smallint not null check (vote in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (result_id, profile_id)
);
create table deck_tags (
  result_id uuid not null references results on delete cascade,
  profile_id uuid not null references profiles on delete cascade,
  tag text not null check (tag in ('fun', 'toxic', 'budget', 'spicy', 'beginner')),
  created_at timestamptz not null default now(),
  primary key (result_id, profile_id, tag)
);
create index deck_tags_profile_day on deck_tags (profile_id, created_at);
create index deck_votes_profile_day on deck_votes (profile_id, created_at);

alter table deck_votes enable row level security;
alter table deck_tags enable row level security;
-- each user sees only their own rows; writes only through react()
create policy "own votes" on deck_votes for select using (profile_id = auth.uid());
create policy "own tags" on deck_tags for select using (profile_id = auth.uid());

-- public totals, no profile ids. Owned by postgres so it reads past RLS; counts only.
create view deck_reaction_totals as
select result_id,
  count(*) filter (where vote = 1) as ups,
  count(*) filter (where vote = -1) as downs,
  0::bigint as fun, 0::bigint as toxic, 0::bigint as budget, 0::bigint as spicy, 0::bigint as beginner
from deck_votes group by result_id
union all
select result_id, 0, 0,
  count(*) filter (where tag = 'fun'), count(*) filter (where tag = 'toxic'), count(*) filter (where tag = 'budget'),
  count(*) filter (where tag = 'spicy'), count(*) filter (where tag = 'beginner')
from deck_tags group by result_id;

create view deck_reactions as
select result_id, sum(ups)::int ups, sum(downs)::int downs, sum(fun)::int fun, sum(toxic)::int toxic,
  sum(budget)::int budget, sum(spicy)::int spicy, sum(beginner)::int beginner
from deck_reaction_totals group by result_id;

revoke all on deck_reaction_totals from anon, authenticated;
grant select on deck_reactions to anon, authenticated;

-- kind: 'up' | 'down' | a tag. on = add or remove.
create or replace function public.react(p_result uuid, p_kind text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  today int;
begin
  if me is null then raise exception 'Sign in to react to decks.'; end if;
  if not exists (select 1 from profiles where id = me and (created_at < now() - interval '1 day' or my_rank() >= 2)) then
    raise exception 'New accounts can react after their first day.';
  end if;
  if not exists (select 1 from results r join events e on e.id = r.event_id
                 where r.id = p_result and r.deleted_at is null and coalesce(e.start_date, current_date) <= current_date) then
    raise exception 'That deck can''t be rated.';
  end if;
  select (select count(*) from deck_votes where profile_id = me and created_at > now() - interval '1 day')
       + (select count(*) from deck_tags where profile_id = me and created_at > now() - interval '1 day') into today;
  if p_on and today >= 200 then raise exception 'That''s a lot of reactions for one day. Try again tomorrow.'; end if;

  if p_kind in ('up', 'down') then
    if p_on then
      insert into deck_votes (result_id, profile_id, vote) values (p_result, me, case p_kind when 'up' then 1 else -1 end)
      on conflict (result_id, profile_id) do update set vote = excluded.vote, created_at = now();
    else
      delete from deck_votes where result_id = p_result and profile_id = me;
    end if;
  elsif p_kind in ('fun', 'toxic', 'budget', 'spicy', 'beginner') then
    if p_on then insert into deck_tags (result_id, profile_id, tag) values (p_result, me, p_kind) on conflict do nothing;
    else delete from deck_tags where result_id = p_result and profile_id = me and tag = p_kind; end if;
  else
    raise exception 'Unknown reaction.';
  end if;
end $$;

revoke all on function public.react(uuid, text, boolean) from public, anon;
grant execute on function public.react(uuid, text, boolean) to authenticated;
