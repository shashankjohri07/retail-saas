'use client';

import { useTranslations } from 'next-intl';
import { createContext, startTransition, useActionState, useContext, useEffect, type ReactNode } from 'react';
import type { State } from '@/app/actions';
import { toast } from './toaster';

export type Action = (state: State, form: FormData) => Promise<State>;

const Pending = createContext(false);

export function Submit({ children, className = 'btn', disabled }: { children: ReactNode; className?: string; disabled?: boolean }) {
  const pending = useContext(Pending);
  return <button className={className} disabled={pending || disabled}>{children}</button>;
}

/** Runs a server action, keeps what was typed when it fails, and announces success. */
export function useAction(action: Action, onDone?: (state: State) => void) {
  const t = useTranslations();
  const [state, submit, pending] = useActionState(action, {});
  useEffect(() => {
    if (!state.ok) return;
    if (!state.link && !state.lookup) toast(state.message ? t(`account.${state.message}`) : t('saved'));
    onDone?.(state);
    // Only a new result should announce itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    // React clears a form after its `action` runs, which would lose what was typed when there is an error.
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => submit(data));
  };
  return { state, pending, onSubmit, error: state.error && t(`errors.${state.error}`) };
}

export function ActionForm({ action, onDone, className = 'space-y-3', children }: {
  action: Action; onDone?: (state: State) => void; className?: string; children: ReactNode;
}) {
  const { pending, onSubmit, error } = useAction(action, onDone);
  return (
    <form className={className} onSubmit={onSubmit}>
      <Pending value={pending}>{children}</Pending>
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </form>
  );
}
