"use client";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ComponentProps } from "react";

// The site's only link. next/link prefetches every link that scrolls into view, and one prefetch of an
// uncached page is a full render (12 to 14 database reads): a long table could stall the database for
// everyone. This one prefetches only the link someone is about to open: the mouse rests on it, or a
// finger lands and doesn't scroll. lib/link.test.ts fails if a file imports next/link directly.

const DWELL_MS = 65; // sweeping the mouse down a table or starting a scroll doesn't count
// pages only: /go logs a click, /api and files aren't pages
const isPage = (h: unknown): h is string => typeof h === "string" && /^\/(?!\/|go\b|api\/)/.test(h) && !/\.\w{2,4}(\?|$)/.test(h);

export default function Link({ onMouseEnter, onMouseLeave, onTouchStart, onTouchMove, ...props }: ComponentProps<typeof NextLink>) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = () => clearTimeout(timer.current);
  const start = () => {
    stop();
    const { href } = props;
    if (isPage(href)) timer.current = setTimeout(() => router.prefetch(href), DWELL_MS);
  };
  useEffect(() => stop, []);
  return (
    <NextLink {...props} prefetch={false}
      onMouseEnter={(e) => { onMouseEnter?.(e); start(); }}
      onMouseLeave={(e) => { onMouseLeave?.(e); stop(); }}
      onTouchStart={(e) => { onTouchStart?.(e); start(); }}
      onTouchMove={(e) => { onTouchMove?.(e); stop(); }} />
  );
}
