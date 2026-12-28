import { getTranslations } from 'next-intl/server';
import { MasterForm } from '@/components/master-form';
export default async function Page() { const t = await getTranslations(); return <MasterForm type="unit" title={t('units.new')} backLabel={t('nav.units')} />; }
