import { StudioHomeRoute } from '@/components/studio-home/routes';

/** /studio — My files; ?project=<id> for a project, ?view=favourites | templates | trash. */
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const view = one(params.view);
  return <StudioHomeRoute view={view === 'trash' || view === 'templates' || view === 'favourites' ? view : 'files'} projectId={one(params.project)} />;
}
