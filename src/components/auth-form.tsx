'use client';

import { createAuthClient } from 'better-auth/react';
import { Lock, Mail, User } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { PublicCard } from './public-card';

const client = createAuthClient();
type Mode = 'login' | 'signup' | 'forgot' | 'reset';
const TITLE = { login: 'loginTo', signup: 'createAccount', forgot: 'resetTitle', reset: 'resetTitle' } as const;
const BUTTON = { login: 'login', signup: 'signup', forgot: 'sendReset', reset: 'setPassword' } as const;

function friendlyError(error: { message?: string; code?: string; status?: number }, mode: Mode): string {
  const code = (error.code || '').toUpperCase();
  const status = error.status;
  if (status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (code.includes('INVALID') && code.includes('PASSWORD')) return 'Email or password is incorrect.';
  if (code.includes('INVALID_EMAIL_OR_PASSWORD')) return 'Email or password is incorrect.';
  if (code.includes('USER_NOT_FOUND')) return mode === 'login' ? 'No account with that email. Sign up first.' : 'Account not found.';
  if (code.includes('USER_ALREADY_EXISTS') || code.includes('EMAIL_ALREADY')) return 'Account already exists. Try logging in.';
  if (code.includes('EMAIL_NOT_VERIFIED')) return 'Email not verified yet. Check your inbox.';
  if (code.includes('PASSWORD_TOO_SHORT')) return 'Password must be at least 10 characters.';
  if (code.includes('WEAK_PASSWORD')) return 'Password too weak. Use at least 10 characters.';
  return error.message || 'Something went wrong. Try again.';
}

function Field({ icon, label, end, required = true, ...input }: { icon: ReactNode; label: string; end?: ReactNode; required?: boolean } & Omit<React.ComponentProps<'input'>, 'required'>) {
  return (
    <div className="relative text-neutral-500">
      <span className="absolute start-2.5 top-1/2 -translate-y-1/2">{icon}</span>
      <input className="input !mt-0 !h-8 !ps-8" placeholder={label} aria-label={label} required={required} {...input} />
      {end && <span className="absolute end-2.5 top-1/2 -translate-y-1/2 text-xs">{end}</span>}
    </div>
  );
}

export function AuthForm({ mode, next = '/app', token = '' }: { mode: Mode; next?: string; token?: string }) {
  const t = useTranslations('auth');
  const app = useTranslations('app')('name');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [note, setNote] = useState<{ key: 'checkEmail' | 'resetSent' | 'passwordSet'; message?: string; bad?: boolean }>();
  const query = next === '/app' ? '' : `?next=${encodeURIComponent(next)}`;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (k: string) => String(form.get(k) ?? '');
    const email = get('email');
    const password = get('password');
    setBusy(true);
    const result =
      mode === 'login' ? await client.signIn.email({ email, password })
      : mode === 'signup' ? await client.signUp.email({ email, password, name: get('name') || email.split('@')[0], callbackURL: next })
      : mode === 'forgot' ? await client.requestPasswordReset({ email, redirectTo: '/reset' })
      : await client.resetPassword({ newPassword: password, token });
    const { error, data } = result as { error?: { message?: string; code?: string; status?: number } | null; data?: { token?: string } | null };
    if (!error && (mode === 'login' || (mode === 'signup' && data?.token))) return window.location.assign(next);
    setBusy(false);
    if (error) {
      const message = friendlyError(error, mode);
      return setNote({ key: 'checkEmail', message, bad: true });
    }
    setNote({ key: mode === 'signup' ? 'checkEmail' : mode === 'forgot' ? 'resetSent' : 'passwordSet' });
  }

  const done = note && !note.bad;
  return (
    <PublicCard title={t(TITLE[mode], { app })} footer={
      mode === 'login' ? <>{t('noAccount')} <Link className="link" href={`/signup${query}`}>{t('signup')}</Link></>
        : <>{mode === 'signup' && t('haveAccount')} <Link className="link" href={`/login${query}`}>{t(mode === 'signup' ? 'login' : 'backToLogin')}</Link></>
    }>
      {done ? <p role="status" className="text-center">{t(note.key)}</p> : (
        <form onSubmit={submit} className="space-y-3">
          {mode === 'signup' && <Field icon={<User size={14} />} label={t('name')} name="name" autoComplete="name" required={false} />}
          {mode !== 'reset' && <Field icon={<Mail size={14} />} label={t('email')} name="email" type="email" autoComplete="email" autoFocus />}
          {mode !== 'forgot' && (
            <Field icon={<Lock size={14} />} label={t(mode === 'login' ? 'password' : 'newPassword')} name="password" type={visible ? 'text' : 'password'}
              minLength={mode === 'login' ? undefined : 10} autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              end={<button type="button" className="hover:text-neutral-900" onClick={() => setVisible(!visible)}>{t(visible ? 'hide' : 'show')}</button>} />
          )}
          {mode === 'login' && <p className="text-end text-xs"><Link className="text-neutral-600 hover:text-neutral-900" href="/forgot">{t('forgot')}</Link></p>}
          {note?.bad && <p role="alert" className="text-red-600 text-sm">{note.message || t('failed')}</p>}
          <button className="btn !h-8 w-full" disabled={busy}>{busy ? '…' : t(BUTTON[mode])}</button>
        </form>
      )}
    </PublicCard>
  );
}
