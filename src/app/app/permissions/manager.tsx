'use client';

import { useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { setPermission } from '@/app/actions';
import { toast } from '@/components/toaster';
import { ACTIONS, RECORD_TYPES, withRead, type Permission, type PermissionAction, type RecordType } from '@/modules/platform/permissions';

type Role = { id: string; name: string; permissions: string[] };

export function PermissionManager({ roles, readOnly }: { roles: Role[]; readOnly: boolean }) {
  const t = useTranslations();
  const types = Object.keys(RECORD_TYPES) as RecordType[];
  const [type, setType] = useState<RecordType>(types[0]!);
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

  const actions = RECORD_TYPES[type] as readonly PermissionAction[];

  return (
    <div className="space-y-4">
      {/* Record type tabs — Frappe-style: one doctype at a time. */}
      <nav className="flex flex-wrap gap-1 border-b border-neutral-200" aria-label={t('ui.recordType')}>
        {types.map((x) => {
          const active = x === type;
          return (
            <button key={x} type="button" onClick={() => setType(x)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${active ? 'border-neutral-900 font-medium text-neutral-900' : 'border-transparent text-neutral-500 hover:text-neutral-900'}`}
              aria-current={active ? 'page' : undefined}>
              {t(`recordTypes.${x}`)}
            </button>
          );
        })}
      </nav>

      <div className="panel">
        <div className="section">
          <div className="flex items-baseline justify-between">
            <h2>{t(`recordTypes.${type}`)}</h2>
            <p className="text-xs text-neutral-500">{t('ui.permissionsN', { n: actions.length })}</p>
          </div>

          {/* The permission grid: one row per role, one column per applicable action. */}
          <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[520px]">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-500">
                  <th className="px-3 py-2 text-start font-normal">{t('fields.role')}</th>
                  {actions.map((a) => (
                    <th key={a} className="px-2 py-2 text-center font-normal sm:w-24 sm:px-3">{t(`permissionActions.${a}`)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-50">
                    <td className="h-11 px-3 font-medium text-neutral-900">{r.name}</td>
                    {actions.map((a) => {
                      const p = `${type}.${a}` as Permission;
                      const label = `${r.name} · ${t(`recordTypes.${type}`)} · ${t(`permissionActions.${a}`)}`;
                      return (
                        <td key={a} className="px-2 text-center sm:px-3">
                          <input type="checkbox" className="size-4 accent-neutral-900" aria-label={label}
                            disabled={readOnly || pending}
                            checked={r.permissions.includes(p)}
                            onChange={(e) => toggle(r.id, p, e.target.checked)} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {!shown.length && (
                  <tr><td colSpan={actions.length + 1} className="py-10 text-center text-neutral-500">{t('ui.noRoles')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* What each action means, for this record type. */}
        <div className="section !border-t !border-neutral-200">
          <h2 className="!text-base">{t('ui.whatEachMeans')}</h2>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            {actions.map((a) => (
              <div key={a} className="contents">
                <dt className="font-medium text-neutral-900">{t(`permissionActions.${a}`)}</dt>
                <dd className="text-neutral-600">{t(`permissionHelp.${a}`)}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="section !border-t !border-neutral-200">
          <p className="text-xs text-neutral-500">{t('ui.permissionModel')}</p>
        </div>
      </div>
    </div>
  );
}
