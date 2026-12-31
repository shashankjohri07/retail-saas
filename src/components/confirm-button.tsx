'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

/**
 * Two-click confirm: first click arms the button (swaps its label), second click fires.
 * Loses focus / Esc / ~3s of inactivity disarm it. Use for destructive one-off actions
 * where a modal would be overkill (e.g. deleting a single row). For form-level confirms
 * see ConfirmDialog in actions-menu.tsx.
 */
export function ConfirmButton({
  onConfirm, children, armedLabel, className = 'btn-quiet', armedClassName = 'btn-danger', disabled, ariaLabel,
}: {
  onConfirm: () => void;
  children: ReactNode;
  armedLabel?: ReactNode;
  className?: string;
  armedClassName?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const t = useTranslations('ui');
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!armed) return;
    timer.current = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer.current);
  }, [armed]);
  return (
    <button
      type="button"
      aria-label={armed ? undefined : ariaLabel}
      className={armed ? armedClassName : className}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onKeyDown={(e) => { if (e.key === 'Escape') setArmed(false); }}
      onClick={(e) => {
        e.stopPropagation();
        if (!armed) { setArmed(true); return; }
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? (armedLabel ?? t('reallyDelete')) : children}
    </button>
  );
}
