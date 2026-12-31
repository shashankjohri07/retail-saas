import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listAllFiles } from '@/modules/files';

const parentHref: Record<string, (id: string) => string> = {
  invoice: (id) => `/app/billing/${id}`,
  receipt: (id) => `/app/receipts/${id}`,
  payment: (id) => `/app/payments/${id}`,
  return: (id) => `/app/returns/${id}`,
  customer: (id) => `/app/customers/${id}`,
  supplier: (id) => `/app/suppliers/${id}`,
  item: (id) => `/app/items/${id}`,
};

const prettyBytes = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;

export default async function FilesPage() {
  const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('file.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listAllFiles(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('files.heading') }]} title={t('files.heading')}>
      <p className="text-neutral-500">{t('files.pageHelp')}</p>
      <ListView filterBy={0}
        columns={[t('files.filename'), t('files.doctype'), t('files.size'), t('files.when')]}
        rows={rows.map((r) => ({
          key: r.id,
          href: `/api/files/${r.id}`,
          cells: [
            { text: r.filename, node: <a className="link" href={`/api/files/${r.id}`} download={r.filename}>{r.filename}</a> },
            { text: r.refType, node: <Link className="link" href={parentHref[r.refType]?.(r.refId) ?? '#'}>{t(`files.types.${r.refType}`)}</Link> },
            { text: prettyBytes(r.sizeBytes) },
            { text: date.format(r.uploadedAt) },
          ],
        }))}
      />
    </Page>
  );
}
