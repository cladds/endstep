// Glicko-2 (Glickman 2012, "Example of the Glicko-2 system"). Ratings are kept on the
// familiar Glicko scale (1500 / 350) and converted to the internal scale per update.

export const SCALE = 173.7178;
export const DEFAULT_RATING = 1500;
export const DEFAULT_RD = 350;
export const DEFAULT_VOL = 0.06;
export const MAX_RD = 350;

export type Rating = { rating: number; rd: number; vol: number };
/** One game in a rating period: the opponent's pre-period rating and the score (1 win, 0.5 draw, 0 loss). */
export type Game = { opp: Rating; score: number };

export const fresh = (): Rating => ({ rating: DEFAULT_RATING, rd: DEFAULT_RD, vol: DEFAULT_VOL });

const g = (phi: number) => 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
const E = (mu: number, muj: number, phij: number) => 1 / (1 + Math.exp(-g(phij) * (mu - muj)));

/** RD after `periods` rating periods without games (step 6 alone), capped at MAX_RD. */
export function idle(p: Rating, periods = 1): Rating {
  if (periods <= 0) return p;
  const phi = p.rd / SCALE;
  const rd = Math.min(MAX_RD, SCALE * Math.sqrt(phi * phi + periods * p.vol * p.vol));
  return { ...p, rd };
}

/** Rate one player over one rating period. No games means the RD grows by one period. */
export function rate(p: Rating, games: Game[], tau = 0.5): Rating {
  if (!games.length) return idle(p);
  const mu = (p.rating - DEFAULT_RATING) / SCALE;
  const phi = p.rd / SCALE;
  const sigma = p.vol;

  // steps 3 and 4: estimated variance v and improvement delta
  let vInv = 0, sum = 0;
  for (const { opp, score } of games) {
    const muj = (opp.rating - DEFAULT_RATING) / SCALE, phij = opp.rd / SCALE;
    const gj = g(phij), e = E(mu, muj, phij);
    vInv += gj * gj * e * (1 - e);
    sum += gj * (score - e);
  }
  const v = 1 / vInv;
  const delta = v * sum;

  // step 5: new volatility, Illinois algorithm
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (tau * tau);
  };
  const EPS = 1e-6;
  let A = a, B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A), fB = f(B);
  for (let i = 0; Math.abs(B - A) > EPS && i < 100; i++) {
    const C = A + ((A - B) * fA) / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2);

  // steps 6 to 8
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;
  return { rating: DEFAULT_RATING + SCALE * muNew, rd: Math.min(MAX_RD, SCALE * phiNew), vol };
}
