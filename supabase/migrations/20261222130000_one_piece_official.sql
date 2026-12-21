-- One Piece official play: Championship Finals tier, one archetype per leader card, and a log of
-- standings / rounds CSV uploads (Bandai TCG+ exports and the like). Builds on 20261221130000_one_piece.sql.

-- Level 2 of Bandai's ladder (one per region per season), between Worlds and Regionals
insert into tiers (game_id, id, label, sort) values ('op', 'finals', 'Championship Finals', 2)
on conflict do nothing;

-- Leaders are archetypes keyed by leader card id (archetypes.card_id, e.g. OP12-061); colours live in
-- attributes.colors. One live archetype per leader card, whichever importer creates it first
-- (both derive the id from the card id, see lib/import/op-leaders.ts).
create unique index if not exists archetypes_op_leader_card on archetypes (game_id, card_id)
  where game_id = 'op' and card_id is not null and deleted_at is null;

-- ---------- CSV uploads ----------
-- What was uploaded, by whom, with which column mapping. The file itself is not kept (only its
-- hash), and member numbers never reach the database. Revisions from an upload name it in their
-- summary ("upload <id>"), so moderators can see every row one file produced.
create table event_uploads (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  uploaded_by uuid not null default auth.uid() references profiles,
  kind text not null check (kind in ('standings', 'matches')),
  preset text,                         -- 'tcgplus', 'generic', 'custom'
  filename text,
  sha256 text not null,
  mapping jsonb not null default '{}', -- field -> header aliases used
  row_count int not null default 0,
  source_url text,
  created_at timestamptz not null default now()
);
create index on event_uploads (event_id);

alter table event_uploads enable row level security;
-- uploaders see their own, moderators see all; not public (it names who uploaded what before review)
create policy "own or staff read" on event_uploads for select to authenticated
  using (uploaded_by = auth.uid() or my_rank() >= 3);
-- the same people who can bulk import (autoconfirmed and up), as themselves only
create policy "trusted insert" on event_uploads for insert to authenticated
  with check (uploaded_by = auth.uid() and my_rank() >= 2);
