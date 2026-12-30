/** Default print format templates seeded on first access. Users can clone and
 *  edit them from /app/print-formats. Inline HTML, no @media print rules —
 *  those are set by the page based on pageSize + marginMm. */

export const INVOICE_A4_HTML = `
<div class="doc">
  <table class="head">
    <tr>
      <td style="width:50%;vertical-align:top">
        {{#if business.logoUrl}}<img src="{{ business.logoUrl }}" alt="" class="logo" />{{/if}}
        <h1>{{ business.tradeName }}</h1>
        <div class="muted">
          {{#if business.legalName}}{{ business.legalName }}<br/>{{/if}}
          {{#if business.address}}{{ business.address }}<br/>{{/if}}
        </div>
      </td>
      <td style="width:50%;vertical-align:top;text-align:end">
        <div class="title">Tax Invoice</div>
        <div style="font-size:14px;font-weight:600">{{ invoice.number }}</div>
        <div class="muted">
          Date: {{ invoice.date }}<br/>
          Branch: {{ branch.name }}<br/>
          {{#if business.taxId}}GSTIN: {{ business.taxId }}{{/if}}
        </div>
      </td>
    </tr>
  </table>

  {{#if business.printHeader}}
  <div class="banner">{{ business.printHeader }}</div>
  {{/if}}

  <div class="block">
    <div class="title">Bill To</div>
    {{#if customer}}
      <div style="font-weight:600">{{ customer.name }}</div>
      <div class="muted">
        {{#if customer.address}}{{ customer.address }}<br/>{{/if}}
        {{#if customer.phone}}Phone: {{ customer.phone }}{{/if}}
        {{#if customer.taxId}}<br/>GSTIN: {{ customer.taxId }}{{/if}}
      </div>
    {{else}}<div class="muted">Walk-in customer</div>{{/if}}
  </div>

  <table class="items">
    <thead>
      <tr>
        <th style="width:4%">#</th><th style="width:38%">Item</th><th style="width:8%">HSN</th>
        <th class="r" style="width:8%">Qty</th><th class="r" style="width:12%">Rate</th>
        <th class="r" style="width:10%">Tax</th><th class="r" style="width:20%">Amount</th>
      </tr>
    </thead>
    <tbody>
      {{#each lines}}
      <tr>
        <td>{{ this.index }}</td>
        <td><div style="font-weight:500">{{ this.name }}</div><div class="muted">{{ this.sku }}</div></td>
        <td>{{ this.hsn }}</td>
        <td class="r">{{ this.qty }} {{ this.unit }}</td>
        <td class="r">{{ money this.price }}</td>
        <td class="r">{{ this.taxPct }}</td>
        <td class="r">{{ money this.total }}</td>
      </tr>
      {{/each}}
    </tbody>
  </table>

  <table class="totals">
    <tr><td>Subtotal</td><td class="r">{{ money invoice.subtotal }}</td></tr>
    {{#if invoice.hasDiscount}}<tr><td>Discount</td><td class="r">- {{ money invoice.discount }}</td></tr>{{/if}}
    {{#if invoice.cgst}}<tr><td>CGST</td><td class="r">{{ money invoice.cgst }}</td></tr>{{/if}}
    {{#if invoice.sgst}}<tr><td>SGST</td><td class="r">{{ money invoice.sgst }}</td></tr>{{/if}}
    {{#if invoice.igst}}<tr><td>IGST</td><td class="r">{{ money invoice.igst }}</td></tr>{{/if}}
    <tr class="grand"><td>Total</td><td class="r">{{ money invoice.total }}</td></tr>
  </table>

  <div class="words">
    <span class="title">In words:</span>
    <span style="font-weight:500">{{ invoice.words }}</span>
  </div>

  <div class="foot">
    <div>
      <div class="title">Declaration</div>
      <div class="muted small">{{ business.declaration }}</div>
      {{#if business.printFooter}}
      <div class="title" style="margin-top:8px">Terms &amp; Conditions</div>
      <div class="muted small" style="white-space:pre-line">{{ business.printFooter }}</div>
      {{/if}}
    </div>
    <div class="signature">
      <div class="muted" style="margin-bottom:14mm">For {{ business.tradeName }}</div>
      <span class="line">Authorised Signatory</span>
    </div>
  </div>

  <div class="computer">This is a computer-generated invoice.</div>
</div>`;

export const INVOICE_A4_CSS = `
.doc { font-family: 'Inter', system-ui, sans-serif; color:#000; font-size:11px; line-height:1.4 }
.doc h1 { font-size:20px; font-weight:700; margin:0 }
.doc .muted { color:#555; font-size:10px }
.doc .small { font-size:10px }
.doc .title { font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.5px; color:#555; margin-bottom:2px }
.doc .head { width:100%; margin-bottom:12px }
.doc .banner { text-align:center; border-top:1px solid #e5e5e5; border-bottom:1px solid #e5e5e5; padding:4px 0; margin-bottom:10px; font-size:10px; color:#555 }
.doc .block { margin:10px 0; padding:8px; border:1px solid #d4d4d4; border-radius:4px }
.doc .items { width:100%; border-collapse:collapse; margin-top:8px }
.doc .items th { font-weight:600; text-align:start; font-size:10px; background:#f5f5f5; border-top:1px solid #000; border-bottom:1px solid #000; padding:4px 6px }
.doc .items td { padding:4px 6px; vertical-align:top; border-bottom:1px solid #e5e5e5 }
.doc .r { text-align:end }
.doc .logo { max-height:18mm; max-width:100%; display:block }
.doc .totals { margin-top:10px; margin-inline-start:auto; width:45%; border-collapse:collapse }
.doc .totals td { padding:2px 6px }
.doc .totals .grand td { padding-top:6px; border-top:1.5px solid #000; font-size:13px; font-weight:700 }
.doc .words { margin-top:8px; padding:6px 8px; background:#f5f5f5; border-radius:4px }
.doc .foot { margin-top:12px; display:grid; grid-template-columns:1fr 1fr; gap:10px }
.doc .signature { text-align:end; margin-top:18mm }
.doc .signature .line { display:inline-block; border-top:1px solid #000; padding-top:2px; min-width:50mm; font-size:10px }
.doc .computer { margin-top:10px; text-align:center; font-size:9px; color:#888 }
`;

export const THERMAL_HTML = `
<div class="doc">
  {{#if business.logoUrl}}<img src="{{ business.logoUrl }}" alt="" class="logo" />{{/if}}
  <h1>{{ business.tradeName }}</h1>
  <div class="muted c">
    {{#if business.address}}{{ business.address }}<br/>{{/if}}
    {{#if business.taxId}}GSTIN: {{ business.taxId }}<br/>{{/if}}
    {{#if business.printHeader}}{{ business.printHeader }}{{/if}}
  </div>
  <hr/>
  <div class="c">
    <strong>{{ invoice.number }}</strong><br/>{{ invoice.datetime }}
  </div>
  {{#if customer}}<div class="muted">To: {{ customer.name }}{{#if customer.phone}} · {{ customer.phone }}{{/if}}</div>{{/if}}
  <hr/>
  <table>
    <thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Amt</th></tr></thead>
    <tbody>
      {{#each lines}}
      <tr>
        <td>{{ this.name }}<br/><span class="muted">{{ this.qty }} × {{ money this.price }}</span></td>
        <td class="r">{{ this.qty }}</td>
        <td class="r">{{ money this.total }}</td>
      </tr>
      {{/each}}
    </tbody>
  </table>
  <hr/>
  <table class="totals">
    <tr><td>Subtotal</td><td class="r">{{ money invoice.subtotal }}</td></tr>
    {{#if invoice.hasDiscount}}<tr><td>Discount</td><td class="r">- {{ money invoice.discount }}</td></tr>{{/if}}
    {{#if invoice.hasTax}}<tr><td>Tax</td><td class="r">{{ money invoice.tax }}</td></tr>{{/if}}
    <tr class="grand"><td>Total</td><td class="r">{{ money invoice.total }}</td></tr>
  </table>
  <hr/>
  <div class="muted c">{{#if business.printFooter}}{{ business.printFooter }}{{else}}Thank you for your business.{{/if}}</div>
</div>`;

export const THERMAL_CSS = `
.doc { font-family: 'Courier New', monospace; color:#000; font-size:10px; line-height:1.4 }
.doc h1 { font-size:13px; font-weight:700; margin:0; text-align:center }
.doc .muted { color:#555; font-size:9px }
.doc .c { text-align:center }
.doc .r { text-align:end }
.doc hr { border:0; border-top:1px dashed #000; margin:6px 0 }
.doc .logo { max-height:14mm; max-width:100%; display:block; margin:0 auto 4px }
.doc table { width:100%; border-collapse:collapse }
.doc th, .doc td { padding:2px 0; text-align:start; font-size:9px }
.doc .totals td { padding:1px 0 }
.doc .totals .grand td { padding-top:6px; border-top:1px solid #000; font-size:12px; font-weight:700 }
`;
