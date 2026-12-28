'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type Crumb = { label: string; href?: string };

/** Breadcrumbs belong to the page but are shown in the navbar. */
export function Crumbs({ items }: { items: Crumb[] }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('navbar-crumbs')), []);
  return slot && createPortal(
    <ol className="flex min-w-0 items-center text-neutral-500">
      {items.map((c, i) => (
        <li key={c.label} className={`flex min-w-0 items-center before:px-1.5 before:text-neutral-300 before:content-['/'] ${i < items.length - 1 ? 'hidden sm:flex' : ''}`}>
          {c.href ? <Link href={c.href} className="hover:text-neutral-900">{c.label}</Link> : <span className="truncate text-neutral-900" aria-current="page">{c.label}</span>}
        </li>
      ))}
    </ol>, slot);
}
