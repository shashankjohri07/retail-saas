import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/** Details | Connections, kept in the address so a link opens the same tab. */
export async function RecordTabs({ base, active }: { base: string; active: 'details' | 'connections' }) {
  const t = await getTranslations();
  return (
    <nav className="flex gap-5 border-b border-neutral-200 text-[13px]">
      {(['details', 'connections'] as const).map((tab) => (
        <Link key={tab} href={tab === 'details' ? base : `${base}?tab=connections`} aria-current={active === tab ? 'page' : undefined}
          className={`-mb-px border-b-2 pb-2 ${active === tab ? 'border-neutral-900 font-medium text-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-900'}`}>
          {t(`crm.${tab}`)}
        </Link>
      ))}
    </nav>
  );
}
