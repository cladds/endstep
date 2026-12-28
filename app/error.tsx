"use client";

import Link from "@/components/Link";
import { useEffect } from "react";

// Shown when a page throws. A digest means the server render failed, usually the database taking too long;
// without one the page broke in the browser.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="status-page">
      <p className="status-code">{error.digest ? "Timeout" : "Error"}</p>
      <h1>This page didn&apos;t load</h1>
      <p>{error.digest ? "The database was too slow to answer. It usually works on a second try." : "Something on this page broke in your browser. Try again, or reload the page."}</p>
      <p className="status-actions">
        <button type="button" onClick={() => reset()}>Try again</button>
        <Link href="/">Home</Link>
      </p>
      {error.digest && <p className="meta">Error {error.digest}</p>}
    </div>
  );
}
