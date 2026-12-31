import { DocPage } from '@/components/crm/doc-pages';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  return <DocPage kind="quotation" id={id} tab={tab} />;
}
