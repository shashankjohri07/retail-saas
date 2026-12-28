import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { pageContext } from '@/lib/page';
import { UPLOADS, type UploadType } from '@/modules/uploads';
import { UploadForm } from './upload-form';

export default async function UploadPage({ params }: { params: Promise<{ type: string }> }) {
  const [t, { can }, { type }] = await Promise.all([getTranslations(), pageContext(), params]);
  if (!Object.hasOwn(UPLOADS, type)) notFound();
  const known = type as UploadType;
  if (!can(`${known}.upload`) || !can(`${known}.create`)) return <p className="pt-6">{t('noAccess')}</p>;
  return <UploadForm type={known} columns={[...UPLOADS[known].columns]} canUpdate={can(`${known}.write`)} />;
}
