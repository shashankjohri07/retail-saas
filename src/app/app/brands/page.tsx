import { getTranslations } from 'next-intl/server';
import { MasterList } from '@/components/master-list';
export default async function Page() { const t = await getTranslations(); return <MasterList type="brand" title={t('nav.brands')} newLabel={t('brands.new')} />; }
