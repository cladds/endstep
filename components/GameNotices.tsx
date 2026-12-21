"use client";
import { usePathname } from "next/navigation";
import { gameConfig } from "@/lib/games";

// Publisher notices for the game in the URL (e.g. Wizards' Fan Content Policy line on /mtg pages).
export default function GameNotices() {
  const seg = usePathname().split("/")[1] ?? "";
  const notices = gameConfig(seg).notices ?? [];
  if (!notices.length) return null;
  return <>{notices.map((n) => <p key={n} className="game-notice">{n}</p>)}</>;
}
