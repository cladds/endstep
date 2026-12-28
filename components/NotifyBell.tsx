"use client";
import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { useUser } from "@/components/useUser";
import { supabaseBrowser } from "@/lib/supabase/client";

// Header link to /following with the unread alert count. Nothing shows when signed out.
export default function NotifyBell() {
  const { user } = useUser();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) { setUnread(0); return; }
    supabaseBrowser().from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).is("read_at", null)
      .then(({ count }) => setUnread(count ?? 0));
  }, [user]);

  if (!user) return null;
  const label = unread ? `Following, ${unread} new` : "Following";
  return (
    <Link href="/following" aria-label={label} title={label} className="notify-bell" style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4 }}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
        <path d="M12 2a6 6 0 0 0-6 6v4.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V8a6 6 0 0 0-6-6Zm0 20a3 3 0 0 0 2.8-2H9.2a3 3 0 0 0 2.8 2Z" />
      </svg>
      {unread > 0 && (
        <span style={{ background: "var(--red)", color: "var(--white)", borderRadius: 9, fontSize: 11, fontWeight: 700, lineHeight: "18px", minWidth: 18, padding: "0 5px", textAlign: "center" }}>
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}
