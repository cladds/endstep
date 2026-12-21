-- Follows and notifications. Private per user, not wiki content, so no revisions.
-- target_id is text so one table covers uuids (players, archetypes, events) and game ids ('fab').
create table follows (
  user_id uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('player', 'archetype', 'event', 'game')),
  target_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);
create index follows_target on follows (kind, target_id);
create index follows_user_day on follows (user_id, created_at);

alter table follows enable row level security;
-- each user sees only their own rows; writes only through toggle_follow()
create policy "own follows" on follows for select using (user_id = auth.uid());

-- public follower counts, no user ids. Owned by postgres so it reads past RLS; counts only.
create view follow_counts as
select kind, target_id, count(*)::int as followers from follows group by kind, target_id;
grant select on follow_counts to anon, authenticated;

-- Flips a follow on or off. Returns true when the caller now follows the target.
create or replace function public.toggle_follow(p_kind text, p_target text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  found_target boolean;
begin
  if me is null then raise exception 'Sign in to follow.'; end if;

  if exists (select 1 from follows where user_id = me and kind = p_kind and target_id = p_target) then
    delete from follows where user_id = me and kind = p_kind and target_id = p_target;
    return false;
  end if;

  if (select count(*) from follows where user_id = me and created_at > now() - interval '1 day') >= 500 then
    raise exception 'Too many follows for one day. Try again tomorrow.';
  end if;
  if (select count(*) from follows where user_id = me) >= 5000 then
    raise exception 'You follow 5,000 things already. Unfollow some first.';
  end if;

  -- plpgsql ends an IF condition at the first THEN, so the CASE goes in a variable
  found_target := case p_kind
    when 'player' then exists (select 1 from players where id::text = p_target and deleted_at is null)
    when 'archetype' then exists (select 1 from archetypes where id::text = p_target and deleted_at is null)
    when 'event' then exists (select 1 from events where id::text = p_target and deleted_at is null)
    when 'game' then exists (select 1 from games where id = p_target)
    else false
  end;
  if not found_target then
    raise exception 'Nothing to follow there.';
  end if;

  insert into follows (user_id, kind, target_id) values (me, p_kind, p_target) on conflict do nothing;
  return true;
end $$;

revoke all on function public.toggle_follow(text, text) from public, anon;
grant execute on function public.toggle_follow(text, text) to authenticated;

-- Alerts written by the notify-follows job (service role). Users read and mark their own.
-- dedupe_key stops a rerun of the job from sending the same alert twice, e.g. 'top8:<result id>'.
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles on delete cascade,
  kind text not null,
  payload jsonb not null default '{}',
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_user_recent on notifications (user_id, created_at desc);
create index notifications_unread on notifications (user_id) where read_at is null;

alter table notifications enable row level security;
create policy "own notifications" on notifications for select using (user_id = auth.uid());
-- no insert, update or delete policies: inserts come from the service role, reads are marked through the rpc

create or replace function public.mark_notifications_read()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return 0; end if;
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;
