-- Which events have been posted where, so the results-announce job posts each event once per channel.
-- Written by the job with the service role only. The job inserts the row before posting (the primary
-- key stops a second run from posting twice), fills posted_at and message_id after, and deletes the
-- row again if the post fails.
create table event_announcements (
  event_id uuid not null references events on delete cascade,
  channel text not null,             -- 'discord-results'
  posted_at timestamptz,             -- null while the post is in flight
  message_id text,                   -- Discord message id, to edit or delete it later
  created_at timestamptz not null default now(),
  primary key (event_id, channel)
);
alter table event_announcements enable row level security;
create policy "staff read" on event_announcements for select
  using (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')));
