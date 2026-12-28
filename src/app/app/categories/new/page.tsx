import { getTranslations } from 'next-intl/server';
import { MasterForm } from '@/components/master-form';
export default async function Page() { const t = await getTranslations(); return <MasterForm type="category" title={t('categories.new')} backLabel={t('nav.categories')} />; }
