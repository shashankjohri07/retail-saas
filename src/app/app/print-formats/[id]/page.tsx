import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { getPrintFormat } from '@/modules/print';
import { FormatEditor } from '../format-editor';

export default async function EditPrintFormat({ params }: { params: Promise<{ id: string }> }) {
  const [t, { caller, can }, { id }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!can('print_format.read')) return <p className="pt-6">{t('noAccess')}</p>;
  const row = await getPrintFormat(caller, id);
  if (!row) notFound();
  return <FormatEditor initial={{
    id: row.id, name: row.name, appliesTo: row.appliesTo, isDefault: row.isDefault, isSystem: row.isSystem,
    bodyHtml: row.bodyHtml, customCss: row.customCss ?? '', pageSize: row.pageSize, marginMm: row.marginMm,
  }} />;
}
