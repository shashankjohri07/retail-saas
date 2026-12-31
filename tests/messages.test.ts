import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import { ACTIONS, RECORD_TYPES } from '@/modules/platform/permissions';

describe('permission screen labels', () => {
  it('names every record type and every action', () => {
    const missing = [
      ...Object.keys(RECORD_TYPES).filter((k) => !(k in en.recordTypes)),
      ...ACTIONS.filter((a) => !(a in en.permissionActions) || !(a in en.permissionHelp)),
    ];
    expect(missing).toEqual([]);
  });
});
