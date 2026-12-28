import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { PublicCard } from '@/components/public-card';

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (token) return <AuthForm mode="reset" token={token} />;
  const t = await getTranslations('auth');
  return <PublicCard title={t('resetTitle')} footer={<Link className="link" href="/forgot">{t('sendReset')}</Link>}><p className="text-center">{t('badLink')}</p></PublicCard>;
}
