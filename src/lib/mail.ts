import 'server-only';
import { enqueueEmail } from '@/modules/email';

/**
 * Enqueue a transactional email for delivery. Writes a row to email_queue,
 * then attempts immediate send; failures retry on the cron sweep. Legacy
 * three-arg signature kept so call sites don't churn.
 */
export async function sendMail(to: string, subject: string, link: string, businessId?: string | null) {
  await enqueueEmail({ to, subject, link, businessId });
}
