'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';

export function ThemeToggle() {
  const t = useTranslations('ui');
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')); }, []);
  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    document.cookie = `theme=${next ? 'dark' : 'light'}; path=/; max-age=31536000; samesite=lax`;
  }
  return (
    <button type="button" aria-label={t(dark ? 'themeLight' : 'themeDark')} aria-pressed={dark}
      onClick={toggle} className="rounded-lg p-1.5 text-neutral-700 hover:bg-neutral-100">
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
