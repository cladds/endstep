"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

// Header menu for phones and tablets. On desktop the button is hidden and the panel
// renders inline (display: contents), so the header looks the same as before.
export default function MobileMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <>
      <button type="button" className="menu-btn" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen((o) => !o)}>
        <span className="menu-icon" aria-hidden="true" />
        {open ? "Close" : "Menu"}
      </button>
      <div id="site-menu" className={open ? "site-menu open" : "site-menu"}>{children}</div>
    </>
  );
}
