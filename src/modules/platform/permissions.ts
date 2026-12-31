export const ACTIONS = ['read', 'write', 'create', 'delete', 'submit', 'cancel', 'upload', 'adjust', 'return', 'return_cancel'] as const;
export type PermissionAction = (typeof ACTIONS)[number];

/** Record types and the actions that make sense for each. Adding a type here adds it to every permission screen. */
/** Grouped Frappe-style for the Permission Manager: Transactions, Masters, Operations, Admin. */
export const RECORD_TYPES = {
  // Transactions
  invoice: ['read', 'write', 'create', 'delete', 'submit', 'cancel', 'return'],
  receipt: ['read', 'write', 'create', 'delete', 'submit', 'cancel'],
  payment: ['read', 'write', 'create', 'delete', 'submit', 'cancel'],
  expense: ['read', 'create', 'cancel'],
  // CRM
  lead: ['read', 'write', 'create', 'delete'],
  quotation: ['read', 'write', 'create', 'delete', 'submit', 'cancel'],
  sales_order: ['read', 'write', 'create', 'delete', 'submit', 'cancel'],
  // Masters
  customer: ['read', 'write', 'create', 'delete', 'upload'],
  supplier: ['read', 'write', 'create', 'delete', 'upload'],
  item: ['read', 'write', 'create', 'delete', 'upload'],
  // Operations
  stock: ['read', 'adjust'],
  email: ['read', 'write'],
  // Administration
  user: ['read', 'write', 'create', 'delete'],
  role: ['read', 'write', 'create', 'delete'],
  branch: ['read', 'write', 'create', 'upload'],
  settings: ['read', 'write'],
  audit: ['read'],
  account: ['read', 'write'],
  gst: ['read'],
  print_format: ['read', 'write', 'create', 'delete'],
  file: ['read', 'write', 'create', 'delete'],
  comment: ['read', 'write', 'delete'],
  assignment: ['read', 'write', 'delete'],
} as const satisfies Record<string, readonly PermissionAction[]>;

export type RecordType = keyof typeof RECORD_TYPES;
export type Permission = { [T in RecordType]: `${T}.${(typeof RECORD_TYPES)[T][number]}` }[RecordType];

export const PERMISSIONS = Object.entries(RECORD_TYPES).flatMap(([type, actions]) => actions.map((a) => `${type}.${a}`)) as Permission[];

/** Nothing else on a record is usable without reading it, so any action brings read with it. */
export const withRead = (permissions: Permission[]) =>
  [...new Set(permissions.flatMap((p) => [`${p.split('.')[0]}.read` as Permission, p]))];

/** Roles created with each business. Owner holds everything and cannot be edited. */
export const DEFAULT_ROLES: { name: string; permissions: Permission[] }[] = [
  { name: 'Manager', permissions: ['invoice.read', 'invoice.write', 'invoice.create', 'invoice.delete', 'invoice.submit', 'invoice.cancel', 'invoice.return', 'item.read', 'item.write', 'item.create', 'item.delete', 'item.upload', 'stock.read', 'stock.adjust', 'customer.upload', 'customer.read', 'customer.write', 'customer.create', 'customer.delete', 'supplier.read', 'supplier.write', 'supplier.create', 'supplier.delete', 'supplier.upload', 'receipt.read', 'receipt.write', 'receipt.create', 'receipt.delete', 'receipt.submit', 'receipt.cancel', 'payment.read', 'payment.write', 'payment.create', 'payment.delete', 'payment.submit', 'payment.cancel', 'email.read', 'email.write', 'settings.read', 'user.read', 'user.create', 'user.write', 'user.delete', 'role.read', 'branch.read', 'branch.upload', 'audit.read', 'account.read', 'expense.read', 'expense.create', 'expense.cancel', 'account.write', 'gst.read', 'print_format.read', 'print_format.write', 'print_format.create', 'print_format.delete', 'file.read', 'file.write', 'file.create', 'file.delete', 'comment.read', 'comment.write', 'comment.delete', 'assignment.read', 'assignment.write', 'assignment.delete', 'lead.read', 'lead.write', 'lead.create', 'lead.delete', 'quotation.read', 'quotation.write', 'quotation.create', 'quotation.delete', 'quotation.submit', 'quotation.cancel', 'sales_order.read', 'sales_order.write', 'sales_order.create', 'sales_order.delete', 'sales_order.submit', 'sales_order.cancel'] },
  { name: 'Cashier', permissions: ['lead.read', 'lead.write', 'lead.create', 'quotation.read', 'quotation.write', 'quotation.create', 'quotation.submit', 'sales_order.read', 'sales_order.write', 'sales_order.create', 'sales_order.submit', 'invoice.read', 'invoice.write', 'invoice.create', 'invoice.submit', 'item.read', 'stock.read', 'customer.read', 'customer.write', 'customer.create', 'payment.read', 'payment.create', 'payment.submit', 'branch.read', 'file.read', 'file.create', 'comment.read', 'comment.write', 'assignment.read', 'assignment.write'] },
  { name: 'Warehouse staff', permissions: ['item.read', 'stock.read', 'stock.adjust', 'branch.read', 'comment.read', 'comment.write', 'assignment.read', 'assignment.write'] },
  { name: 'Accountant', permissions: ['invoice.read', 'item.read', 'stock.read', 'customer.read', 'payment.read', 'payment.create', 'payment.submit', 'branch.read', 'settings.read', 'audit.read', 'account.read', 'expense.read', 'expense.create', 'expense.cancel', 'account.write', 'gst.read', 'comment.read', 'comment.write', 'assignment.read', 'assignment.write'] },
];
