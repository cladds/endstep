-- Public (anon) reads get the same 8s limit as signed-in users. With 3s, a burst of cold page
-- rebuilds after a deploy cancelled queries and served error pages instead of caching the page.
alter role anon set statement_timeout = '8s';
notify pgrst, 'reload config';
