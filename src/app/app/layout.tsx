import { Desk } from '@/components/desk';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Desk needsBusiness>{children}</Desk>;
}
