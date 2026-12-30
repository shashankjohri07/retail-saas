'use client';
import { useEffect } from 'react';

/** Fires window.print() once the receipt has rendered. Mounted inside a print page. */
export function PrintAuto() {
  useEffect(() => { const t = setTimeout(() => window.print(), 300); return () => clearTimeout(t); }, []);
  return null;
}
