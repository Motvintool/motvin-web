'use client';

import { countOf } from '@/lib/inspirations/listing';
import { useState } from 'react';
import type { Platform } from '@/lib/inspirations/types';
import { PlayEmpty } from './PlayEmpty';
import { RequestAppModal } from './RequestAppModal';

/**
 * The search page with no results at all: the playful empty state
 * (PlayEmpty), whose next step is requesting the app that was searched for.
 */
export function SearchEmpty({ query, platform, inText, children }: {
  query: string;
  platform: Platform;
  /** The same words found as text in this platform's screenshots: offered first, with how many, in place of a dead end. */
  inText?: { count: number; href: string } | null;
  children?: React.ReactNode;
}) {
  const [requesting, setRequesting] = useState(false);

  return (
    <PlayEmpty
      title={<>Nothing matched “{query}”</>}
      description="Try a broader phrase, or ask us to add the app you're after."
      action={
        inText?.count
          ? { label: `Text in Screenshot · ${countOf(inText.count, 'screen', 'screens')}`, href: inText.href }
          : { label: 'Request an app', onClick: () => setRequesting(true) }
      }
    >
      {children}
      {requesting && <RequestAppModal initialName={query} initialPlatform={platform} onClose={() => setRequesting(false)} />}
    </PlayEmpty>
  );
}
