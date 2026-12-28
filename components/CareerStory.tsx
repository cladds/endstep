import Link from "@/components/Link";
import type { Career } from "@/lib/career";
import type { Part, Sentence } from "@/lib/story";

const part = (p: Part, i: number) => (p.href ? <Link key={i} href={p.href}>{p.text}</Link> : <span key={i}>{p.text}</span>);
const line = (s: Sentence) => s.map(part);

/** Generated career opener and chapter links at the top of a notable player's page. */
export default function CareerStory({ story }: { story: Career }) {
  return (
    <section className="cs" aria-label="Career">
      <p className="cs-lede">{story.opener.map((s, i) => <span key={i}>{i > 0 && " "}{line(s)}</span>)}</p>
      <ol className="cs-chapters">
        {story.chapters.map((c, i) => (
          <li key={c.key}>
            <span className="cs-n" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
            <span className="cs-title">{c.title}</span>
            <span className="cs-lead">{part(c.lead, 0)}</span>
            <span className="cs-detail">{line(c.detail)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
