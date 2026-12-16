"use client";
import { useState } from "react";

// Copies the decklist as plain text, ready to paste into a marketplace wants list.
export default function CopyList({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="secondary" onClick={async () => {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    }}>
      {done ? "Copied" : "Copy decklist"}
    </button>
  );
}
