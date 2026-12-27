import RatingsBoard, { ratingsMetadata } from "@/components/RatingsBoard";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game } = await params;
  return ratingsMetadata(game);
}

export default async function Ratings({ params }: { params: Params }) {
  const { game } = await params;
  return <RatingsBoard game={game} />;
}
