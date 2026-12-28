import Link from "@/components/Link";

// Shown in place of any interactive control when signed out. Same words and tracking everywhere.
export default function SignInPrompt({ action, next, feature }: { action: string; next: string; feature: string }) {
  return (
    <p className="signin-prompt">
      <Link href={`/login?next=${encodeURIComponent(next)}`} data-umami-event="signin-prompt" data-umami-event-feature={feature}>Sign in with Discord</Link>{" "}
      to {action}. We never post for you.
    </p>
  );
}
