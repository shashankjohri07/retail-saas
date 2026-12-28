import { getTranslations } from 'next-intl/server';
import { MasterForm } from '@/components/master-form';
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; const t = await getTranslations(); return <MasterForm type="brand" title={t('brands.new')} backLabel={t('nav.brands')} id={id} />; }
