'use client';

import { useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { setPermission } from '@/app/actions';
import { PermissionMatrix } from '@/components/permission-matrix';
import { toast } from '@/components/toaster';
import { RECORD_TYPES, withRead, type Permission, type RecordType } from '@/modules/platform/permissions';

type Role = { id: string; name: string; permissions: string[] };

export function PermissionManager({ roles, readOnly }: { roles: Role[]; readOnly: boolean }) {
  const t = useTranslations();
  const [type, setType] = useState<RecordType | ''>('');
  const [roleId, setRoleId] = useState('');
  const [pending, start] = useTransition();
  const [shown, change] = useOptimistic(roles, (all, c: { id: string; p: Permission; on: boolean }) =>
    all.map((r) => (r.id !== c.id ? r : {
      ...r,
      permissions: c.on ? withRead([...r.permissions, c.p] as Permission[])
        : r.permissions.filter((x) => (c.p.endsWith('.read') ? !x.startsWith(`${c.p.split('.')[0]}.`) : x !== c.p)),
    })));

  const toggle = (id: string, p: Permission, on: boolean) => start(async () => {
    change({ id, p, on });
    const state = await setPermission(id, p, on);
    toast(state.error ? t(`errors.${state.error}`) : t('saved'), !!state.error);
  });

  const types = (Object.keys(RECORD_TYPES) as RecordType[]).filter((x) => !type || x === type);
  const rows = types.flatMap((x) => shown.filter((r) => !roleId || r.id === roleId).map((r) => ({ key: `${x}:${r.id}`, type: x, role: r.name })));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <select className="input !mt-0 !w-48" aria-label={t('ui.recordType')} value={type} onChange={(e) => setType(e.target.value as RecordType)}>
          <option value="">{t('ui.allTypes')}</option>
          {(Object.keys(RECORD_TYPES) as RecordType[]).map((x) => <option key={x} value={x}>{t(`recordTypes.${x}`)}</option>)}
        </select>
        <select className="input !mt-0 !w-48" aria-label={t('fields.role')} value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">{t('ui.allRoles')}</option>
          {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>
      <div className="panel">
        <PermissionMatrix showRole rows={rows} box={(row, p, label) => {
          const id = row.key.split(':')[1]!;
          return <input type="checkbox" className="size-3.5 accent-neutral-900" aria-label={label} disabled={readOnly || pending}
            checked={shown.find((r) => r.id === id)!.permissions.includes(p)} onChange={(e) => toggle(id, p, e.target.checked)} />;
        }} />
      </div>
    </div>
  );
}
