export const metadata = { title: "Privacy", description: "What Endstep collects and why." };

export default function Privacy() {
  return (
    <section style={{ maxWidth: 720 }}>
      <h1>Privacy</h1>
      <p className="meta">Last updated 16 December 2026</p>
      <h2>Reading the site</h2>
      <p>You can read every page without an account. We count visits with Umami, which does not use cookies or
        track you across sites. It records pages viewed, referrer, browser and country, in aggregate.</p>
      <p>When you click a buy link we note which marketplace and which card or deck, so we know which links are
        useful. Nothing that identifies you is stored with it.</p>
      <h2>Signing in</h2>
      <p>Sign-in uses Discord. We receive your Discord ID, username and avatar, and store them in your Endstep profile.
        We never see your Discord password or messages.</p>
      <h2>Edits</h2>
      <p>Edits are public. Each revision shows the profile that made it and when, so the history of every page can be checked.</p>
      <h2>Player data</h2>
      <p>Player pages list public tournament results: name, country, placings, decks and published prize money, taken
        from official coverage and other public sources. If you want a page corrected, merged or your name removed,
        email <a href="mailto:contact@endstep.wiki">contact@endstep.wiki</a> or open an issue on our <a href="https://github.com/cladds/endstep/issues">GitHub</a>.</p>
      <h2>Who processes data</h2>
      <p>Supabase (database and sign-in), Netlify (hosting and standard server logs), Umami (visit counts), Discord (sign-in).</p>
    </section>
  );
}
