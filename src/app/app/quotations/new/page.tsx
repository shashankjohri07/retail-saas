import { DocPage } from '@/components/crm/doc-pages';

export default async function Page({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  return <DocPage kind="quotation" leadId={(await searchParams).lead} />;
}
