'use client';

import { useEffect } from 'react';

/** Catches any thrown error inside /app — so one bad page doesn't blank the whole area. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-xl font-semibold text-neutral-900">Something went wrong</h1>
      <p className="mt-2 text-sm text-neutral-600">
        The page couldn&apos;t load. This has been logged; please try again.
      </p>
      {error.digest && <p className="mt-1 text-xs text-neutral-400">Ref: {error.digest}</p>}
      <div className="mt-4 flex justify-center gap-2">
        <button type="button" onClick={reset} className="btn">Retry</button>
        <a href="/app" className="btn btn-primary">Back to home</a>
      </div>
    </div>
  );
}
