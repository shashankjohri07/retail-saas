import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { newId } from '@/lib/id';
import { pageContext } from '@/lib/page';
import { prepareReturn } from '@/modules/selling';
import { ReturnForm } from '../return-form';

export default async function NewReturn({ searchParams }: { searchParams: Promise<{ against?: string }> }) {
  const [t, { caller, can, business }, sp] = await Promise.all([getTranslations(), pageContext(), searchParams]);
  if (!can('invoice.return')) return <p className="pt-6">{t('noAccess')}</p>;
  if (!sp.against) notFound();
  const prepared = await prepareReturn(caller, sp.against);
  const id = newId();
  const eligible = prepared.lines.filter((l) => l.maxReturnable > 0);
  return <ReturnForm key={id} id={id} prepared={prepared} currency={business.currency} locale={business.locale} hasEligible={eligible.length > 0} />;
}
