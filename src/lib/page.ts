import 'server-only';
import { getAccess, getBusiness, readModules, type Permission } from '@/modules/platform';
import { requireCaller } from './session';

export async function pageContext() {
  const caller = await requireCaller();
  const [access, business, modules] = await Promise.all([getAccess(caller), getBusiness(caller), readModules(caller.businessId)]);
  const can = (p: Permission) => access.permissions.includes(p);
  const date = new Intl.DateTimeFormat(business.locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: business.timezone });
  return { caller, business, can, date, modules };
}
