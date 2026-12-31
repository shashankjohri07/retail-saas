import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listSuppliers } from '@/modules/buying';

export default async function Suppliers() {
  const [t, { caller, can, modules }] = await Promise.all([getTranslations(), pageContext()]);
  if (!modules.buying) notFound();
  if (!can('supplier.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listSuppliers(caller);
  return (
    <Page crumbs={[{ label: t('nav.buying') }, { label: t('nav.suppliers') }]} title={t('nav.suppliers')} actions={
      <>
        {can('supplier.upload') && can('supplier.create') && <Link className="btn-quiet" href="/app/upload/supplier">{t('upload.button')}</Link>}
        {can('supplier.create') && <Link className="btn" href="/app/suppliers/new">+ {t('ui.newSupplier')}</Link>}
      </>
    }>
      <ListView add={can('supplier.create') ? { label: t('ui.newSupplier'), href: '/app/suppliers/new' } : undefined}
        filterBy={1}
        columns={[t('fields.supplierName'), t('fields.status'), t('fields.type'), t('fields.phone'), t('auth.email')]}
        rows={rows.map((s) => {
          const status = t(s.disabled ? 'ui.disabled' : 'ui.enabled');
          return {
            key: s.id, href: `/app/suppliers/${s.id}`,
            cells: [{ text: s.name }, { text: status, node: <Indicator tone={s.disabled ? 'gray' : 'green'}>{status}</Indicator> }, { text: t(`fields.${s.type}`) }, { text: s.phone ?? '' }, { text: s.email ?? '' }],
          };
        })}
      />
    </Page>
  );
}
