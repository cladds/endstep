-- The project enables RLS on new tables automatically; legality_statuses needs public read.
create policy "public read" on legality_statuses for select using (true);
