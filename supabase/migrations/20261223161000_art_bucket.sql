-- Hero art crops (scripts/art/crop-archetypes.ts): a public Storage bucket for face and banner WebPs.
-- Public read through the bucket's public URL; writes only with the service role (bypasses RLS),
-- so no storage.objects policies are added. Files are named with a content hash and uploaded with
-- a one-year Cache-Control.
--
-- No archetype columns: pages find a crop through lib/art-manifest.json (keyed by the card scan
-- URL they already select), so archetypes stays a revisions-only wiki table and no query has to
-- select a column that might not exist yet.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('art', 'art', true, 1048576, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
