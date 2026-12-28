import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { PublicCard } from '@/components/public-card';

export default async function NotFound() {
  const t = await getTranslations();
  return <PublicCard title={t('ui.notFoundTitle')} footer={<Link className="link" href="/">{t('nav.home')}</Link>}><p className="text-center">{t('ui.notFound')}</p></PublicCard>;
}
