-- Official event page / registration link, for upcoming events and the calendar.
alter table events add column if not exists info_url text;
create index if not exists events_upcoming on events (game_id, start_date) where deleted_at is null;
