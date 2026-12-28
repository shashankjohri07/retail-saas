import { getTranslations } from 'next-intl/server';
import { MasterForm } from '@/components/master-form';
export default async function Page() { const t = await getTranslations(); return <MasterForm type="brand" title={t('brands.new')} backLabel={t('nav.brands')} />; }
