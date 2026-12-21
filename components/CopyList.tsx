"use client";
import { useState } from "react";

// Copies the decklist as plain text, ready to paste into a marketplace wants list.
export default function CopyList({ text, label = "Copy decklist", event }: { text: string; label?: string; event?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="secondary" data-umami-event={event} onClick={async () => {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    }}>
      {done ? "Copied" : label}
    </button>
  );
}
