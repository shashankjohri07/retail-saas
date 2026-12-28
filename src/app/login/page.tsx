import { AuthForm } from '@/components/auth-form';
import { safeNext } from '@/lib/safe-next';

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  return <AuthForm mode="login" next={safeNext((await searchParams).next)} />;
}
