import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { INVOICE_A4_HTML, INVOICE_A4_CSS } from '@/modules/print';
import { FormatEditor } from '../format-editor';

export default async function NewPrintFormat() {
  const [t, { can }] = await Promise.all([getTranslations(), pageContext()]);
  if (!can('print_format.create')) return <p className="pt-6">{t('noAccess')}</p>;
  return <FormatEditor isNew initial={{
    id: '', name: '', appliesTo: 'invoice', isDefault: false, isSystem: false,
    bodyHtml: INVOICE_A4_HTML, customCss: INVOICE_A4_CSS, pageSize: 'a4', marginMm: 15,
  }} />;
}
