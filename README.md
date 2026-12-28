# Retail SaaS

Multi-tenant retail platform. Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run locally

Needs Node 24 and PostgreSQL command line tools.

    npm install
    cp .env.example .env      # first time only; set BETTER_AUTH_SECRET
    npm run db:start          # project-local PostgreSQL in .data/, port 5433
    npm run db:setup
    npm run dev               # http://localhost:3000

Emails (verify, reset, invite) are written to `.data/mail.log`.
To open `/platform`: sign up, verify, then `npm run platform:admin -- you@example.com`.
Test with `npm test`. Stop the database with `npm run db:stop`.

Setup starts with a GST number. Samples for the local stand-in: `27AAPFU0939F1ZV` is found,
`27ZZZZZ0000Z1ZQ` is not found.

## Adding a record type

Add it to `RECORD_TYPES` in `src/modules/platform/permissions.ts` and name it under `recordTypes` in `messages/en.json`.
It then appears in the Role Permission Manager and the role form. Its service must call `act(caller, '<type>.<action>', ...)`.

## Phase 1 status

Done: signup, email verification, password reset, business setup, branches and warehouses, default and
custom roles, Role Permission Manager (read, write, create, delete), customers, invitations, audit log, optional GST check, platform admin (list, suspend), row-level security.

Items (SKU, barcode, price, tax), billing (scan, suggestions, item and bill discounts, draft, submit, cancel) and CSV upload
of items and customers are also in place. Bills do not reduce stock or post to accounts yet, so do not use them for real sales.

Not yet: bill printing, payments, returns, live email and GST providers (both use local stand-ins and refuse to run in production), 2FA,
browser tests, dependency lint rule, background worker, a second UI language, plans and billing.
