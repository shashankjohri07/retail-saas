import { getTranslations } from 'next-intl/server';
import { ListView } from '@/components/list-view';
import { Indicator, Page } from '@/components/page';
import { pageContext } from '@/lib/page';
import { listAccounts } from '@/modules/accounts';

export default async function ChartOfAccounts() {
  const [t, { caller, can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('account.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const rows = await listAccounts(caller);
  return (
    <Page crumbs={[{ label: t('nav.accounts') }, { label: t('accounts.chart') }]} title={t('accounts.chart')}>
      <ListView
        filterBy={1}
        columns={[t('accounts.code'), t('accounts.name'), t('accounts.type'), t('accounts.group')]}
        rows={rows.map((a) => ({
          key: a.id,
          href: a.isGroup ? undefined : `/app/accounts/${a.id}`,
          cells: [
            { text: a.code },
            { text: a.name, node: <span className={a.isGroup ? 'font-medium' : ''}>{a.name}{a.isSystem && <Indicator tone="gray">{t('accounts.system')}</Indicator>}</span> },
            { text: t(`accounts.${a.type}`) },
            { text: a.isGroup ? 'Y' : '' },
          ],
        }))}
      />
    </Page>
  );
}
