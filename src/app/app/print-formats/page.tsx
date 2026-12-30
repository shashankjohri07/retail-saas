import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listPrintFormats } from '@/modules/print';

export default async function PrintFormats() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('print_format.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listPrintFormats(caller);
  return (
    <Page crumbs={[{ label: t('nav.setup') }, { label: t('printFormats.title') }]} title={t('printFormats.title')}
      actions={can('print_format.create') && <Link className="btn" href="/app/print-formats/new">+ {t('printFormats.new')}</Link>}>
      <ListView
        filterBy={1}
        columns={[t('printFormats.name'), t('printFormats.appliesTo'), t('printFormats.pageSize'), t('printFormats.default')]}
        rows={rows.map((r) => ({
          key: r.id, href: `/app/print-formats/${r.id}`,
          cells: [
            { text: r.name, node: <span>{r.name} {r.isSystem && <Indicator tone="gray">System</Indicator>}</span> },
            { text: r.appliesTo },
            { text: r.pageSize },
            { text: r.isDefault ? '✓' : '', node: r.isDefault ? <Indicator tone="green">Default</Indicator> : null },
          ],
        }))}
      />
    </Page>
  );
}
