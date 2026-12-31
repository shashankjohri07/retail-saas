import { DocPage } from '@/components/crm/doc-pages';

export default async function Page({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  return <DocPage kind="order" leadId={(await searchParams).lead} />;
}
