import { supabaseServer } from "@/lib/supabase/server";

// Moderators and admins run the review queue.
export async function isStaff(): Promise<boolean> {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return data?.role === "admin" || data?.role === "moderator";
}
