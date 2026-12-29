import postgres from 'postgres';

try { process.loadEnvFile('.env'); } catch {}

const email = process.argv[2]?.toLowerCase();
if (!email) throw new Error('Usage: npm run platform:admin -- <email>');

const sql = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1 });
const rows = await sql`INSERT INTO platform_admins SELECT id FROM auth_user WHERE email = ${email} AND email_verified
  ON CONFLICT (user_id) DO UPDATE SET user_id = excluded.user_id RETURNING user_id`;
console.log(rows.length ? `${email} is now a Platform Admin.` : `No verified account for ${email}. Sign up and verify first.`);
await sql.end();
