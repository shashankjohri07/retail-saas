import 'server-only';
import { appendFile, mkdir } from 'node:fs/promises';

/** Development mailer: writes to .data/mail.log. Replace with a real provider before launch. */
export async function sendMail(to: string, subject: string, link: string) {
  if (process.env.NODE_ENV === 'production') throw new Error('No email provider is configured.');
  await mkdir('.data', { recursive: true });
  await appendFile('.data/mail.log', `${new Date().toISOString()}\t${to}\t${subject}\t${link}\n`);
  console.log(`[mail] ${subject} -> ${to}\n  ${link}`);
}
