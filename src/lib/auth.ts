import 'server-only';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { appDb } from '@/db/client';
import * as schema from '@/db/schema';
import { sendMail } from './mail';

const verifyEmail = process.env.AUTH_REQUIRE_EMAIL_VERIFICATION !== 'false';

const build = () => betterAuth({
  database: drizzleAdapter(appDb(), { provider: 'pg', schema }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    requireEmailVerification: verifyEmail,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: ({ user, url }) => sendMail(user.email, 'Reset your password', url),
  },
  emailVerification: {
    sendOnSignUp: verifyEmail,
    sendOnSignIn: verifyEmail,
    autoSignInAfterVerification: true,
    sendVerificationEmail: ({ user, url }) => sendMail(user.email, 'Verify your email', url),
  },
  rateLimit: {
    enabled: true,
    storage: 'database',
    customRules: { '/sign-in/email': { window: 60, max: 15 }, '/sign-up/email': { window: 60, max: 10 } },
  },
  plugins: [nextCookies()],
});

let instance: ReturnType<typeof build> | undefined;
export const auth = () => (instance ??= build());
