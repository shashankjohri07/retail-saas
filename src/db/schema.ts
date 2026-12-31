// Typed view of schema.sql, which is the source of truth for constraints and security.
import { bigint, boolean, customType, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; notNull: true; default: false }>({ dataType: () => 'bytea' });

const at = (name: string) => timestamp(name, { withTimezone: true });
const stamps = { createdAt: at('created_at').notNull().defaultNow(), updatedAt: at('updated_at').notNull().defaultNow() };

export const user = pgTable('auth_user', {
  id: text('id').primaryKey(), name: text('name').notNull(), email: text('email').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false), image: text('image'), ...stamps,
});
export const session = pgTable('auth_session', {
  id: text('id').primaryKey(), token: text('token').notNull(), expiresAt: at('expires_at').notNull(),
  ipAddress: text('ip_address'), userAgent: text('user_agent'), userId: text('user_id').notNull(), ...stamps,
});
export const account = pgTable('auth_account', {
  id: text('id').primaryKey(), accountId: text('account_id').notNull(), providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull(), accessToken: text('access_token'), refreshToken: text('refresh_token'),
  idToken: text('id_token'), accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'), scope: text('scope'), password: text('password'), ...stamps,
});
export const verification = pgTable('auth_verification', {
  id: text('id').primaryKey(), identifier: text('identifier').notNull(), value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(), ...stamps,
});
export const rateLimit = pgTable('auth_rate_limit', {
  id: text('id').primaryKey(), key: text('key').notNull(), count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

export const businesses = pgTable('businesses', {
  id: uuid('id').primaryKey(), name: text('name').notNull(), country: text('country').notNull(),
  currency: text('currency').notNull(), timezone: text('timezone').notNull(), locale: text('locale').notNull(),
  status: text('status').$type<'active' | 'suspended'>().notNull().default('active'),
  taxId: text('tax_id'), taxStatus: text('tax_status').$type<'unverified' | 'verified' | 'failed'>().notNull().default('unverified'),
  legalName: text('legal_name'), tradeName: text('trade_name'), address: text('address'),
  printFormat: text('print_format').$type<'thermal_58' | 'thermal_80' | 'a4'>().notNull().default('a4'),
  approvalThreshold: bigint('approval_threshold', { mode: 'number' }).notNull().default(0),
  allowMultiCurrency: boolean('allow_multi_currency').notNull().default(false),
  logoUrl: text('logo_url'),
  printHeader: text('print_header'),
  printFooter: text('print_footer'),
  printDeclaration: text('print_declaration'),
  createdAt: at('created_at').notNull().defaultNow(),
});
export const branches = pgTable('branches', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  type: text('type').$type<'store' | 'warehouse'>().notNull(), archivedAt: at('archived_at'),
});
export const roles = pgTable('roles', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  permissions: text('permissions').array().notNull(), isOwner: boolean('is_owner').notNull().default(false),
});
export const memberships = pgTable('memberships', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), userId: text('user_id').notNull(),
  roleId: uuid('role_id').notNull(), status: text('status').$type<'active' | 'blocked' | 'removed'>().notNull().default('active'),
  branchIds: uuid('branch_ids').array().notNull().default([]), createdAt: at('created_at').notNull().defaultNow(),
});
export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), email: text('email').notNull(),
  roleId: uuid('role_id').notNull(), branchIds: uuid('branch_ids').array().notNull().default([]),
  tokenHash: text('token_hash').notNull(), invitedBy: text('invited_by').notNull(), expiresAt: at('expires_at').notNull(),
  acceptedAt: at('accepted_at'), revokedAt: at('revoked_at'),
});
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), actorUserId: text('actor_user_id').notNull(),
  action: text('action').notNull(), entityType: text('entity_type').notNull(), entityId: text('entity_id').notNull(),
  before: jsonb('before'), after: jsonb('after'), createdAt: at('created_at').notNull().defaultNow(),
});
export const comments = pgTable('comments', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  refType: text('ref_type').notNull(), refId: uuid('ref_id').notNull(),
  author: text('author').notNull(), body: text('body').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});
export const assignments = pgTable('assignments', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  refType: text('ref_type').notNull(), refId: uuid('ref_id').notNull(),
  assigner: text('assigner').notNull(), assignee: text('assignee').notNull(),
  description: text('description'),
  status: text('status').$type<'open' | 'done'>().notNull().default('open'),
  createdAt: at('created_at').notNull().defaultNow(), doneAt: at('done_at'),
});
export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  userId: text('user_id').notNull(), kind: text('kind').notNull(),
  refType: text('ref_type'), refId: uuid('ref_id'),
  message: text('message').notNull(), link: text('link'),
  readAt: at('read_at'), createdAt: at('created_at').notNull().defaultNow(),
});
export const customers = pgTable('customers', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  type: text('type').$type<'individual' | 'company'>().notNull(), phone: text('phone'), email: text('email'),
  taxId: text('tax_id'), address: text('address'), notes: text('notes'),
  disabled: boolean('disabled').notNull().default(false), createdAt: at('created_at').notNull().defaultNow(),
});
export const suppliers = pgTable('suppliers', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  type: text('type').$type<'individual' | 'company'>().notNull(), phone: text('phone'), email: text('email'),
  taxId: text('tax_id'), address: text('address'), notes: text('notes'),
  disabled: boolean('disabled').notNull().default(false), createdAt: at('created_at').notNull().defaultNow(),
});
/** Money in the currency's smallest unit. */
const money = (name: string) => bigint(name, { mode: 'number' }).notNull().default(0);
const discount = {
  discountType: text('discount_type').$type<'percent' | 'amount'>().notNull().default('percent'), discountValue: money('discount_value'),
};
/** A named list that items can be linked to. */
const master = (name: string) => pgTable(name, {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  disabled: boolean('disabled').notNull().default(false), createdAt: at('created_at').notNull().defaultNow(),
});
export const brands = master('brands');
export const categories = master('categories');
export const units = master('units');
export const businessModules = pgTable('business_modules', {
  businessId: uuid('business_id').primaryKey(), stock: boolean('stock').notNull().default(true),
  buying: boolean('buying').notNull().default(false), accounts: boolean('accounts').notNull().default(false),
  gst: boolean('gst').notNull().default(false),
  crm: boolean('crm').notNull().default(true),
});
export const stockMoves = pgTable('stock_moves', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(), itemId: uuid('item_id').notNull(),
  qty: numeric('qty', { precision: 14, scale: 3, mode: 'number' }).notNull(),
  reason: text('reason').$type<'sale' | 'sale_cancel' | 'sale_return' | 'sale_return_cancel' | 'receive' | 'receive_cancel' | 'adjust' | 'opening' | 'transfer_out' | 'transfer_in'>().notNull(),
  refType: text('ref_type'), refId: uuid('ref_id'), createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
  costPerUnit: money('cost_per_unit'),
});
export const items = pgTable('items', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(), sku: text('sku').notNull(),
  barcode: text('barcode'), brandId: uuid('brand_id'), categoryId: uuid('category_id'), unit: text('unit').notNull(),
  description: text('description'), hsnCode: text('hsn_code'),
  isStockItem: boolean('is_stock_item').notNull().default(true),
  allowNegativeStock: boolean('allow_negative_stock').notNull().default(false),
  isSalesItem: boolean('is_sales_item').notNull().default(true),
  isPurchaseItem: boolean('is_purchase_item').notNull().default(false),
  price: money('price'), purchaseRate: money('purchase_rate'), taxRate: integer('tax_rate').notNull().default(0),
  reorderLevel: numeric('reorder_level', { precision: 14, scale: 3, mode: 'number' }),
  disabled: boolean('disabled').notNull().default(false), createdAt: at('created_at').notNull().defaultNow(),
});
export const invoices = pgTable('invoices', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(),
  number: text('number'), status: text('status').$type<'draft' | 'submitted' | 'cancelled'>().notNull().default('draft'),
  customerId: uuid('customer_id'), customerName: text('customer_name'), currency: text('currency').notNull(), ...discount,
  subtotal: money('subtotal'), lineDiscount: money('line_discount'), billDiscount: money('bill_discount'), tax: money('tax'), total: money('total'),
  createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
  submittedAt: at('submitted_at'), cancelledAt: at('cancelled_at'),
  awaitingApproval: boolean('awaiting_approval').notNull().default(false), approvalFingerprint: text('approval_fingerprint'),
  approvedBy: text('approved_by'), approvedAt: at('approved_at'),
  exchangeRate: numeric('exchange_rate', { precision: 18, scale: 6, mode: 'number' }).notNull().default(1),
  sourceId: uuid('source_id'),
});
export const invoiceLines = pgTable('invoice_lines', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), invoiceId: uuid('invoice_id').notNull(), position: integer('position').notNull(),
  itemId: uuid('item_id').notNull(), name: text('name').notNull(), sku: text('sku').notNull(), unit: text('unit').notNull(),
  price: money('price'), taxRate: integer('tax_rate').notNull(), qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull(), ...discount,
  gross: money('gross'), discount: money('discount'), billDiscount: money('bill_discount'), tax: money('tax'), total: money('total'),
});
export const invoiceCounters = pgTable('invoice_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const purchaseReceiptCounters = pgTable('purchase_receipt_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const paymentCounters = pgTable('payment_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const payments = pgTable('payments', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(),
  number: text('number'), status: text('status').$type<'draft' | 'submitted' | 'cancelled'>().notNull().default('draft'),
  partyType: text('party_type').$type<'customer' | 'supplier'>().notNull().default('customer'),
  partyId: uuid('party_id'), partyName: text('party_name'),
  mode: text('mode').$type<'cash' | 'card' | 'upi' | 'bank' | 'cheque'>().notNull(),
  reference: text('reference'), receivedAt: text('received_at').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(), currency: text('currency').notNull(), notes: text('notes'),
  createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
  submittedAt: at('submitted_at'), cancelledAt: at('cancelled_at'),
});
export const expenseCounters = pgTable('expense_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const expenses = pgTable('expenses', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(), accountId: uuid('account_id').notNull(),
  number: text('number').notNull(), status: text('status').$type<'submitted' | 'cancelled'>().notNull().default('submitted'),
  amount: bigint('amount', { mode: 'number' }).notNull(), currency: text('currency').notNull(),
  mode: text('mode').$type<'cash' | 'card' | 'upi' | 'bank' | 'cheque'>().notNull(),
  spentOn: text('spent_on').notNull(), paidTo: text('paid_to'), reference: text('reference'), notes: text('notes'),
  createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(), cancelledAt: at('cancelled_at'),
});
export const paymentParts = pgTable('payment_parts', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), paymentId: uuid('payment_id').notNull(), position: integer('position').notNull(),
  mode: text('mode').$type<'cash' | 'card' | 'upi' | 'bank' | 'cheque'>().notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
});
export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), paymentId: uuid('payment_id').notNull(),
  targetType: text('target_type').$type<'invoice' | 'receipt'>().notNull(),
  targetId: uuid('target_id').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
});
export const returnCounters = pgTable('return_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const salesReturns = pgTable('sales_returns', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<'submitted' | 'cancelled'>().notNull().default('submitted'),
  invoiceId: uuid('invoice_id').notNull(), customerId: uuid('customer_id'), customerName: text('customer_name'),
  currency: text('currency').notNull(),
  subtotal: money('subtotal'), tax: money('tax'), total: money('total'),
  reason: text('reason'), createdBy: text('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(), cancelledAt: at('cancelled_at'),
});
export const printFormats = pgTable('print_formats', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  name: text('name').notNull(), appliesTo: text('applies_to').$type<'invoice' | 'receipt' | 'return'>().notNull(),
  isDefault: boolean('is_default').notNull().default(false),
  isSystem: boolean('is_system').notNull().default(false),
  bodyHtml: text('body_html').notNull(),
  customCss: text('custom_css'),
  pageSize: text('page_size').$type<'a4' | 'thermal_80' | 'thermal_58'>().notNull().default('a4'),
  marginMm: smallint('margin_mm').notNull().default(15),
  createdAt: at('created_at').notNull().defaultNow(), updatedAt: at('updated_at').notNull().defaultNow(),
});
export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  code: text('code').notNull(), name: text('name').notNull(),
  type: text('type').$type<'asset' | 'liability' | 'equity' | 'income' | 'expense'>().notNull(),
  parentId: uuid('parent_id'),
  isGroup: boolean('is_group').notNull().default(false),
  isSystem: boolean('is_system').notNull().default(false),
  disabled: boolean('disabled').notNull().default(false),
  createdAt: at('created_at').notNull().defaultNow(),
});
export const journalEntryCounters = pgTable('journal_entry_counters', { businessId: uuid('business_id').primaryKey(), last: integer('last').notNull() });
export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  number: text('number').notNull(),
  status: text('status').$type<'submitted' | 'cancelled'>().notNull().default('submitted'),
  postingDate: text('posting_date').notNull(),
  narration: text('narration'),
  refType: text('ref_type'), refId: uuid('ref_id'),
  totalDebit: money('total_debit'), totalCredit: money('total_credit'),
  createdBy: text('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(), cancelledAt: at('cancelled_at'),
});
export const journalLines = pgTable('journal_lines', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), journalEntryId: uuid('journal_entry_id').notNull(),
  accountId: uuid('account_id').notNull(),
  debit: bigint('debit', { mode: 'number' }).notNull().default(0),
  credit: bigint('credit', { mode: 'number' }).notNull().default(0),
  partyType: text('party_type').$type<'customer' | 'supplier'>(),
  partyId: uuid('party_id'),
  narration: text('narration'),
});
export const salesReturnLines = pgTable('sales_return_lines', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), returnId: uuid('return_id').notNull(), position: integer('position').notNull(),
  invoiceLineId: uuid('invoice_line_id'), itemId: uuid('item_id').notNull(),
  name: text('name').notNull(), sku: text('sku').notNull(), unit: text('unit').notNull(),
  price: money('price'), taxRate: integer('tax_rate').notNull(),
  qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull(),
  gross: money('gross'), tax: money('tax'), total: money('total'),
});
export const purchaseReceipts = pgTable('purchase_receipts', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(),
  number: text('number'), status: text('status').$type<'draft' | 'submitted' | 'cancelled'>().notNull().default('draft'),
  supplierId: uuid('supplier_id').notNull(), supplierName: text('supplier_name'),
  currency: text('currency').notNull(),
  subtotal: money('subtotal'), tax: money('tax'), total: money('total'),
  createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
  submittedAt: at('submitted_at'), cancelledAt: at('cancelled_at'),
});
export const purchaseReceiptLines = pgTable('purchase_receipt_lines', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), receiptId: uuid('receipt_id').notNull(), position: integer('position').notNull(),
  itemId: uuid('item_id').notNull(), name: text('name').notNull(), sku: text('sku').notNull(), unit: text('unit').notNull(),
  rate: money('rate'), taxRate: integer('tax_rate').notNull(), qty: numeric('qty', { precision: 14, scale: 3, mode: 'number' }).notNull(),
  gross: money('gross'), tax: money('tax'), total: money('total'),
});
export const emailQueue = pgTable('email_queue', {
  id: uuid('id').primaryKey(),
  businessId: uuid('business_id'),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  link: text('link'),
  bodyText: text('body_text'),
  bodyHtml: text('body_html'),
  status: text('status').$type<'queued' | 'sending' | 'sent' | 'delivered' | 'bounced' | 'complained' | 'failed' | 'cancelled'>().notNull().default('queued'),
  priority: smallint('priority').notNull().default(5),
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(5),
  lastError: text('last_error'),
  idempotencyKey: text('idempotency_key'),
  providerMessageId: text('provider_message_id'),
  lastEvent: text('last_event'),
  lastEventAt: at('last_event_at'),
  sendAfter: at('send_after').notNull().defaultNow(),
  createdAt: at('created_at').notNull().defaultNow(),
  sentAt: at('sent_at'),
  refType: text('ref_type'),
  refId: uuid('ref_id'),
});
export const files = pgTable('files', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(),
  refType: text('ref_type').$type<'invoice' | 'receipt' | 'return' | 'payment' | 'customer' | 'supplier' | 'item' | 'lead' | 'quotation' | 'sales_order' | 'expense'>().notNull(),
  refId: uuid('ref_id').notNull(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: text('sha256').notNull(),
  content: bytea('content').notNull(),
  isPrivate: boolean('is_private').notNull().default(false),
  uploadedBy: text('uploaded_by').notNull(),
  uploadedAt: at('uploaded_at').notNull().defaultNow(),
});
export const platformAdmins = pgTable('platform_admins', { userId: text('user_id').primaryKey() });
export const platformAudit = pgTable('platform_audit', {
  id: uuid('id').primaryKey(), actorUserId: text('actor_user_id').notNull(), action: text('action').notNull(),
  businessId: uuid('business_id').notNull(), createdAt: at('created_at').notNull().defaultNow(),
});

export const leads = pgTable('leads', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), name: text('name').notNull(),
  company: text('company'), phone: text('phone'), email: text('email'), address: text('address'), notes: text('notes'),
  source: text('source').$type<'walk_in' | 'phone' | 'whatsapp' | 'referral' | 'website' | 'other'>().notNull().default('walk_in'),
  status: text('status').$type<'new' | 'contacted' | 'qualified' | 'converted' | 'lost'>().notNull().default('new'),
  customerId: uuid('customer_id'), createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
});
export const salesDocCounters = pgTable('sales_doc_counters', { businessId: uuid('business_id').notNull(), kind: text('kind').notNull(), last: integer('last').notNull() },
  (t) => [primaryKey({ columns: [t.businessId, t.kind] })]);
export const salesDocs = pgTable('sales_docs', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), branchId: uuid('branch_id').notNull(),
  kind: text('kind').$type<'quotation' | 'order'>().notNull(), number: text('number'),
  status: text('status').$type<'draft' | 'submitted' | 'cancelled'>().notNull().default('draft'),
  leadId: uuid('lead_id'), customerId: uuid('customer_id'), partyName: text('party_name'), sourceId: uuid('source_id'), validTill: text('valid_till'),
  currency: text('currency').notNull(), ...discount,
  subtotal: money('subtotal'), lineDiscount: money('line_discount'), billDiscount: money('bill_discount'), tax: money('tax'), total: money('total'),
  createdBy: text('created_by').notNull(), createdAt: at('created_at').notNull().defaultNow(), submittedAt: at('submitted_at'),
  awaitingApproval: boolean('awaiting_approval').notNull().default(false), approvalFingerprint: text('approval_fingerprint'),
});
export const salesDocLines = pgTable('sales_doc_lines', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), docId: uuid('doc_id').notNull(), position: integer('position').notNull(),
  itemId: uuid('item_id').notNull(), name: text('name').notNull(), sku: text('sku').notNull(), unit: text('unit').notNull(),
  price: money('price'), taxRate: integer('tax_rate').notNull(), qty: numeric('qty', { precision: 12, scale: 3, mode: 'number' }).notNull(), ...discount,
  gross: money('gross'), discount: money('discount'), billDiscount: money('bill_discount'), tax: money('tax'), total: money('total'),
});
export const approvalRules = pgTable('approval_rules', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), docType: text('doc_type').$type<'invoice' | 'quotation' | 'sales_order'>().notNull(),
  minTotal: money('min_total'), step: smallint('step').notNull(), roleId: uuid('role_id').notNull(), createdAt: at('created_at').notNull().defaultNow(),
});
export const approvals = pgTable('approvals', {
  id: uuid('id').primaryKey(), businessId: uuid('business_id').notNull(), docType: text('doc_type').notNull(), docId: uuid('doc_id').notNull(),
  step: smallint('step').notNull(), fingerprint: text('fingerprint').notNull(), decision: text('decision').$type<'approved' | 'rejected'>().notNull(),
  decidedBy: text('decided_by').notNull(), createdAt: at('created_at').notNull().defaultNow(),
});
