"use client";
import { useEffect, useState } from "react";
import { countdownText } from "@/lib/ticker";

// Days to an event start, from the visitor's own date. The server renders the text as of its last
// build (pages are cached for up to a day), and this corrects it in the browser.
export default function Countdown({ start, initial }: { start: string; initial: string | null }) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    setText(countdownText(start, local));
  }, [start]);
  if (!text) return null;
  return <span className="tk-count">{text}</span>;
}
