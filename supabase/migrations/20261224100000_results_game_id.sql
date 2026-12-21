-- results.game_id: the game of the result's event, kept in step by trigger, so per-game reads
-- filter results directly instead of joining every result to events first.
-- Backfill runs separately in batches (see scripts/sql/backfill-results-game-id.sql), then the
-- index is built. Revisions don't carry game_id: the trigger fills it on every insert and update.

alter table public.results add column if not exists game_id text references public.games(id);

create or replace function public.results_set_game_id() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.event_id is distinct from old.event_id or new.game_id is null then
    select e.game_id into new.game_id from public.events e where e.id = new.event_id;
  end if;
  return new;
end $$;

drop trigger if exists results_set_game_id on public.results;
create trigger results_set_game_id before insert or update on public.results
  for each row execute function public.results_set_game_id();
