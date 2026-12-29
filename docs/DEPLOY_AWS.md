# Deploying on AWS (free tier, 12 months)

This app runs on **AWS Amplify Hosting** (Next.js 16 SSR) with **Amazon RDS for PostgreSQL** (db.t4g.micro, free for 12 months). Everything after is paid — RDS ~$15/month after month 13.

## One-time setup

1. **Create an AWS account** at https://aws.amazon.com/free. A credit card is required even for the free tier.
2. **Create an RDS PostgreSQL 16 instance**
   - Engine: PostgreSQL 16
   - Template: Free tier
   - Instance: `db.t4g.micro`
   - Storage: 20 GB gp3
   - Public access: **Yes** (so Amplify can reach it; or keep private and set up a VPC connector later)
   - Initial database: `retail`
   - Save the master username and password — you will use them in step 4.
3. **Open the RDS security group** so Amplify's egress IPs can connect. For a first pass: inbound rule → PostgreSQL (5432) from `0.0.0.0/0`. Lock this down to Amplify's published IP ranges or a VPC peering later.
4. **Create two Postgres roles** once the instance is up (connect from your laptop with `psql`):
   ```sql
   CREATE ROLE app_user LOGIN PASSWORD '<pick a password>';
   CREATE ROLE app_platform LOGIN PASSWORD '<pick another>' NOBYPASSRLS;
   GRANT CONNECT ON DATABASE retail TO app_user, app_platform;
   ```
5. **Connect this GitHub repo to Amplify**
   - AWS console → Amplify → Create new app → GitHub → pick `shashankjohri07/retail-saas`.
   - Branch: `main`. Amplify reads `amplify.yml` in the repo root.
   - Service role: let Amplify create one.
6. **Set environment variables in Amplify → Hosting → Environment variables**:
   - `DATABASE_URL` — `postgres://app_user:...@<rds-endpoint>:5432/retail?sslmode=require`
   - `DATABASE_ADMIN_URL` — `postgres://<master-user>:...@<rds-endpoint>:5432/retail?sslmode=require` (used only by the migration step)
   - `BETTER_AUTH_SECRET` — a 32-byte random string (`openssl rand -base64 32`)
   - `BETTER_AUTH_URL` — the Amplify domain, e.g. `https://main.d2xxxxxx.amplifyapp.com`
   - `SMTP_URL` — optional; leave blank in dev. Invite emails only print to logs without it.
7. **Deploy.** Amplify builds, runs `npm run db:setup` against RDS, then starts the Next.js server. First request takes ~5 s after the instance cold-starts.

## After it is live

- **Custom domain** — Amplify → Domain management, free TLS.
- **Watch the bill** — set a billing alarm at $1 under AWS Budgets so the free-tier edge never surprises you.
- **Backups** — RDS automated backups are free for 7 days inside the free tier.
- **Logs** — Amplify streams Node.js stdout to CloudWatch.

## When the 12 months end

- Switch to **Aurora Serverless v2** (scales to zero, ~$0 at night) or move the DB to **Neon** (permanent free) and keep Amplify.
- Or move the whole app to **Vercel + Neon** — the code does not change.
