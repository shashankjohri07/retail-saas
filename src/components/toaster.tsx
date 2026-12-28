'use client';

import { CircleCheck, CircleX } from 'lucide-react';
import { useEffect, useState } from 'react';

type Toast = { id: number; text: string; bad?: boolean };
const EVENT = 'desk:toast';

export const toast = (text: string, bad = false) => dispatchEvent(new CustomEvent(EVENT, { detail: { id: Date.now() + Math.random(), text, bad } }));

export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const add = (e: Event) => {
      const item = (e as CustomEvent<Toast>).detail;
      setItems((all) => [...all, item]);
      setTimeout(() => setItems((all) => all.filter((x) => x.id !== item.id)), item.bad ? 7000 : 3500);
    };
    addEventListener(EVENT, add);
    return () => removeEventListener(EVENT, add);
  }, []);
  return (
    <div className="fixed end-4 bottom-4 z-50 w-72 space-y-2" aria-live="polite">
      {items.map((i) => (
        <p key={i.id} className="flex items-start gap-2 rounded-lg border border-neutral-200 bg-white p-3 text-neutral-800 shadow-lg">
          {i.bad ? <CircleX size={16} className="shrink-0 text-red-600" /> : <CircleCheck size={16} className="shrink-0 text-green-600" />}{i.text}
        </p>
      ))}
    </div>
  );
}
