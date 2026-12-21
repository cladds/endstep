"use client";

import Link from "next/link";
import { useEffect } from "react";

// Shown when a page throws while rendering, usually the database taking too long.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="status-page">
      <p className="status-code">Timeout</p>
      <h1>This page didn&apos;t load</h1>
      <p>The database was too slow to answer. It usually works on a second try.</p>
      <p className="status-actions">
        <button type="button" onClick={() => reset()}>Try again</button>
        <Link href="/">Home</Link>
      </p>
      {error.digest && <p className="meta">Error {error.digest}</p>}
    </div>
  );
}
