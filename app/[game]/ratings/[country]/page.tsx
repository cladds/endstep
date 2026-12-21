import RatingsBoard, { ratingsMetadata } from "@/components/RatingsBoard";

// country filter as its own path so every view stays cacheable
export const revalidate = 3600;
export const dynamicParams = true;
export function generateStaticParams() { return []; }

type Params = Promise<{ game: string; country: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game, country } = await params;
  return ratingsMetadata(game, country);
}

export default async function CountryRatings({ params }: { params: Params }) {
  const { game, country } = await params;
  return <RatingsBoard game={game} country={country} />;
}
