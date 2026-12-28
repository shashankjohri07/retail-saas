import { redirect } from 'next/navigation';
import { getUser } from '@/lib/session';

export default async function Page() {
  redirect((await getUser()) ? '/app' : '/login');
}
