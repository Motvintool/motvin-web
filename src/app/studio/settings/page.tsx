import type { Metadata } from 'next';
import { StudioSettingsRoute } from '@/components/studio-home/routes';

export const metadata: Metadata = { title: 'Settings' };

/** /studio/settings — account, editor defaults, storage and transfer. */
export default function StudioSettingsPage() {
  return <StudioSettingsRoute />;
}
