/**
 * Fills a new "Demo Store" business with about fourteen months of sample trading.
 * Run it with `npm run seed:demo`. It never touches an existing business.
 */
import postgres from 'postgres';
import { it, vi } from 'vitest';
import { newId } from '@/lib/id';
import * as buying from '@/modules/buying';
import * as p from '@/modules/platform';
import * as selling from '@/modules/selling';
import * as stock from '@/modules/stock';

const NAME = process.env.SEED_NAME || 'Demo Store';
const DAY = 86_400_000;
const DAYS = 420;
const BILLS = Number(process.env.SEED_BILLS || 700);

// The same data on every run.
let state = 7;
const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!;

const FIRST = ['Aarav', 'Aditi', 'Amit', 'Ananya', 'Arjun', 'Deepak', 'Divya', 'Farhan', 'Gaurav', 'Isha', 'Karan', 'Kavita', 'Manish', 'Meera', 'Neha', 'Nikhil', 'Pooja', 'Priya', 'Rahul', 'Ritu', 'Sana', 'Sanjay', 'Sneha', 'Suresh', 'Tanvi', 'Varun', 'Vikram', 'Zoya'];
const LAST = ['Agarwal', 'Bhatt', 'Chauhan', 'Das', 'Gupta', 'Iyer', 'Jain', 'Khan', 'Mehta', 'Nair', 'Patel', 'Rao', 'Reddy', 'Shah', 'Sharma', 'Singh', 'Verma', 'Yadav'];
const CATEGORIES: [string, string[], number, number][] = [
  ['Shirts', ['Oxford Shirt', 'Linen Shirt', 'Check Shirt', 'Denim Shirt', 'Formal Shirt'], 699, 1999],
  ['T-shirts', ['Round Neck Tee', 'Polo Tee', 'V Neck Tee', 'Graphic Tee', 'Sports Tee'], 299, 999],
  ['Jeans', ['Slim Jeans', 'Straight Jeans', 'Cargo Pants', 'Chinos', 'Joggers'], 899, 2499],
  ['Ethnic', ['Cotton Kurta', 'Silk Saree', 'Anarkali Set', 'Nehru Jacket', 'Palazzo Set'], 799, 4999],
  ['Winterwear', ['Wool Sweater', 'Hoodie', 'Bomber Jacket', 'Cardigan', 'Thermal Set'], 999, 3999],
  ['Footwear', ['Running Shoes', 'Loafers', 'Sandals', 'Sneakers', 'Formal Shoes'], 599, 3499],
  ['Accessories', ['Leather Belt', 'Wallet', 'Cap', 'Scarf', 'Socks Pack'], 149, 1299],
  ['Kids', ['Kids Frock', 'Kids Shorts', 'Kids Tee', 'School Shoes', 'Kids Jacket'], 249, 1499],
];
const COLOURS = ['Black', 'White', 'Navy', 'Maroon', 'Olive', 'Grey'];
const BRANDS = ['Urban Thread', 'Kora', 'Northline', 'Desi Loom', 'Stride'];
const SUPPLIERS = ['Surat Textiles', 'Ludhiana Woollens', 'Tiruppur Knits', 'Agra Footwear Co', 'Jaipur Handlooms', 'Mumbai Wholesale'];

it('seeds the demo store', async () => {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!email) throw new Error('Set OWNER_EMAIL to the account that should own the demo store.');
  const admin = postgres(process.env.DATABASE_ADMIN_URL!, { max: 1, onnotice: () => {} });
  const start = Date.now();
  const at = (daysAgo: number, minute = between(0, 600)) => new Date(Math.min(start, new Date(start - daysAgo * DAY).setUTCHours(4, 30, 0, 0) + minute * 60_000));
  try {
    const [user] = await admin`select id from auth_user where lower(email) = ${email}`;
    if (!user) throw new Error('No account with that email. Sign up on the site first.');
    const [existing] = await admin`select 1 from businesses b join memberships m on m.business_id = b.id where m.user_id = ${user.id} and b.name = ${NAME}`;
    if (existing) throw new Error(`This account already has a business called ${NAME}. Nothing was changed.`);

    vi.useFakeTimers({ toFake: ['Date'], now: at(DAYS + 1) });
    const businessId = await p.createBusiness(user.id, { name: NAME, country: 'IN', currency: 'INR', timezone: 'Asia/Kolkata', locale: 'en-IN' });
    const a: p.Caller = { userId: user.id, businessId };
    await p.updateModules(a, { stock: true, buying: true, accounts: true, gst: false, crm: true });
    const branchId = (await selling.billingBranches(a))[0]!.id;
    const movedAt = (refId: string, when: Date) => admin`update stock_moves set created_at = ${when} where business_id = ${businessId} and ref_id = ${refId}`;

    const brandIds: string[] = [];
    for (const name of BRANDS) brandIds.push(await p.saveMaster(a, 'brand', { name }));

    // fast sells all the time, slow now and then (not recently), dead never.
    type Item = { id: string; price: number; cost: number; taxRate: number; kind: 'fast' | 'slow' | 'dead' };
    const items: Item[] = [];
    let n = 0;
    for (const [category, names, low, high] of CATEGORIES) {
      const categoryId = await p.saveMaster(a, 'category', { name: category });
      for (const base of names) {
        for (const colour of COLOURS.slice(0, 5)) {
          n += 1;
          const price = Math.round(between(low, high) / 10) * 10 - 1;
          const cost = Math.round(price * (0.5 + random() * 0.2));
          const taxRate = price > 2500 ? 1200 : 500;
          const kind = n % 10 < 6 ? 'fast' : n % 10 < 8 ? 'slow' : 'dead';
          const id = await stock.saveItem(a, {
            name: `${base} ${colour}`, sku: `${category.slice(0, 3).toUpperCase()}-${String(n).padStart(4, '0')}`,
            barcode: `890${String(1000000000 + n)}`, brandId: pick(brandIds), categoryId, unit: 'Nos',
            price: String(price), purchaseRate: String(cost), taxRate: String(taxRate / 100),
            reorderLevel: kind === 'fast' ? String(between(3, 8)) : '', isPurchaseItem: 'on', allowNegativeStock: 'on',
          });
          items.push({ id, price: price * 100, cost: cost * 100, taxRate, kind });
        }
      }
    }
    console.log(`${items.length} items`);

    // Opening stock, in batches so that dead and slow stock have different ages.
    const opening = async (list: Item[], daysAgo: number, qty: () => number) => {
      const when = at(daysAgo, 0);
      vi.setSystemTime(when);
      await stock.postOpeningStock(a, { branchId, lines: list.map((i) => ({ itemId: i.id, qty: qty() })) });
      await admin`update stock_moves set created_at = ${when} where business_id = ${businessId} and reason = 'opening' and item_id in ${admin(list.map((i) => i.id))}`;
    };
    const fast = items.filter((i) => i.kind === 'fast');
    const slow = items.filter((i) => i.kind === 'slow');
    const dead = items.filter((i) => i.kind === 'dead');
    await opening(fast, DAYS, () => between(8, 20));
    await opening(slow, 210, () => between(10, 30));
    await opening(dead.slice(0, dead.length / 2), 320, () => between(5, 25));
    await opening(dead.slice(dead.length / 2), 130, () => between(5, 25));

    const supplierIds: string[] = [];
    for (const name of SUPPLIERS) supplierIds.push(await buying.saveSupplier(a, { name, type: 'company' }));

    // Regulars buy all along, lapsed stopped months ago, new ones started this month.
    type Customer = { id: string; from: number; to: number; weight: number };
    const customers: Customer[] = [];
    for (let i = 0; i < 150; i++) {
      const group = i < 35 ? { from: DAYS, to: 0, weight: 6 } : i < 70 ? { from: DAYS, to: 110, weight: 2 } : i < 100 ? { from: 28, to: 0, weight: 3 } : { from: DAYS, to: 0, weight: 1 };
      const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length]}`;
      const id = await selling.saveCustomer(a, { name, type: 'individual', phone: `98${String(10000000 + i * 7919).slice(-8)}` });
      customers.push({ id, ...group });
    }
    console.log(`${customers.length} customers`);

    type Event = { daysAgo: number; run: () => Promise<unknown> };
    const events: Event[] = [];

    for (let daysAgo = DAYS - 5; daysAgo > 0; daysAgo -= 9) {
      events.push({ daysAgo, run: async () => {
        const when = at(daysAgo, 0);
        vi.setSystemTime(when);
        const chosen = new Set(Array.from({ length: 22 }, () => pick(fast)));
        const lines = [...chosen].map((i) => ({ itemId: i.id, qty: between(1, 6), rate: i.cost, taxRate: i.taxRate }));
        const expectedTotal = lines.reduce((s, l) => s + l.rate * l.qty + Math.round((l.rate * l.qty * l.taxRate) / 10_000), 0);
        const id = newId();
        const receipt = { id, branchId, supplierId: pick(supplierIds), lines, expectedTotal };
        await buying.saveReceipt(a, receipt, false);
        await admin`update purchase_receipts set created_at = ${when} where id = ${id}`;
        await buying.saveReceipt(a, receipt, true);
        await movedAt(id, when);
      } });
    }

    for (let b = 0; b < BILLS; b++) {
      // The shop is growing: recent days get more bills than old ones.
      const daysAgo = Math.floor(DAYS * random() ** 1.4);
      events.push({ daysAgo, run: async () => {
        const when = at(daysAgo);
        vi.setSystemTime(when);
        const around = customers.filter((c) => daysAgo <= c.from && daysAgo >= c.to);
        const total = around.reduce((s, c) => s + c.weight, 0);
        let mark = random() * total;
        const customer = random() < 0.2 ? undefined : around.find((c) => (mark -= c.weight) <= 0);
        // Slow items stopped selling two months ago.
        const shelf = daysAgo > 60 && daysAgo < 200 && random() < 0.15 ? slow : fast;
        const chosen = new Set(Array.from({ length: between(1, 4) }, () => pick(shelf)));
        const lines = [...chosen].map((i) => ({ item: i, qty: random() < 0.8 ? 1 : 2, discountType: 'percent' as const, discountValue: 0 }));
        const discount = { discountType: 'percent' as const, discountValue: random() < 0.15 ? 500 : 0 };
        const { total: due } = selling.billTotals(lines.map((l) => ({ ...l, price: l.item.price, taxRate: l.item.taxRate })), discount);
        const mode = pick(['cash', 'upi', 'upi', 'card'] as const);
        // Some named customers take goods on udhaar, fully or in part.
        const credit = customer && random() < 0.12;
        const received = !credit ? [{ mode, amount: due }] : random() < 0.5 ? [] : [{ mode, amount: Math.round(due / 2) }];
        const id = newId();
        const bill = { id, branchId, customerId: customer?.id ?? null, ...discount, expectedTotal: due, received,
          lines: lines.map((l) => ({ itemId: l.item.id, qty: l.qty, discountType: l.discountType, discountValue: l.discountValue })) };
        await selling.saveInvoice(a, bill, false);
        await admin`update invoices set created_at = ${when} where id = ${id}`;
        await selling.saveInvoice(a, bill, true);
        await movedAt(id, when);
      } });
    }

    events.sort((x, y) => y.daysAgo - x.daysAgo);
    for (const [i, event] of events.entries()) {
      await event.run();
      if ((i + 1) % 50 === 0) console.log(`${i + 1} of ${events.length} bills and receipts`);
    }
    console.log(`Done. Switch to "${NAME}" in the business menu.`);
  } finally {
    vi.useRealTimers();
    await admin.end();
  }
});
