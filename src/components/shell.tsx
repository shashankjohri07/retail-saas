'use client';

import {
  BarChart3, BookOpen, ClipboardList, FileSignature, Target, Boxes, CheckCheck, CircleDollarSign, CornerUpLeft, FileText, Mail, Paperclip, Printer, ReceiptText, Scale, ScanBarcode, ScrollText, Tags, Contact, KeyRound, Briefcase, Building2, Check, ChevronRight, HandCoins, History, House, LogOut, Menu, PackageSearch, Search, Settings, ShieldCheck, ShoppingCart, Store, TrendingDown, Truck, User, Users, Hourglass, PackageX, TrendingUp, UsersRound, Plus
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { signOut, switchBusiness } from '@/app/actions';
import { useDismiss } from './actions-menu';
import { KeyboardShortcuts } from './keyboard-shortcuts';
import { Avatar } from './page';
import { ThemeToggle } from './theme-toggle';

const ICONS = { home: House, team: Users, roles: ShieldCheck, branches: Building2, settings: Settings, audit: History, stock: Boxes, buying: Truck, selling: ShoppingCart, accounts: BookOpen, account: User, businesses: Briefcase, customers: Contact, suppliers: Contact, receipts: Truck, permissions: KeyRound, billing: ReceiptText, items: Tags, sales: BarChart3, purchases: PackageSearch, lowStock: TrendingDown, reports: BarChart3, emailQueue: Mail, payments: HandCoins, outstanding: CircleDollarSign, returns: CornerUpLeft, chartOfAccounts: BookOpen, trialBalance: BarChart3, profitLoss: BarChart3, balanceSheet: BarChart3, approvals: CheckCheck, gstr1: BarChart3, gstr3b: BarChart3, pos: ScanBarcode, printFormats: Printer, files: Paperclip, stockValuation: Scale, stockLedger: ScrollText, leads: Target, quotations: FileSignature, salesOrders: ClipboardList, approvalRules: CheckCheck, expenses: HandCoins, payables: CircleDollarSign, ageing: Hourglass, deadStock: PackageX, customerInsights: UsersRound, trends: TrendingUp };

export type NavGroup = { title: string; folded?: boolean; items: { key: keyof typeof ICONS; label: string; href?: string }[] };

export function Shell({ user, businesses, current, groups, extra, bell, children }: {
  user: { name: string; email: string }; businesses: { id: string; name: string }[]; current?: string;
  /** `extra` pages can be searched but are not in the sidebar. */
  groups: NavGroup[]; extra: { label: string; href: string }[]; bell?: ReactNode; children: ReactNode;
}) {
  const t = useTranslations();
  const path = usePathname();
  const [sidebar, setSidebar] = useState(true);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [path]);
  // The longest menu link that the path starts with, so /app/accounts is not lit on the pages under it.
  const here = groups.flatMap((g) => g.items).flatMap((i) => (i.href && (path === i.href || (i.href !== '/app' && path.startsWith(`${i.href}/`))) ? [i.href] : []))
    .sort((a, b) => b.length - a.length)[0];
  const active = (href: string) => href === here;
  const pages = [...groups.flatMap((g) => g.items).flatMap((i) => (i.href ? [{ label: i.label, href: i.href }] : [])), ...extra];

  const nav = groups.map((group) => (
    <nav key={group.title} aria-label={group.title} className="mb-4">
      {/* Long, less used groups start closed; the one holding this page is always open. */}
      <details className="group" open={!group.folded || group.items.some((i) => i.href && active(i.href))}>
      <summary className="flex list-none items-center justify-between rounded-lg px-2 py-1 text-[11px] font-medium text-neutral-400 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
        {group.title}<ChevronRight size={12} className="transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      {group.items.map((item) => {
        const Icon = ICONS[item.key] ?? FileText;
        return item.href ? (
          <Link key={item.key} href={item.href} aria-current={active(item.href) ? 'page' : undefined}
            className={`flex h-[30px] items-center gap-2 rounded-lg px-2 text-neutral-800 ${active(item.href) ? 'bg-neutral-100 font-medium' : 'hover:bg-neutral-50'}`}>
            <Icon size={15} strokeWidth={1.7} />{item.label}
          </Link>
        ) : (
          <span key={item.key} className="flex h-[30px] items-center gap-2 px-2 text-neutral-400">
            <Icon size={15} strokeWidth={1.7} />{item.label}<span className="ms-auto text-[10px]">{t('ui.soon')}</span>
          </span>
        );
      })}
      </details>
    </nav>
  ));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-neutral-200 bg-white px-4">
        <Link href="/app" aria-label={t('nav.home')} className="grid size-7 shrink-0 place-items-center rounded-lg bg-neutral-900 text-white"><Store size={15} /></Link>
        <div id="navbar-crumbs" className="hidden min-w-0 sm:block" />
        <AwesomeBar pages={pages} />
        {bell}
        <ThemeToggle />
        <UserMenu user={user} businesses={businesses} current={current} />
      </header>
      <div className="mx-auto flex max-w-[1320px]">
        <button className="absolute start-4 top-[58px] z-20 rounded-lg p-1.5 hover:bg-neutral-100 md:start-[max(1rem,calc(50%-660px+1rem))]" aria-label={t('ui.menu')}
          onClick={() => { setSidebar(!sidebar); setDrawer(!drawer); }}><Menu size={16} /></button>
        {sidebar && <aside className="sticky top-12 hidden h-[calc(100vh-3rem)] w-56 shrink-0 overflow-y-auto px-4 pt-14 md:block">{nav}</aside>}
        {drawer && (
          <div className="fixed inset-0 z-30 md:hidden">
            <button className="absolute inset-0 bg-black/30" aria-label={t('ui.close')} onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 start-0 w-64 overflow-y-auto bg-white p-4 shadow-xl">{nav}</aside>
          </div>
        )}
        <main className={`min-w-0 flex-1 px-4 ps-14 md:px-6 ${sidebar ? 'md:ps-4' : 'md:ps-14'} max-md:[&>*:not(:first-child)]:-ms-10`}>{children}</main>
      </div>
      <KeyboardShortcuts />
    </div>
  );
}

function AwesomeBar({ pages }: { pages: { label: string; href: string }[] }) {
  const t = useTranslations('ui');
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const box = useDismiss(() => setQuery(''));
  const matches = query ? pages.filter((p) => p.label.toLowerCase().includes(query.trim().toLowerCase())) : [];
  const go = (href: string) => { router.push(href); setQuery(''); input.current?.blur(); };

  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); }
    };
    addEventListener('keydown', focus);
    return () => removeEventListener('keydown', focus);
  }, []);

  return (
    <div role="search" className="relative ms-auto w-full max-w-72" ref={box}>
      <Search size={14} className="absolute start-2 top-1/2 -translate-y-1/2 text-neutral-500" />
      <input ref={input} className="input !mt-0 !ps-7 !pe-10" placeholder={t('search')} aria-label={t('search')} value={query}
        onChange={(e) => { setQuery(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, matches.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
          if (e.key === 'Enter' && matches[at]) go(matches[at].href);
        }} />
      {!query && <kbd className="absolute end-2 top-1/2 hidden -translate-y-1/2 font-sans text-[11px] text-neutral-400 sm:block">⌘K</kbd>}
      {query && (
        <div className="menu inset-x-0">
          {matches.map((p, i) => <button key={p.href} className={`menu-item ${i === at ? 'bg-neutral-100' : ''}`} onClick={() => go(p.href)}>{p.label}</button>)}
          {!matches.length && <p className="px-2 py-1.5 text-neutral-500">{t('noResults')}</p>}
        </div>
      )}
    </div>
  );
}

function UserMenu({ user, businesses, current }: { user: { name: string; email: string }; businesses: { id: string; name: string }[]; current?: string }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const box = useDismiss(() => setOpen(false));
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="relative shrink-0" ref={box}>
      <button className="block rounded-full" aria-label={t('nav.account')} aria-expanded={open} onClick={() => setOpen(!open)}><Avatar name={user.name} size="size-7 text-xs" /></button>
      {open && (
        <div className="menu">
          <div className="border-b border-neutral-100 px-2 pt-1 pb-2"><p className="font-medium text-neutral-900">{user.name}</p><p className="text-xs text-neutral-500">{user.email}</p></div>
          <Link className="menu-item mt-1" href="/account"><User size={14} />{t('nav.myProfile')}</Link>
          {businesses.length > 0 && <p className="px-2 pt-2 pb-1 text-[11px] text-neutral-400">{t('account.businesses')}</p>}
          {businesses.map((b) => (
            <form key={b.id} action={switchBusiness}><input type="hidden" name="id" value={b.id} />
              <button className="menu-item"><span className="max-w-40 truncate">{b.name}</span>{b.id === current && <Check size={14} className="ms-auto" />}</button>
            </form>
          ))}
          <Link className="menu-item" href="/onboarding"><Plus size={14} />{t('actions.newBusiness')}</Link>
          <form action={signOut} className="mt-1 border-t border-neutral-100 pt-1"><button className="menu-item"><LogOut size={14} />{t('nav.signOut')}</button></form>
        </div>
      )}
    </div>
  );
}
