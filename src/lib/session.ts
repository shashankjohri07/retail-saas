import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { listMyBusinesses, type Caller } from '@/modules/platform';
import { auth } from './auth';

export const BUSINESS_COOKIE = 'bid';

// cache(): the layout and the page both ask, so one request looks each of these up once.
export const getUser = cache(async () => (await auth().api.getSession({ headers: await headers() }))?.user ?? null);
export const myBusinesses = cache(listMyBusinesses);

export async function requireUser() {
  return (await getUser()) ?? redirect('/login');
}

/** The cookie only picks among the user's own businesses; every service checks membership again. */
export async function requireCaller(): Promise<Caller> {
  const user = await requireUser();
  const mine = await myBusinesses(user.id);
  const wanted = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const current = mine.find((b) => b.id === wanted) ?? mine[0];
  if (!current) redirect('/onboarding');
  return { userId: user.id, businessId: current.id };
}
