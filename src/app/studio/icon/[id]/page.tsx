import { StudioFileRoute } from '@/components/studio-home/routes';

/** /studio/icon/<id> — opens one of your saved icons in the Icons editor. */
export default async function StudioIconPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StudioFileRoute id={id} />;
}
