import { getTranslations } from 'next-intl/server';
import { MasterForm } from '@/components/master-form';
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; const t = await getTranslations(); return <MasterForm type="unit" title={t('units.new')} backLabel={t('nav.units')} id={id} />; }
