-- Players claim their own page. A moderator checks the evidence and approves.
-- See docs/PROFILES.md.

alter table players add column claimed_by uuid references profiles on delete set null;
create unique index players_claimed_by_key on players (claimed_by) where claimed_by is not null;

create table player_claims (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players,
  profile_id uuid not null references profiles on delete cascade,
  code text not null,
  methods text[] not null default '{}',
  evidence jsonb not null default '{}',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'revoked')),
  decided_by uuid references profiles,
  decided_at timestamptz,
  reason text,
  created_at timestamptz not null default now()
);
create unique index on player_claims (player_id) where status in ('pending', 'approved');
create unique index on player_claims (profile_id) where status in ('pending', 'approved');
create index on player_claims (status) where status = 'pending';

alter table player_claims enable row level security;
create policy "own or staff read" on player_claims for select
  using (profile_id = auth.uid() or my_rank() >= 3);
-- no write policies: submit_claim and decide_claim only

-- Stable per user and player, so the code shown before submitting matches the one stored.
create function claim_code(p_player uuid) returns text
language sql stable security definer set search_path = public as $$
  select 'ENDSTEP-' || upper(substr(md5(p_player::text || coalesce(auth.uid()::text, '') || 'endstep-claim'), 1, 6))
$$;

create function submit_claim(p_player uuid, p_methods text[], p_evidence jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  cid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to claim a profile.'; end if;
  if not exists (select 1 from players where id = p_player and deleted_at is null) then
    raise exception 'Player not found.';
  end if;
  if exists (select 1 from players where id = p_player and claimed_by is not null) then
    raise exception 'This profile has already been claimed. If it is yours, tell us in #reports on Discord.';
  end if;
  if exists (select 1 from player_claims where player_id = p_player and status = 'pending') then
    raise exception 'Someone already has a claim waiting on this profile.';
  end if;
  if exists (select 1 from player_claims where profile_id = auth.uid() and status in ('pending', 'approved')) then
    raise exception 'Your account already has a claim. One player page per account.';
  end if;
  if coalesce(array_length(p_methods, 1), 0) = 0 then
    raise exception 'Pick at least one way to prove it is you.';
  end if;

  insert into player_claims (player_id, profile_id, code, methods, evidence)
  values (p_player, auth.uid(), claim_code(p_player), p_methods, coalesce(p_evidence, '{}'))
  returning id into cid;
  return cid;
end $$;

create function decide_claim(p_claim uuid, p_decision text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  c player_claims;
begin
  if my_rank() < 3 then raise exception 'Only moderators can decide claims.'; end if;
  if p_decision not in ('approved', 'rejected', 'revoked') then raise exception 'Bad decision.'; end if;
  select * into c from player_claims where id = p_claim for update;
  if c.id is null then raise exception 'Claim not found.'; end if;

  update player_claims
    set status = p_decision, decided_by = auth.uid(), decided_at = now(), reason = p_reason
    where id = p_claim;

  if p_decision = 'approved' then
    update players set claimed_by = c.profile_id where id = c.player_id;
  elsif p_decision = 'revoked' then
    update players set claimed_by = null where id = c.player_id and claimed_by = c.profile_id;
  end if;
end $$;

revoke all on function submit_claim(uuid, text[], jsonb) from public, anon;
revoke all on function decide_claim(uuid, text, text) from public, anon;
grant execute on function submit_claim(uuid, text[], jsonb) to authenticated;
grant execute on function decide_claim(uuid, text, text) to authenticated;
grant execute on function claim_code(uuid) to authenticated;

-- Revisions: claimed_by can never be set through an edit, and a verified owner's edits to their
-- own page go live, as long as they leave the identity fields alone.
create or replace function revisions_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  author_rank int;
  cur players;
  owner_edit boolean := false;
begin
  new.reviewer_id := null;
  new.reviewed_at := null;

  if new.entity_kind = 'player' then
    new.data := new.data - 'claimed_by';
  end if;

  -- importer (service role): it names the author and takes that author's status
  if auth.uid() is null and coalesce(auth.role(), '') = 'service_role' then
    if new.author_id is null then
      raise exception 'service role revisions must set author_id';
    end if;
    select case role when 'user' then 1 when 'autoconfirmed' then 2
                     when 'moderator' then 3 when 'admin' then 4 end
      into author_rank from profiles where id = new.author_id;
    new.status := case when coalesce(author_rank, 0) >= 2 then 'approved' else 'pending' end;
    return new;
  end if;

  new.author_id := auth.uid();

  if new.entity_kind = 'player' then
    select * into cur from players where id = new.entity_id;
    owner_edit := cur.id is not null
      and cur.claimed_by = auth.uid()
      and coalesce(new.data->>'name', cur.name) = cur.name
      and coalesce(new.data->>'slug', cur.slug) = cur.slug
      and coalesce(new.data->>'gem_id', cur.gem_id, '') = coalesce(cur.gem_id, '')
      and not (new.data ? 'deleted_at' and new.data->>'deleted_at' is not null);
  end if;

  new.status := case when my_rank() >= 2 or owner_edit then 'approved' else 'pending' end;
  return new;
end $$;

-- Evidence screenshots: private bucket, one folder per user.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('claim-evidence', 'claim-evidence', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "claim evidence upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'claim-evidence' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "claim evidence read own or staff" on storage.objects for select to authenticated
  using (bucket_id = 'claim-evidence' and ((storage.foldername(name))[1] = auth.uid()::text or public.my_rank() >= 3));
