-- search() never used search_items_doc: the term came from a CTE joined to search_items, so the LIKE
-- pattern was a join expression, and word_similarity() as a function isn't indexable. Every call scanned
-- and scored all ~27k rows (search('lex') 0.6-2.7s, timeouts under load). Compute the term once and
-- filter with indexable operators: LIKE '%t%' and t <% doc (word_similarity >= the threshold set in the body,
-- the same 0.45 as before). Same signature, ranking and MTG preview rule as 20261222100500_mtg_preview.
create or replace function public.search(q text, game text default null, n int default 20)
returns table (kind text, game_id text, url text, title text, subtitle text, score real)
language plpgsql stable
set search_path = public, extensions
as $$
declare t text := norm(left(q, 100));
begin
  if length(t) < 2 then return; end if;
  -- Supabase refuses this as a function SET clause, so set it for the transaction here
  perform set_config('pg_trgm.word_similarity_threshold', '0.45', true);
  return query
  select s.kind::text, s.game_id::text, s.url::text, s.title::text, s.subtitle::text,
         (greatest(similarity(s.doc, t), word_similarity(t, s.doc))
          + case when s.doc like t || '%' then 0.5 when s.doc like '% ' || t || '%' then 0.3 else 0 end
          + ln(1 + s.weight) / 20)::real as score
  from search_items s
  where (s.doc like '%' || t || '%' or t <% s.doc)
    and (search.game is null or s.game_id is null or s.game_id = search.game)
    and (s.game_id is null or s.game_id = search.game or exists (select 1 from games g where g.id = s.game_id and g.is_active))
  order by score desc
  limit least(greatest(n, 1), 50);
end $$;
grant execute on function public.search(text, text, int) to anon, authenticated;
