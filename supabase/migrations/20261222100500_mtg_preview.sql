-- Magic as a hidden preview: deck colours on results, and search leaving out games that aren't live.

-- Colours of a deck in WUBRG order ("UR", "" for colourless), set by importers from the cards. Null
-- when unknown or the game has no colours. Written through revisions like every other result column.
alter table results add column if not exists colors text check (colors ~ '^W?U?B?R?G?$');

-- search(): same as before, plus rows of games with is_active false are left out (their pages work
-- by URL but aren't linked until launch). Players and teams have no game and always show.
create or replace function public.search(q text, game text default null, n int default 20)
returns table (kind text, game_id text, url text, title text, subtitle text, score real)
language sql stable set search_path = public, extensions as $$
  with term as (select norm(left(q, 100)) as t)
  select s.kind, s.game_id, s.url, s.title, s.subtitle,
         (greatest(similarity(s.doc, term.t), word_similarity(term.t, s.doc))
          + case when s.doc like term.t || '%' then 0.5 when s.doc like '% ' || term.t || '%' then 0.3 else 0 end
          + ln(1 + s.weight) / 20)::real as score
  from search_items s, term
  where length(term.t) >= 2
    and (s.doc like '%' || term.t || '%' or word_similarity(term.t, s.doc) > 0.45)
    and (game is null or s.game_id is null or s.game_id = game)
    and (s.game_id is null or s.game_id = game or exists (select 1 from games g where g.id = s.game_id and g.is_active))
  order by score desc
  limit least(greatest(n, 1), 50)
$$;
grant execute on function public.search(text, text, int) to anon, authenticated;
