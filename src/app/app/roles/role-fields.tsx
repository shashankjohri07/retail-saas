'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Section } from '@/components/form-page';
import { PermissionMatrix } from '@/components/permission-matrix';
import { RECORD_TYPES, withRead, type Permission, type RecordType } from '@/modules/platform/permissions';

export function RoleFields({ role }: { role?: { id: string; name: string; permissions: string[] } }) {
  const t = useTranslations();
  const [held, setHeld] = useState((role?.permissions ?? []) as Permission[]);
  const toggle = (p: Permission, on: boolean) => setHeld(on ? withRead([...held, p])
    : held.filter((x) => (p.endsWith('.read') ? !x.startsWith(`${p.split('.')[0]}.`) : x !== p)));
  return (
    <>
      {role && <input type="hidden" name="id" value={role.id} />}
      <Section title={t('ui.details')}><label className="max-w-sm">{t('fields.name')}<input className="input" name="name" required minLength={2} maxLength={50} defaultValue={role?.name} /></label></Section>
      <Section title={t('ui.permissionCount')}>
        <PermissionMatrix rows={(Object.keys(RECORD_TYPES) as RecordType[]).map((type) => ({ key: type, type }))}
          box={(_, p, label) => <input type="checkbox" className="size-3.5 accent-neutral-900" name="permissions" value={p} aria-label={label} checked={held.includes(p)} onChange={(e) => toggle(p, e.target.checked)} />} />
      </Section>
    </>
  );
}
