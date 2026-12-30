import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { businesses, customers, invoiceLines, invoices, items, salesReturnLines, salesReturns } from '@/db/schema';
import { act, type Caller } from '@/modules/platform';

/** GSTIN format: 2 chars state + 10 PAN + 1 entity + 1 'Z' + 1 checksum = 15 chars.
 *  State code is the first two digits, zero-padded (e.g. '07' = Delhi, '27' = Maharashtra). */
export const stateCode = (gstin: string | null | undefined): string | null =>
  gstin && gstin.length >= 2 && /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : null;

/** B2C large threshold (interstate only, no GSTIN): ₹2,50,000 in major units. */
const B2CL_THRESHOLD_MINOR = 250_000_00; // ₹2.5L in paise

type InvoiceWithLines = {
  id: string; number: string; postingDate: Date; total: number; taxTotal: number; subtotal: number;
  customerName: string | null; customerGstin: string | null; customerAddress: string | null;
  lines: { hsnCode: string | null; taxRate: number; gross: number; tax: number; total: number }[];
};

/** Break down a single invoice's tax into CGST/SGST/IGST depending on the parties' states. */
function splitTax(invoice: InvoiceWithLines, businessState: string | null) {
  const customerState = stateCode(invoice.customerGstin);
  const isInterState = businessState && customerState && customerState !== businessState;
  if (isInterState) {
    return { cgst: 0, sgst: 0, igst: invoice.taxTotal, interState: true, customerState };
  }
  const half = Math.round(invoice.taxTotal / 2);
  return { cgst: half, sgst: invoice.taxTotal - half, igst: 0, interState: false, customerState };
}

async function loadInvoices(caller: Caller, from: string, to: string) {
  return act(caller, 'gst.read', async ({ tx }) => {
    const invRows = await tx.select({
      id: invoices.id, number: invoices.number, postingDate: invoices.submittedAt,
      total: invoices.total, taxTotal: invoices.tax, subtotal: invoices.subtotal,
      customerName: invoices.customerName, customerGstin: customers.taxId, customerAddress: customers.address,
    }).from(invoices)
      .leftJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(
        eq(invoices.status, 'submitted'),
        sql`${invoices.submittedAt}::date >= ${from}`,
        sql`${invoices.submittedAt}::date <= ${to}`,
      ))
      .orderBy(asc(invoices.submittedAt));

    const invIds = invRows.map((r) => r.id);
    const lineRows = invIds.length ? await tx.select({
      invoiceId: invoiceLines.invoiceId, hsnCode: items.hsnCode, taxRate: invoiceLines.taxRate,
      gross: invoiceLines.gross, tax: invoiceLines.tax, total: invoiceLines.total,
    }).from(invoiceLines).innerJoin(items, eq(items.id, invoiceLines.itemId))
      .where(inArray(invoiceLines.invoiceId, invIds)) : [];

    const linesByInvoice = new Map<string, InvoiceWithLines['lines']>();
    for (const l of lineRows) {
      const list = linesByInvoice.get(l.invoiceId) ?? [];
      list.push({ hsnCode: l.hsnCode, taxRate: l.taxRate, gross: Number(l.gross), tax: Number(l.tax), total: Number(l.total) });
      linesByInvoice.set(l.invoiceId, list);
    }
    return invRows.filter((r) => r.number && r.postingDate).map<InvoiceWithLines>((r) => ({
      id: r.id, number: r.number!, postingDate: r.postingDate!, total: Number(r.total),
      taxTotal: Number(r.taxTotal), subtotal: Number(r.subtotal),
      customerName: r.customerName, customerGstin: r.customerGstin, customerAddress: r.customerAddress,
      lines: linesByInvoice.get(r.id) ?? [],
    }));
  });
}

async function loadReturns(caller: Caller, from: string, to: string) {
  return act(caller, 'gst.read', async ({ tx }) => {
    const rows = await tx.select({
      id: salesReturns.id, number: salesReturns.number, createdAt: salesReturns.createdAt,
      total: salesReturns.total, taxTotal: salesReturns.tax, subtotal: salesReturns.subtotal,
      invoiceId: salesReturns.invoiceId, invoiceNumber: invoices.number,
      customerName: salesReturns.customerName, customerGstin: customers.taxId, customerAddress: customers.address,
    }).from(salesReturns)
      .innerJoin(invoices, eq(invoices.id, salesReturns.invoiceId))
      .leftJoin(customers, eq(customers.id, salesReturns.customerId))
      .where(and(
        eq(salesReturns.status, 'submitted'),
        sql`${salesReturns.createdAt}::date >= ${from}`,
        sql`${salesReturns.createdAt}::date <= ${to}`,
      ));
    return rows;
  });
}

async function businessState(caller: Caller): Promise<string | null> {
  return act(caller, 'gst.read', async ({ tx }) => {
    const [b] = await tx.select({ taxId: businesses.taxId }).from(businesses).where(eq(businesses.id, caller.businessId));
    return stateCode(b?.taxId);
  });
}

/** GSTR-1: outward supplies classified into B2B / B2CL / B2CS / HSN / documents / CDNR. */
export async function gstr1(caller: Caller, from: string, to: string) {
  const [state, invs, rets] = await Promise.all([businessState(caller), loadInvoices(caller, from, to), loadReturns(caller, from, to)]);

  const b2b: object[] = [];
  const b2cl: object[] = [];
  // B2CS is aggregated per (state, tax_rate).
  const b2csMap = new Map<string, { pos: string; rt: number; txval: number; iamt: number; camt: number; samt: number }>();
  const hsnMap = new Map<string, { hsn: string; rate: number; qty: number; taxable: number; iamt: number; camt: number; samt: number; count: number }>();

  for (const inv of invs) {
    const split = splitTax(inv, state);
    const posingDate = inv.postingDate.toISOString().slice(0, 10);
    const hasGstin = !!inv.customerGstin;
    const isB2CL = !hasGstin && split.interState && inv.total >= B2CL_THRESHOLD_MINOR;

    if (hasGstin) {
      // B2B: one entry per invoice with per-rate line items.
      const perRate = new Map<number, { rt: number; txval: number; iamt: number; camt: number; samt: number }>();
      for (const l of inv.lines) {
        const sub = splitTax({ ...inv, taxTotal: l.tax } as InvoiceWithLines, state);
        const entry = perRate.get(l.taxRate) ?? { rt: l.taxRate / 100, txval: 0, iamt: 0, camt: 0, samt: 0 };
        entry.txval += l.gross; entry.iamt += sub.igst; entry.camt += sub.cgst; entry.samt += sub.sgst;
        perRate.set(l.taxRate, entry);
      }
      b2b.push({
        ctin: inv.customerGstin,
        inv: [{
          inum: inv.number, idt: posingDate, val: inv.total,
          pos: split.customerState ?? state ?? '',
          inv_typ: 'R', // Regular
          itms: [...perRate.entries()].map(([, e], i) => ({ num: i + 1, itm_det: e })),
        }],
      });
    } else if (isB2CL) {
      // B2C Large: inter-state, above threshold, keep per-invoice.
      b2cl.push({
        pos: split.customerState ?? '',
        inv: [{
          inum: inv.number, idt: posingDate, val: inv.total,
          itms: inv.lines.map((l, i) => {
            const sub = splitTax({ ...inv, taxTotal: l.tax } as InvoiceWithLines, state);
            return { num: i + 1, itm_det: { rt: l.taxRate / 100, txval: l.gross, iamt: sub.igst, csamt: 0 } };
          }),
        }],
      });
    } else {
      // B2C Small: aggregate per (state, rate).
      for (const l of inv.lines) {
        const sub = splitTax({ ...inv, taxTotal: l.tax } as InvoiceWithLines, state);
        const key = `${split.customerState ?? state ?? '00'}:${l.taxRate}`;
        const entry = b2csMap.get(key) ?? { pos: split.customerState ?? state ?? '00', rt: l.taxRate / 100, txval: 0, iamt: 0, camt: 0, samt: 0 };
        entry.txval += l.gross; entry.iamt += sub.igst; entry.camt += sub.cgst; entry.samt += sub.sgst;
        b2csMap.set(key, entry);
      }
    }

    // HSN summary: aggregate per (hsn, rate).
    for (const l of inv.lines) {
      const hsn = l.hsnCode ?? '00000000';
      const key = `${hsn}:${l.taxRate}`;
      const sub = splitTax({ ...inv, taxTotal: l.tax } as InvoiceWithLines, state);
      const entry = hsnMap.get(key) ?? { hsn, rate: l.taxRate / 100, qty: 0, taxable: 0, iamt: 0, camt: 0, samt: 0, count: 0 };
      entry.taxable += l.gross; entry.iamt += sub.igst; entry.camt += sub.cgst; entry.samt += sub.sgst;
      entry.count += 1;
      hsnMap.set(key, entry);
    }
  }

  // CDNR: credit notes (our sales_returns).
  const cdnr = rets.map((r) => {
    const state2 = stateCode(r.customerGstin);
    const inter = state && state2 && state !== state2;
    return {
      ctin: r.customerGstin ?? '',
      nt: [{
        nt_num: r.number, nt_dt: new Date(r.createdAt).toISOString().slice(0, 10),
        ntty: 'C', // Credit note
        p_gst: 'N',
        inum: r.invoiceNumber ?? '', idt: new Date(r.createdAt).toISOString().slice(0, 10),
        val: Number(r.total),
        pos: state2 ?? state ?? '',
        itms: [{ num: 1, itm_det: { rt: 0, txval: Number(r.subtotal), iamt: inter ? Number(r.taxTotal) : 0, camt: inter ? 0 : Math.round(Number(r.taxTotal) / 2), samt: inter ? 0 : Number(r.taxTotal) - Math.round(Number(r.taxTotal) / 2) } }],
      }],
    };
  });

  return {
    gstin: state ? `${state}XXXXXXXXXX` : null,
    fp: `${to.slice(5, 7)}${to.slice(0, 4)}`, // MMYYYY period
    gt: invs.reduce((s, i) => s + i.total, 0),
    cur_gt: invs.reduce((s, i) => s + i.total, 0),
    b2b, b2cl,
    b2cs: [...b2csMap.values()],
    hsn: { data: [...hsnMap.values()].map((h, i) => ({ num: i + 1, ...h })) },
    cdnr,
    docs: { doc_det: [{ doc_num: 1, docs: [{ num: 1, from: invs[0]?.number ?? '', to: invs[invs.length - 1]?.number ?? '', totnum: invs.length, cancel: 0, net_issue: invs.length }] }] },
  };
}

/** GSTR-3B: summary outward supplies + tax liability. */
export async function gstr3b(caller: Caller, from: string, to: string) {
  const [state, invs, rets] = await Promise.all([businessState(caller), loadInvoices(caller, from, to), loadReturns(caller, from, to)]);

  let taxable = 0, igst = 0, cgst = 0, sgst = 0;
  for (const inv of invs) {
    const split = splitTax(inv, state);
    taxable += inv.subtotal;
    igst += split.igst; cgst += split.cgst; sgst += split.sgst;
  }
  // Credit notes reduce liability.
  let retTaxable = 0, retIgst = 0, retCgst = 0, retSgst = 0;
  for (const r of rets) {
    const custState = stateCode(r.customerGstin);
    const inter = state && custState && state !== custState;
    retTaxable += Number(r.subtotal);
    if (inter) retIgst += Number(r.taxTotal);
    else { const half = Math.round(Number(r.taxTotal) / 2); retCgst += half; retSgst += Number(r.taxTotal) - half; }
  }

  return {
    gstin: state ? `${state}XXXXXXXXXX` : null,
    ret_period: `${to.slice(5, 7)}${to.slice(0, 4)}`,
    sup_details: {
      // 3.1(a): Outward taxable supplies (other than zero rated, nil rated and exempted)
      osup_det: { txval: taxable - retTaxable, iamt: igst - retIgst, camt: cgst - retCgst, samt: sgst - retSgst, csamt: 0 },
      // 3.1(b-e): other outward categories left zero for now
      osup_zero: { txval: 0, iamt: 0, csamt: 0 },
      osup_nil_exmp: { txval: 0 },
      isup_rev: { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      osup_nongst: { txval: 0 },
    },
    // ITC and inward not computed here (needs purchase receipt classification first).
    _summary: {
      gross_sales: invs.reduce((s, i) => s + i.total, 0),
      returns: rets.reduce((s, r) => s + Number(r.total), 0),
      net_sales: invs.reduce((s, i) => s + i.total, 0) - rets.reduce((s, r) => s + Number(r.total), 0),
      bill_count: invs.length,
      return_count: rets.length,
    },
  };
}
