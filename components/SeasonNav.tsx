import Link from "@/components/Link";

/** Season picker: one tab per year with majors, newest first. `sub` keeps the same view ("/top-20"). */
export default function SeasonNav({ game, years, year, sub = "" }: { game: string; years: number[]; year: number; sub?: string }) {
  return (
    <nav className="sn-years" aria-label="Seasons">
      {years.map((y) => (
        <Link key={y} href={`/${game}/${y}${sub}`} className={y === year ? "on" : undefined} aria-current={y === year ? "page" : undefined}>{y}</Link>
      ))}
    </nav>
  );
}
