import Link from "next/link";

export const metadata = { title: "Terms", description: "The rules for using and editing Endstep." };

export default function Terms() {
  return (
    <section style={{ maxWidth: 720 }}>
      <h1>Terms</h1>
      <p className="meta">Last updated 16 December 2026</p>
      <p>Endstep is a free, unofficial fan wiki of trading card game results. Using it means you accept these terms.</p>
      <h2>The data</h2>
      <p>Results, placings and prize figures come from public sources and community edits. We check them, but they are
        provided as they are, without any guarantee. Every page links to its sources where we have them.</p>
      <h2>Editing</h2>
      <p>Add only what you believe is accurate, and give a source when you can. No abuse, spam or personal attacks.
        By editing you allow Endstep to publish your contribution. Moderators can revert or hide edits and suspend accounts.</p>
      <h2>Trademarks and images</h2>
      <p>Game names, logos and card images belong to their owners and are used for identification and commentary.
        Endstep is not affiliated with or endorsed by any publisher.</p>
      <h2>Links</h2>
      <p>Some links to card marketplaces earn us a commission. See <Link href="/disclosure">affiliate links</Link>.</p>
    </section>
  );
}
