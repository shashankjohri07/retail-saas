import { getTranslations } from 'next-intl/server';
import { MasterList } from '@/components/master-list';
export default async function Page() { const t = await getTranslations(); return <MasterList type="unit" title={t('nav.units')} newLabel={t('units.new')} />; }
