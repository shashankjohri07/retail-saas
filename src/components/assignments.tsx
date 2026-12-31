import { getTranslations } from 'next-intl/server';
import { completeAssignment, deleteAssignment } from '@/app/actions';
import { pageContext } from '@/lib/page';
import { listAssignmentsForRef, listTeammates } from '@/modules/platform';
import { ActionForm, Submit } from './action-form';
import { AssignControl } from './assignments-client';
import { Avatar } from './page';

/** "Assigned to" panel on any detail page. Never throws — the parent must not crash. */
export async function Assignments({ entityType, entityId, compact }: { entityType: string; entityId: string; compact?: boolean }) {
  try {
    const [t, { caller, can, date }] = await Promise.all([getTranslations(), pageContext()]);
    if (!can('assignment.read')) return null;

    const [rows, teammates] = await Promise.all([
      listAssignmentsForRef(caller, entityType, entityId).catch(() => []),
      can('assignment.write') ? listTeammates(caller).catch(() => []) : Promise.resolve([]),
    ]);
    const open = rows.filter((r) => r.status === 'open');
    const done = rows.filter((r) => r.status === 'done');
    const excluded = open.map((r) => r.assignee);

    const total = open.length + done.length;
    return (
      <section className={compact ? '' : 'px-1'}>
        <div className={compact ? 'mb-2 flex items-center justify-between' : 'mb-3 flex items-center justify-between'}>
          {compact ? (
            <h3 className="text-xs font-medium uppercase tracking-wide text-neutral-500">{t('ui.assignees')}{total > 0 && <span className="ms-1.5 text-neutral-400">{total}</span>}</h3>
          ) : (
            <h2>{t('ui.assignees')}</h2>
          )}
          {can('assignment.write') && teammates.length > 0 && (
            <AssignControl refType={entityType} refId={entityId}
              teammates={teammates as { id: string; name: string }[]} excluded={excluded} />
          )}
        </div>
        {!open.length && !done.length && <p className={compact ? 'text-xs text-neutral-500' : 'text-neutral-500'}>{t('ui.noAssignees')}</p>}
        <ul className="space-y-2">
          {open.map((r) => {
            const mine = r.assignee === caller.userId;
            const canRemove = r.assigner === caller.userId || can('assignment.delete');
            return (
              <li key={r.id} className="flex items-start gap-2 rounded-lg border border-neutral-200 bg-white p-2">
                <Avatar name={r.assigneeName ?? '?'} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-neutral-900">{r.assigneeName ?? '?'}</p>
                  {r.description && <p className="text-sm text-neutral-700">{r.description}</p>}
                  <p className="text-xs text-neutral-500">{date.format(r.createdAt)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  {(mine || can('assignment.delete')) && (
                    <ActionForm action={completeAssignment} className="">
                      <input type="hidden" name="id" value={r.id} />
                      <Submit className="btn-quiet">{t('ui.complete')}</Submit>
                    </ActionForm>
                  )}
                  {canRemove && (
                    <ActionForm action={deleteAssignment} className="">
                      <input type="hidden" name="id" value={r.id} />
                      <Submit className="btn-quiet">{t('ui.unassign')}</Submit>
                    </ActionForm>
                  )}
                </div>
              </li>
            );
          })}
          {done.map((r) => (
            <li key={r.id} className="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 p-2 text-neutral-500">
              <Avatar name={r.assigneeName ?? '?'} />
              <div className="min-w-0 flex-1">
                <p className="text-sm line-through">{r.assigneeName ?? '?'}</p>
                {r.description && <p className="text-xs line-through">{r.description}</p>}
              </div>
              <span className="text-xs">{t('ui.complete')} · {date.format(r.doneAt ?? r.createdAt)}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  } catch (err) {
    console.error('Assignments render failed:', err);
    return null;
  }
}
