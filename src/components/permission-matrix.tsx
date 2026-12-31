import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ACTIONS, RECORD_TYPES, type Permission, type RecordType } from '@/modules/platform/permissions';

/** Rows of record types against Read / Write / Create / Delete. `box` draws one checkbox. */
export function PermissionMatrix({ rows, showRole, box }: {
  rows: { key: string; type: RecordType; role?: string }[]; showRole?: boolean; box: (row: { key: string; type: RecordType }, permission: Permission, label: string) => ReactNode;
}) {
  const t = useTranslations();
  return (
    <div className="overflow-x-auto">
      <table className="cards w-full">
        <thead>
          <tr className="border-b border-neutral-200 text-xs text-neutral-500">
            <th className="px-3 py-2 text-start font-normal">{t('ui.recordType')}</th>
            {showRole && <th className="px-3 py-2 text-start font-normal">{t('fields.role')}</th>}
            {ACTIONS.map((a) => <th key={a} className="px-1 py-2 text-center sm:w-20 sm:px-3 font-normal">{t(`permissionActions.${a}`)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-neutral-100 last:border-b-0 hover:bg-neutral-50">
              <td data-label={t('ui.recordType')} className="h-10 px-3 font-medium text-neutral-900">{t(`recordTypes.${row.type}`)}</td>
              {showRole && <td data-label={t('fields.role')} className="px-3">{row.role}</td>}
              {ACTIONS.map((a) => (
                <td key={a} data-label={t(`permissionActions.${a}`)} className="px-1 text-center sm:px-3">
                  {(RECORD_TYPES[row.type] as readonly string[]).includes(a)
                    ? box(row, `${row.type}.${a}` as Permission, `${row.role ?? ''} ${t(`recordTypes.${row.type}`)} ${t(`permissionActions.${a}`)}`.trim())
                    : <span className="text-neutral-300">–</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
