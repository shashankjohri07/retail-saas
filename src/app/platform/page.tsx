import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { setBusinessStatus } from '@/app/actions';
import { ConfirmButton } from '@/components/actions-menu';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { requireUser } from '@/lib/session';
import { isPlatformAdmin, listAllBusinesses } from '@/modules/platform';

export default async function Platform() {
  const user = await requireUser();
  if (!(await isPlatformAdmin(user.id))) notFound();
  const [t, rows] = await Promise.all([getTranslations(), listAllBusinesses(user.id)]);
  return (
    <Page crumbs={[{ label: t('nav.platform') }, { label: t('platform.title') }]} title={t('platform.title')}>
      <ListView
        filterBy={1}
        columns={[t('fields.businessName'), t('fields.status'), t('fields.country'), t('fields.currency'), t('fields.tax'), t('fields.created')]}
        rows={rows.map((b) => {
          const active = b.status === 'active';
          const status = t(`platform.${b.status}`);
          return {
            key: b.id,
            cells: [
              { text: b.name }, { text: status, node: <Indicator tone={active ? 'green' : 'red'}>{status}</Indicator> },
              { text: b.country }, { text: b.currency }, { text: t(`settings.status.${b.taxStatus}`) }, { text: b.createdAt.toISOString().slice(0, 10) },
            ],
            action: <ConfirmButton item={{
              label: t(active ? 'actions.suspend' : 'actions.reactivate'), danger: active, action: setBusinessStatus,
              confirm: t(active ? 'confirm.suspend' : 'confirm.reactivate', { name: b.name }), fields: { id: b.id, status: active ? 'suspended' : 'active' },
            }} />,
          };
        })}
      />
    </Page>
  );
}
