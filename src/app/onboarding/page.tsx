import { requireUser } from '@/lib/session';
import { Setup } from './setup';

export default async function Page() {
  await requireUser();
  return <Setup />;
}
