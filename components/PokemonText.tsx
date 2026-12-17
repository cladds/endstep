// Pokémon card text: attack lines start with their energy cost, stored either run together
// ("PsychicPsychicColorless Miracle Force 190") or spaced with a dot ("Psychic Psychic · Miracle Force 190").
const ENERGY = ["Grass", "Fire", "Water", "Lightning", "Psychic", "Fighting", "Darkness", "Metal", "Fairy", "Dragon", "Colorless", "Free"];
const COST = new RegExp(`^((?:(?:${ENERGY.join("|")})\\s*)+)(?:·\\s*)?(.*)$`);

export default function PokemonText({ text }: { text: string }) {
  return (
    <div className="card-text">
      {text.split("\n").map((line, i) => {
        const m = line.match(COST);
        if (!m) {
          const ab = line.match(/^(Ability|Poké-Power|Poké-Body|Ancient Trait): ([^.]+)\.\s*(.*)$/);
          return ab ? <p key={i}><strong>{ab[1]}: {ab[2]}</strong> {ab[3]}</p> : <p key={i}>{line}</p>;
        }
        const cost = m[1].match(new RegExp(ENERGY.join("|"), "g")) ?? [];
        const [, name, dmg, rest] = m[2].match(/^([^.]*?)(?:\s+(\d+[+×x-]?))?(?:\.\s*(.*))?$/) ?? [, m[2], "", ""];
        return (
          <p key={i}>
            <span className="energy-cost">{cost.map((e, j) => <span key={j} className={`energy e-${e.toLowerCase()}`} title={e}>{e === "Colorless" ? "C" : e[0]}</span>)}</span>{" "}
            <strong>{name}</strong>{dmg && <strong className="dmg"> {dmg}</strong>}{rest && <> {rest}</>}
          </p>
        );
      })}
    </div>
  );
}
