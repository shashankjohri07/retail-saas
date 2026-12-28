# Software Architecture: Global Retail SaaS Platform

Status: draft for review, 29 December 2026.
Requirements: [SRS](https://claude.ai/artifact/FyVNBVRHRjqHieWosFMmPA).

## 1. The idea

Every retail event (a purchase, a sale, a return, a stock count) is a **document**.
Submitting a document **posts** permanent entries to the stock ledger and the money ledger.
Stock, dues, profit and dashboards are all read from those two ledgers.

A new retail domain is handled by configuration (attributes, tracking, print formats, rules).
A new feature is a new document type that posts to the same ledgers.

## 2. Shape of the system

A modular monolith: one codebase and one database, with a web process and a worker process.

```mermaid
flowchart TB
  B[Browser: admin screens and POS] --> W[Web app: Next.js]
  W --> D[(PostgreSQL with row-level security)]
  W --> F[(Private file storage)]
  D --> J[Worker: outbox, workflows, email, imports]
  J --> D
  J --> X[Email, GST provider, payments]
```

GST lookup during setup is also called from the web app, with a short timeout and a retry from the worker.

### Stack

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript (strict) | One language for UI, server and worker |
| Web | Next.js App Router | UI and server in one deployable |
| Database | PostgreSQL | Many concurrent writers, transactions, row-level security. SQLite does not fit a multi-tenant SaaS |
| Data access | Drizzle ORM | Stays close to SQL, so locking and security policies remain visible |
| Login | Better Auth | Sessions, password reset and 2FA without writing our own |
| Validation | Zod | Same schema checks forms and server input |
| Jobs | pg-boss (queue inside PostgreSQL) | No Redis or separate broker to run |
| UI | Tailwind, shadcn/ui | Accessible components that we own |
| Translation | next-intl | Translation files and right-to-left support |
| Tests | Vitest, Playwright | Rules against a real database; main flows in a browser |

## 3. Modules and boundaries

```mermaid
flowchart TB
  SE[Selling] --> ST[Stock]
  BU[Buying] --> ST
  SE --> AC[Accounts posting]
  BU --> AC
  ST --> AC
  ST --> P[Platform]
  AC --> P
```

**Platform** holds what every module shares: tenancy, identity, roles, audit, files, assignment,
notifications, custom fields, numbering, tax, print formats, workflow.

Rules:

1. A module is used only through its public file (`index.ts`). No module reads another's tables.
2. Dependencies point one way, as in the diagram. A lint rule enforces this.
3. Work that must succeed together (sale, stock, ledger) is a direct call in one transaction.
4. Work that may happen later (email, alerts, workflow) goes through the outbox.
5. **Accounts posting always runs**, even when the Accounts module is switched off. The switch hides
   screens and reports, so a business that turns it on later has complete books.

```
src/
  app/          routes and screens only, no business rules
  modules/
    platform/   stock/   buying/   selling/   accounts/
  db/           schema, migrations, security policies
  worker/       job handlers
```

## 4. Keeping businesses apart

- Every business-owned table has `business_id`. Foreign keys include it, so a row cannot point into another business.
- Row-level security is enabled and forced. The application's database role cannot bypass it.
- Each request opens a transaction and sets the business ID for that transaction only.
- The business ID comes from the verified session and membership, never from the request body.
- Platform Admin uses a separate area and database role with access to business metadata only.
- File paths start with the business ID, and downloads use short-lived links issued after a permission check.

## 5. One request, start to finish

Every write follows the same path:

`session → membership → module switched on → permission and branch → input validation → transaction (business set) → rules → audit entry + outbox event → commit`

This path is one shared wrapper. A new action cannot skip the permission check by forgetting it.
A permission is `resource.action`: `read`, `write`, `create` or `delete` (later also `submit` and `cancel` for documents), optionally limited to branches.

## 6. Documents and ledgers

Document states: `draft → submitted → cancelled`.

- A draft can be edited. A submitted document cannot.
- A correction is a cancellation or a return, which posts reversing entries. Ledger rows are never updated or deleted.
- Invoice numbers come from a locked counter, inside the same transaction. Today there is one per business; per branch and series comes later.
- Every submit carries an idempotency key, so a double click or a retry cannot bill twice.
- A stock balance table is updated in the same transaction as the ledger and locked during posting.
  Whether stock may go negative is a business setting.
- The money ledger is double-entry: each posting's debits equal its credits.

This is designed now, although the Accounts screens come later. Adding a money ledger after
invoices exist would mean rebuilding history.

## 7. Data conventions

| Data | Rule |
|---|---|
| IDs | UUIDv7, can be created on the client (helps offline billing later) |
| Money | Integer in minor units, with currency code |
| Quantity | Exact decimal, never floating point |
| Time | UTC; shown in the business's timezone |
| Tax | Rates and rules as data; the tax applied is copied onto each invoice line |
| Custom fields | Definitions in a table, values in a JSONB column, validated against the definitions |
| Deletion | Masters are archived; issued documents are kept; personal data can be anonymised |

## 8. Shared services

- **Workflow:** a rule is data (trigger, conditions, actions). The worker reads outbox events, matches
  rules and records each run. Actions run with the same permission and business checks. Loop depth is limited.
- **Print formats:** a saved layout (blocks and fields) rendered to HTML, then printed by the browser.
  No user scripts. An issued document remembers its format version.
- **Attachments and assignment:** generic, keyed by record type and record ID. Files upload directly to
  storage, then are checked for real type and scanned before they can be downloaded.
- **Bulk import:** one engine in Platform. Each module registers its record types (fields and checks); a
  business's mapping and rules are saved as data. The worker validates first, then writes through the
  module's public functions, so permissions, rules and ledger posting are the same as for manual entry.
- **External providers** (GST, email, payments, storage): each sits behind a small interface with a fake
  version for development and tests.

## 9. Errors, logs, recovery

- Errors say what happened and what to do, with a request ID.
- Structured logs carry request ID, business ID and user ID, never passwords or personal data.
- Audit log: who, what, when, before and after. The application cannot edit it.
- Daily backups with point-in-time recovery; a restore is rehearsed before launch.

## 10. Running it

**Development:** local PostgreSQL, `web` and `worker` processes, files on disk, fake providers.

**Production (to be decided before launch):** the web app suits Vercel. The worker needs a
long-running host, either Vercel Daemons (in beta) or a small container elsewhere. Database, file
storage and malware scanning need providers.

## 11. Deliberately left out

| Not now | Add when |
|---|---|
| Microservices | Teams block each other, or one part needs to scale on its own |
| Redis / message broker | The PostgreSQL queue is measurably a bottleneck |
| Separate reporting database | Reports slow down billing |
| Offline billing | It is confirmed as a requirement; needs local storage, sync and per-terminal invoice series |
| Public API | A real integration needs it |

## 12. Open decisions

1. GST API provider.
2. Production host, database and file storage providers, and data region.
3. Offline billing: whether and when.
4. Stock valuation method (moving average is the suggested start; FIFO if needed).
5. Payment provider for subscriptions.
