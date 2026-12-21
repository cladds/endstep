import { createClient } from "@supabase/supabase-js";

// Cookie-free anon client for public reads. Pages that use it (and not cookies) can be
// statically rendered and cached at the CDN (ISR), so most page views never run a function.
export function supabasePublic() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
