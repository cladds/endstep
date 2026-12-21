import RatingsBoard, { ratingsMetadata } from "@/components/RatingsBoard";

export const revalidate = 3600;

type Params = Promise<{ game: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game } = await params;
  return ratingsMetadata(game);
}

export default async function Ratings({ params }: { params: Params }) {
  const { game } = await params;
  return <RatingsBoard game={game} />;
}
