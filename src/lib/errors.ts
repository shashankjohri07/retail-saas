export type ErrorCode =
  | 'forbidden' | 'notFound' | 'notMember' | 'suspended' | 'duplicate' | 'invalid' | 'lastOwner'
  | 'escalation' | 'roleInUse' | 'inviteInvalid' | 'inviteEmail' | 'alreadyMember' | 'gstin' | 'tooMany'
  | 'itemDuplicate' | 'inUse' | 'currencyLocked' | 'unavailable' | 'discount' | 'priceChanged' | 'notDraft'
  | 'uploadSize' | 'uploadColumns' | 'uploadEmpty' | 'insufficientStock'
  | 'alreadySubmitted' | 'overAllocated' | 'overApplied' | 'overReceived' | 'walkInCredit';

/** An expected failure. The code is translated for the user (messages: errors.<code>). */
export class AppError extends Error {
  constructor(public code: ErrorCode, public detail?: string) {
    super(code);
  }
}

const hasCode = (e: unknown, code: string): boolean =>
  typeof e === 'object' && e !== null && (('code' in e && e.code === code) || ('cause' in e && hasCode(e.cause, code)));
export const isUniqueViolation = (e: unknown) => hasCode(e, '23505');
export const isForeignKeyViolation = (e: unknown) => hasCode(e, '23503');
