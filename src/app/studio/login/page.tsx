import type { Metadata } from 'next';
import { StudioLogin } from '@/components/studio-home/common';

export const metadata: Metadata = { title: 'Log in' };

/** /studio/login — sign in to Motvin Studio, then back to `?next=` (a Studio page) or My files. */
export default async function StudioLoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <StudioLogin next={typeof next === 'string' ? next : null} />;
}
