'use client';

import { useEffect } from 'react';
import './globals.css';

const RELOADED = 'chunk-reload';

/**
 * Errors that escape every other boundary. A deploy replaces the script files, so a page loaded just before it
 * can ask for one that is gone: that is fixed by loading the page again, once.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error(error);
    if (error.name !== 'ChunkLoadError' && !error.message?.startsWith('Failed to load chunk')) return;
    // The time of the last try stops a file that stays missing from reloading the page forever.
    if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < 60_000) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
    location.reload();
  }, [error]);

  return (
    <html lang="en">
      <body>
        <div className="mx-auto max-w-lg px-4 py-24 text-center">
          <h1 className="text-xl font-semibold text-neutral-900">This page couldn&apos;t load</h1>
          <p className="mt-2 text-sm text-neutral-600">The app may have just been updated. Reload to try again.</p>
          <p className="mt-1 break-words text-xs text-neutral-400">{error.digest ? `Ref: ${error.digest}` : error.message}</p>
          <button type="button" className="btn mt-4" onClick={() => location.reload()}>Reload</button>
        </div>
      </body>
    </html>
  );
}
