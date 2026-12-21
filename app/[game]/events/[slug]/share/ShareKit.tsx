"use client";
import { useState } from "react";
import { useUser, isStaffRole } from "@/components/useUser";

// Staff-only wrapper for the share page. The text is public data anyway; this just keeps the page
// for people who post it.
export function StaffOnly({ children }: { children: React.ReactNode }) {
  const { role, ready } = useUser();
  if (!ready) return <p className="meta">Checking sign-in…</p>;
  if (!isStaffRole(role)) return <p className="meta">This page is for moderators and admins.</p>;
  return <>{children}</>;
}

/** A post in an editable box with a copy button and a live character count. */
export function PostBox({ label, text, max }: { label: string; text: string; max?: number }) {
  const [value, setValue] = useState(text);
  const [copied, setCopied] = useState(false);
  const n = [...value].length;
  return (
    <div className="panel">
      <p><strong>{label}</strong> <span className="meta">{n}{max ? ` / ${max}` : ""} characters{max && n > max ? " (too long)" : ""}</span></p>
      <textarea value={value} onChange={(e) => setValue(e.target.value)} rows={Math.min(18, value.split("\n").length + 1)} />
      <p>
        <button type="button" onClick={async () => { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </p>
    </div>
  );
}
