import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { listMyBusinesses, type Caller } from '@/modules/platform';
import { auth } from './auth';

export const BUSINESS_COOKIE = 'bid';

export const getUser = async () => (await auth().api.getSession({ headers: await headers() }))?.user ?? null;

export async function requireUser() {
  return (await getUser()) ?? redirect('/login');
}

/** The cookie only picks among the user's own businesses; every service checks membership again. */
export async function requireCaller(): Promise<Caller> {
  const user = await requireUser();
  const mine = await listMyBusinesses(user.id);
  const wanted = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const current = mine.find((b) => b.id === wanted) ?? mine[0];
  if (!current) redirect('/onboarding');
  return { userId: user.id, businessId: current.id };
}
