import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { acceptInvitation, signOut } from '@/app/actions';
import { ActionForm, Submit } from '@/components/action-form';
import { PublicCard } from '@/components/public-card';
import { getUser } from '@/lib/session';
import { findInvitation } from '@/modules/platform';

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [t, found, user] = await Promise.all([getTranslations(), findInvitation(token), getUser()]);
  if (!found) {
    return <PublicCard title={t('invite.badTitle')}><p className="text-center">{t('errors.inviteInvalid')}</p></PublicCard>;
  }
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <PublicCard title={t('invite.title', { business: found.businessName })}>
      <div className="space-y-4 text-center">
        <p>{t('invite.as', { role: found.roleName, email: found.email })}</p>
        {!user ? (
          <>
            <p className="text-neutral-500">{t('invite.loginFirst')}</p>
            <Link className="btn !h-8 w-full" href={`/signup?next=${next}`}>{t('auth.signup')}</Link>
            <Link className="btn-quiet !h-8 w-full" href={`/login?next=${next}`}>{t('auth.login')}</Link>
          </>
        ) : user.email === found.email ? (
          <ActionForm action={acceptInvitation}><input type="hidden" name="token" value={token} /><Submit className="btn !h-8 w-full">{t('actions.accept')}</Submit></ActionForm>
        ) : (
          <form action={signOut} className="space-y-3"><p className="text-red-600">{t('errors.inviteEmail')}</p><button className="btn-quiet !h-8 w-full">{t('nav.signOut')}</button></form>
        )}
      </div>
    </PublicCard>
  );
}
