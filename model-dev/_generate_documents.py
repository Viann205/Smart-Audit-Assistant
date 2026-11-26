# -*- coding: utf-8 -*-
"""Generate synthetic supporting documents (orders 51-100 + payment vouchers) with planted issues.

Keeps the 50 original document sets untouched and adds:
  * 50 more full document sets (PR, quotation, contract, PO, GRN, invoice) for the next 50
    delivered orders in the transactions CSV
  * a payment voucher for every invoice (all 100 orders)  -> SUPPORTING DOCUMENTS/PAYMENT VOUCHERS
  * planted issues: contract splitting, duplicate payments, unusual payment patterns,
    three-way-match failures and process violations
  * SUPPORTING DOCUMENTS/planted_issues.csv - the answer key (never to be read by the detector)

Run:  python _generate_documents.py
"""
import base64
import glob
import os
import random
import re
import zlib

import numpy as np
import pandas as pd
import yaml
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

SEED = 2026
DOCS = 'SUPPORTING DOCUMENTS'
CSV = 'transactions_with_all_supporting_document_columns.csv'
FOLDERS = {
    'pr': 'PURCHASE REQUISITIONS', 'qt': 'QUOTATIONS', 'con': 'CONTRACTS',
    'po': 'PURCHASE ORDERS', 'grn': 'GOODS RECEIVED', 'inv': 'INVOICE', 'pv': 'PAYMENT VOUCHERS',
}
FOOTER = 'Synthetic document created for an academic procurement-audit project.'
N_ORIGINAL = 50
N_NEW = 50

rng = random.Random(SEED)
TENDER_LIMIT = yaml.safe_load(open('audit_rules.yaml', encoding='utf-8'))['thresholds']['tender_limit']['value']

SUPPLIER_ACCOUNTS = {          # fictitious bank accounts (supplier master data)
    'Alpha_Inc':       'ACC 0110-482-7731',
    'Beta_Supplies':   'ACC 0204-915-3308',
    'Gamma_Co':        'ACC 0317-266-4459',
    'Delta_Logistics': 'ACC 0425-703-1186',
    'Epsilon_Group':   'ACC 0538-149-9020',
}
PREPARERS = ['FIN-OFF-01', 'FIN-OFF-02', 'FIN-OFF-03', 'FIN-OFF-04']
APPROVERS = ['FIN-MGR-01', 'FIN-MGR-02']


# =========================================================================== helpers
def d(s):
    return pd.Timestamp(s) if pd.notna(s) else None


def fmt_date(t):
    return t.strftime('%Y-%m-%d') if t is not None else ''


def money(x):
    return f'UGX {x:,.2f}'


def weekday(t, forward=True):
    # move a date off the weekend
    while t.weekday() >= 5:
        t += pd.Timedelta(days=1 if forward else -1)
    return t


def num_id(prefix, n, width=5):
    return f'{prefix}-{n:0{width}d}'


# =========================================================================== PDF rendering
_ss = getSampleStyleSheet()
ST = {
    'title': ParagraphStyle('t', parent=_ss['Title'], fontName='Helvetica-Bold', fontSize=16, leading=22, spaceAfter=2),
    'sub':   ParagraphStyle('s', parent=_ss['Normal'], fontSize=8.5, leading=11),
    'h':     ParagraphStyle('h', parent=_ss['Heading2'], fontName='Helvetica-Bold', fontSize=11, leading=18, spaceBefore=10),
    'body':  ParagraphStyle('b', parent=_ss['Normal'], fontSize=8.5, leading=11),
    'inv_t': ParagraphStyle('it', parent=_ss['Title'], fontName='Helvetica-Bold', fontSize=18, leading=22, alignment=TA_CENTER),
    'inv_b': ParagraphStyle('ib', parent=_ss['Normal'], fontSize=10, leading=12),
    'foot':  ParagraphStyle('f', parent=_ss['Normal'], fontSize=7.5, leading=10, textColor=colors.grey),
}


def render_standard(path, doc_title, doc_id, rows, section, text):
    # Same layout as the original documents: header, 2-column table, closing section.
    story = [
        Paragraph('SMART AUDIT ASSISTANT', ST['title']),
        Paragraph('PROCUREMENT AUDIT — SUPPORTING DOCUMENT', ST['sub']),
        Spacer(1, 4 * mm),
        Paragraph(doc_title, ST['h']),
        Paragraph(f'<b>Document ID:</b> {doc_id}', ST['sub']),
        Spacer(1, 2 * mm),
    ]
    t = Table([[k, str(v)] for k, v in rows], colWidths=[66 * mm, 104 * mm])
    t.setStyle(TableStyle([
        ('FONT', (0, 0), (0, -1), 'Helvetica-Bold', 8.5),
        ('FONT', (1, 0), (1, -1), 'Helvetica', 8.5),
        ('BACKGROUND', (0, 0), (0, -1), colors.Color(.96, .96, .96)),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.Color(.85, .85, .85)),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ]))
    story += [t, Paragraph(section, ST['h']), Paragraph(text, ST['body']),
              Spacer(1, 6 * mm), Paragraph(FOOTER, ST['foot'])]
    SimpleDocTemplate(path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                      topMargin=18 * mm, bottomMargin=18 * mm, title=doc_id).build(story)


def render_invoice(path, inv_id, rows):
    # Same layout as the original supplier invoices.
    story = [Paragraph('SUPPLIER INVOICE', ST['inv_t']), Spacer(1, 2 * mm),
             Paragraph(f'Invoice Reference: {inv_id}', ST['inv_b']), Spacer(1, 4 * mm)]
    t = Table([['Field', 'Invoice Information']] + [[k, str(v)] for k, v in rows],
              colWidths=[86 * mm, 170 * mm - 86 * mm])
    t.setStyle(TableStyle([
        ('FONT', (0, 0), (-1, 0), 'Helvetica-Bold', 9),
        ('FONT', (0, 1), (-1, -1), 'Helvetica', 9),
        ('BACKGROUND', (0, 0), (-1, 0), colors.Color(.83, .83, .83)),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.grey),
        ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
    ]))
    story += [t, Spacer(1, 4 * mm), Paragraph(FOOTER, ST['inv_b'])]
    SimpleDocTemplate(path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                      topMargin=18 * mm, bottomMargin=18 * mm, title=inv_id).build(story)


# =========================================================================== read original invoices
def _pdf_cells(path):
    data = open(path, 'rb').read()
    text = ''
    for m in re.finditer(rb'<<(.*?)>>\s*stream\r?\n(.*?)endstream', data, re.S):
        hdr, raw = m.group(1), m.group(2).strip()
        if b'ASCII85Decode' in hdr:
            raw = base64.a85decode(raw[:-2] if raw.endswith(b'~>') else raw)
        if b'FlateDecode' in hdr:
            raw = zlib.decompress(raw)
        text += raw.decode('latin-1') + '\n'
    cells, y = {}, None
    for line in text.split('\n'):
        m = re.match(r'1 0 0 1 [\d.\-]+ ([\d.\-]+) cm', line.strip())
        if m:                                  # standard layout: cell placed by cm
            y = float(m.group(1))
        m = re.search(r'BT 1 0 0 1 [\d.\-]+ ([\d.\-]+) Tm \(', line)
        if m and float(m.group(1)) > 10:       # invoice layout: cell placed by Tm
            y = float(m.group(1))
        for t in re.findall(r'\(((?:\\.|[^\\)])*)\)\s*Tj', line):
            cells.setdefault(y, []).append(t.strip())
    return {v[0]: ' '.join(v[1:]) for v in cells.values() if len(v) >= 2}


def original_invoices():
    rows = []
    for f in sorted(glob.glob(os.path.join(DOCS, FOLDERS['inv'], 'INV-*.pdf')))[:N_ORIGINAL]:
        c = _pdf_cells(f)
        rows.append({'inv_id': c['Invoice ID'], 'po_id': c['Purchase Order'], 'supplier': c['Supplier'],
                     'inv_date': d(c['Invoice Date']),
                     'inv_amount': float(c['Invoice Amount'].replace('UGX', '').replace(',', ''))})
    return rows


# =========================================================================== build order state
class Order:
    """All document fields for one order, before rendering."""

    def __init__(self, row):
        self.n = int(row.PO_ID.split('-')[1])
        self.po_id = row.PO_ID
        self.pr_id = row.PR_ID
        self.qt_id, self.con_id = num_id('QTN', self.n), num_id('CON', self.n)
        self.grn_id, self.inv_id = num_id('GRN', self.n), num_id('INV', self.n)
        self.dept, self.supplier, self.cat = row.Department, row.Supplier, row.Item_Category
        self.method, self.status = row.Procurement_Method, row.Order_Status
        self.qty, self.unit, self.neg = int(row.Quantity), float(row.Unit_Price), float(row.Negotiated_Price)
        self.order_date, self.delivery_date = d(row.Order_Date), d(row.Delivery_Date)
        lead = (self.delivery_date - self.order_date).days

        self.pr_date = self.order_date - pd.Timedelta(days=rng.randint(5, 15))
        self.q_date = self.order_date - pd.Timedelta(days=rng.randint(1, 7))
        self.q_valid = self.q_date + pd.Timedelta(days=30)
        self.con_eff = self.order_date
        self.con_exp = self.order_date + pd.Timedelta(days=364)

        if self.status == 'Partially Delivered':
            self.received = int(round(self.qty * rng.uniform(0.55, 0.9)))
        else:
            self.received = self.qty
        self.defects = int(min(row.Defective_Units, self.received))
        self.lead = lead
        self.inv_qty = self.received - self.defects            # bill only accepted units
        self.inv_price = self.neg
        self.inv_date = self.delivery_date + pd.Timedelta(days=rng.randint(1, 5))
        self.con_value = None                                   # set to PO total in finalize()
        self.extra_invoices = []                                # (inv_id, date) resubmitted copies

    @property
    def po_total(self):
        return round(self.qty * self.neg, 2)

    @property
    def inv_amount(self):
        return round(self.inv_qty * self.inv_price, 2)

    def finalize(self):
        if self.con_value is None:
            self.con_value = self.po_total


def new_orders(df):
    rest = df.iloc[N_ORIGINAL:]
    ok = rest[rest.Order_Status.isin(['Delivered', 'Partially Delivered'])
              & rest.Delivery_Date.notna() & rest.Defective_Units.notna()]
    return [Order(r) for r in ok.head(N_NEW).itertuples()]


# =========================================================================== payments
class Voucher:
    _next_extra = 9001

    def __init__(self, n, inv_id, po_id, supplier, inv_amount, inv_date):
        self.pv_id = num_id('PV', n)
        self.inv_id, self.po_id, self.supplier = inv_id, po_id, supplier
        self.inv_amount, self.amount = inv_amount, inv_amount
        self.pay_date = weekday(inv_date + pd.Timedelta(days=rng.randint(18, 30)), forward=False)
        if self.pay_date < inv_date:
            self.pay_date = weekday(inv_date + pd.Timedelta(days=21))
        self.account = SUPPLIER_ACCOUNTS[supplier]
        self.prepared = rng.choice(PREPARERS)
        self.approved = rng.choice(APPROVERS)

    @classmethod
    def extra_id(cls):
        cls._next_extra += 1
        return num_id('PV', cls._next_extra - 1)


# =========================================================================== plant issues
ISSUES = []


def log(issue_type, category, orders, docs, description, source='planted'):
    ISSUES.append({'issue_id': f'ISS-{len(ISSUES) + 1:03d}', 'issue_type': issue_type, 'category': category,
                   'po_ids': ';'.join(orders), 'documents': ';'.join(docs),
                   'description': description, 'source': source})


def plant_split(group):
    base = group[0]
    shares = [rng.uniform(0.80, 0.95) for _ in group]
    for k, (o, share) in enumerate(zip(group, shares)):
        o.dept, o.supplier, o.cat, o.method = base.dept, base.supplier, base.cat, 'RFQ'
        o.unit, o.neg = base.unit, base.neg
        o.order_date = base.order_date + pd.Timedelta(days=k)
        o.delivery_date = o.order_date + pd.Timedelta(days=base.lead)
        o.qty = int(TENDER_LIMIT * share / o.neg)
        o.received = o.qty
        o.defects = min(o.defects, int(o.qty * 0.03))
        o.inv_qty = o.received - o.defects
        o.pr_date = o.order_date - pd.Timedelta(days=rng.randint(1, 3))
        o.q_date = o.order_date - pd.Timedelta(days=1)
        o.q_valid = o.q_date + pd.Timedelta(days=30)
        o.con_eff, o.con_exp = o.order_date, o.order_date + pd.Timedelta(days=364)
        o.inv_date = o.delivery_date + pd.Timedelta(days=rng.randint(1, 5))
    total = sum(o.po_total for o in group)
    log('contract_splitting', 'contract_splitting', [o.po_id for o in group],
        [o.po_id for o in group] + [o.con_id for o in group],
        f'{len(group)} POs to {base.supplier} from {base.dept} for {base.cat} within {len(group) - 1} days, '
        f'each below the tender limit ({money(TENDER_LIMIT)}) but totalling {money(total)}; all via RFQ')


def plant_order_issues(orders):
    pool = orders[:]
    rng.shuffle(pool)
    take = lambda k: [pool.pop() for _ in range(k)]

    plant_split(take(3))
    plant_split(take(3))

    for o in take(2):
        o.con_value = round(o.po_total * rng.uniform(0.70, 0.85), 2)
        log('po_exceeds_contract_value', 'contract_splitting', [o.po_id], [o.po_id, o.con_id],
            f'PO total {money(o.po_total)} exceeds contract value {money(o.con_value)}')
    for o in take(1):
        o.con_eff = o.order_date + pd.Timedelta(days=20)
        o.con_exp = o.con_eff + pd.Timedelta(days=364)
        log('contract_after_po', 'process', [o.po_id], [o.po_id, o.con_id],
            f'contract effective {fmt_date(o.con_eff)} is after the order date {fmt_date(o.order_date)}')
    for o in take(2):
        o.q_date = o.order_date - pd.Timedelta(days=45)
        o.q_valid = o.q_date + pd.Timedelta(days=30)
        log('quotation_expired', 'process', [o.po_id], [o.qt_id, o.po_id],
            f'quotation valid until {fmt_date(o.q_valid)}, PO raised {fmt_date(o.order_date)}')
    for o in take(2):
        o.pr_date = o.order_date + pd.Timedelta(days=7)
        log('requisition_after_po', 'process', [o.po_id], [o.pr_id, o.po_id],
            f'requisition dated {fmt_date(o.pr_date)}, after the PO date {fmt_date(o.order_date)}')
    for o in take(3):
        o.received = int(round(o.qty * rng.uniform(0.70, 0.85)))
        o.defects = min(o.defects, o.received)
        o.inv_qty = o.qty
        log('short_delivery_invoiced_in_full', 'three_way_match', [o.po_id], [o.grn_id, o.inv_id],
            f'{o.qty:,} ordered, {o.received:,} received, but {o.inv_qty:,} invoiced')
    for o in take(2):
        o.inv_price = round(o.neg * rng.uniform(1.08, 1.15), 2)
        log('invoice_price_above_po', 'three_way_match', [o.po_id], [o.po_id, o.inv_id],
            f'invoiced unit price {money(o.inv_price)} vs PO negotiated price {money(o.neg)}')
    for o in take(1):
        o.inv_qty = int(round(o.qty * 1.2))
        log('invoice_qty_above_ordered', 'three_way_match', [o.po_id], [o.po_id, o.inv_id],
            f'{o.inv_qty:,} invoiced against {o.qty:,} ordered')
    paid_early = take(3)
    resubmitted = take(2)
    return paid_early, resubmitted


def build_vouchers(orig, new, paid_early, resubmitted):
    vouchers, by_order = [], {}
    for r in orig:
        v = Voucher(int(r['po_id'].split('-')[1]), r['inv_id'], r['po_id'], r['supplier'],
                    r['inv_amount'], r['inv_date'])
        vouchers.append(v); by_order[r['po_id']] = (v, r['inv_date'], None)
    for o in new:
        v = Voucher(o.n, o.inv_id, o.po_id, o.supplier, o.inv_amount, o.inv_date)
        vouchers.append(v); by_order[o.po_id] = (v, o.inv_date, o)

    # ---- payment before goods received (invoice also issued before delivery)
    for o in paid_early:
        v = by_order[o.po_id][0]
        o.inv_date = o.delivery_date - pd.Timedelta(days=6)
        v.pay_date = weekday(o.delivery_date - pd.Timedelta(days=3), forward=False)
        log('paid_before_delivery', 'payment_pattern', [o.po_id], [o.grn_id, o.inv_id, v.pv_id],
            f'paid {fmt_date(v.pay_date)}, goods received {fmt_date(o.delivery_date)} '
            f'(invoice issued {fmt_date(o.inv_date)}, also before delivery)')

    # ---- resubmitted invoice under an altered number, paid again
    for o in resubmitted:
        dup_id, dup_date = o.inv_id + 'A', o.inv_date + pd.Timedelta(days=14)
        o.extra_invoices.append((dup_id, dup_date))
        v2 = Voucher(0, dup_id, o.po_id, o.supplier, o.inv_amount, dup_date)
        v2.pv_id = Voucher.extra_id()
        vouchers.append(v2)
        log('duplicate_invoice_resubmitted', 'duplicate_payment', [o.po_id],
            [o.inv_id, dup_id, by_order[o.po_id][0].pv_id, v2.pv_id],
            f'invoice {o.inv_id} resubmitted as {dup_id} (same PO and amount {money(o.inv_amount)}); both paid')

    # ---- payment-only issues, spread over original and new orders
    used = {o.po_id for o in paid_early + resubmitted}
    candidates = [po for po, (v, inv_date, o) in by_order.items()
                  if po not in used and inv_date is not None and (o is None or o.po_id not in used)]
    rng.shuffle(candidates)
    take = lambda k: [candidates.pop() for _ in range(k)]

    for po in take(2):
        v, inv_date, _ = by_order[po]
        v2 = Voucher(0, v.inv_id, po, v.supplier, v.inv_amount, inv_date)
        v2.pv_id, v2.pay_date = Voucher.extra_id(), weekday(v.pay_date + pd.Timedelta(days=12))
        v2.prepared = rng.choice([p for p in PREPARERS if p != v.prepared])
        vouchers.append(v2)
        log('invoice_paid_twice', 'duplicate_payment', [po], [v.inv_id, v.pv_id, v2.pv_id],
            f'invoice {v.inv_id} paid by {v.pv_id} ({fmt_date(v.pay_date)}) and again by {v2.pv_id} ({fmt_date(v2.pay_date)})')
    for po in take(2):
        v, inv_date, _ = by_order[po]
        v.pay_date = weekday(inv_date - pd.Timedelta(days=3), forward=False)
        log('paid_before_invoice', 'payment_pattern', [po], [v.inv_id, v.pv_id],
            f'paid {fmt_date(v.pay_date)}, invoice dated {fmt_date(inv_date)}')
    for po in take(3):
        v, inv_date, _ = by_order[po]
        v.pay_date = weekday(inv_date + pd.Timedelta(days=rng.randint(0, 1)))
        log('unusually_fast_payment', 'payment_pattern', [po], [v.inv_id, v.pv_id],
            f'paid {(v.pay_date - inv_date).days} day(s) after invoice on 30-day terms')
    for po in take(2):
        v, _, _ = by_order[po]
        v.account = f'ACC 09{rng.randint(10, 99)}-{rng.randint(100, 999)}-{rng.randint(1000, 9999)}'
        log('bank_account_changed', 'payment_pattern', [po], [v.pv_id],
            f'paid to {v.account}; {v.supplier} master-data account is {SUPPLIER_ACCOUNTS[v.supplier]}')
    for po in take(2):
        v, _, _ = by_order[po]
        v.amount = round(v.inv_amount * rng.uniform(1.06, 1.15), 2)
        log('overpayment', 'payment_pattern', [po], [v.inv_id, v.pv_id],
            f'paid {money(v.amount)} against invoice amount {money(v.inv_amount)}')
    for po in take(2):
        v, _, _ = by_order[po]
        v.approved = v.prepared
        log('same_preparer_and_approver', 'payment_pattern', [po], [v.pv_id],
            f'voucher prepared and approved by {v.prepared}')
    for po in take(2):
        v, inv_date, _ = by_order[po]
        t = inv_date + pd.Timedelta(days=20)
        v.pay_date = t + pd.Timedelta(days=(5 - t.weekday()) % 7)        # next Saturday
        log('weekend_payment', 'payment_pattern', [po], [v.pv_id],
            f'payment released on a {v.pay_date.day_name()} ({fmt_date(v.pay_date)})')
    return vouchers


# =========================================================================== issues already in the original 50
def log_original_issues(df):
    g, i, q = (pd.DataFrame([_pdf_cells(f) for f in sorted(glob.glob(os.path.join(DOCS, FOLDERS[k], '*.pdf')))[:N_ORIGINAL]])
               for k in ('grn', 'inv', 'qt'))
    status = df.set_index('PO_ID').Order_Status
    for _, r in g.iterrows():
        po, rec, ordered = r['PO ID'], int(r['Quantity Received']), int(r['Quantity Ordered'])
        inv = i[i['Purchase Order'] == po].iloc[0]
        qinv = int(inv['Quantity Invoiced'])
        if rec < ordered and qinv > rec:
            log('short_delivery_invoiced_in_full', 'three_way_match', [po], [r['GRN ID'], inv['Invoice ID']],
                f'{ordered:,} ordered, {rec:,} received, but {qinv:,} invoiced', 'original_documents')
        elif qinv > int(r['Quantity Accepted']):
            log('rejected_units_invoiced', 'three_way_match', [po], [r['GRN ID'], inv['Invoice ID']],
                f"{int(r['Quantity Accepted']):,} accepted after inspection, {qinv:,} invoiced", 'original_documents')
        if status[po] in ('Cancelled', 'Pending'):
            log('invoice_for_undelivered_order', 'three_way_match', [po], [r['GRN ID'], inv['Invoice ID']],
                f'order status is {status[po]} but a GRN and invoice exist', 'original_documents')
        if pd.isna(r.get('Delivery Date')) or str(r.get('Delivery Date')).strip() in ('', 'N/A'):
            log('grn_missing_delivery_date', 'three_way_match', [po], [r['GRN ID']],
                'goods received note has no delivery date', 'original_documents')
    for _, r in q[q['Procurement Method'] == 'Direct Procurement'].iterrows():
        po = df.loc[df.PR_ID == r['Related PR ID'], 'PO_ID'].iloc[0]
        log('quotation_on_direct_procurement', 'process', [po], [r['Quotation ID']],
            'competitive quotation on file for a single-source (Direct Procurement) order', 'original_documents')


# =========================================================================== render
def render_order(o):
    out = lambda k, name: os.path.join(DOCS, FOLDERS[k], f'{name}.pdf')
    render_standard(out('pr', o.pr_id), 'PURCHASE REQUISITION', o.pr_id, [
        ('PR ID', o.pr_id), ('Department', o.dept), ('Request Date', fmt_date(o.pr_date)),
        ('Item Category', o.cat), ('Quantity Requested', o.qty),
        ('Estimated Unit Cost', money(o.unit)), ('Estimated Value', money(o.qty * o.unit)),
        ('Business Purpose', 'Procurement requirement for departmental operations.'),
        ('Approval Status', 'Approved for procurement')],
        'Authorization', 'Request approved subject to applicable procurement procedures and controls.')
    render_standard(out('qt', o.qt_id), 'SUPPLIER QUOTATION', o.qt_id, [
        ('Quotation ID', o.qt_id), ('Related PR ID', o.pr_id), ('Supplier', o.supplier),
        ('Quotation Date', fmt_date(o.q_date)), ('Valid Until', fmt_date(o.q_valid)),
        ('Item Category', o.cat), ('Procurement Method', o.method), ('Quantity', o.qty),
        ('Quoted Unit Price', money(o.neg)), ('Quoted Total', money(o.po_total))],
        'Supplier Declaration', 'Quoted prices are subject to the stated validity period and agreed procurement terms.')
    render_standard(out('con', o.con_id), 'PROCUREMENT CONTRACT', o.con_id, [
        ('Contract ID', o.con_id), ('Related PO ID', o.po_id), ('PR ID', o.pr_id), ('Supplier', o.supplier),
        ('Department', o.dept), ('Effective Date', fmt_date(o.con_eff)), ('Expiry Date', fmt_date(o.con_exp)),
        ('Contract Value', money(o.con_value)), ('Item Category', o.cat), ('Procurement Method', o.method)],
        'Key Terms', 'Supplier performance, deliveries and invoices are subject to verification against the '
                     'applicable purchase order and receiving records.')
    render_standard(out('po', o.po_id), 'PURCHASE ORDER', o.po_id, [
        ('PO ID', o.po_id), ('PR ID', o.pr_id), ('Supplier', o.supplier), ('Department', o.dept),
        ('Order Date', fmt_date(o.order_date)), ('Expected Delivery', fmt_date(o.delivery_date)),
        ('Procurement Method', o.method), ('Order Status', o.status), ('Item Category', o.cat),
        ('Quantity', o.qty), ('Unit Price', money(o.unit)), ('Negotiated Price', money(o.neg)),
        ('Total Amount', money(o.po_total))],
        'Terms', 'Delivery and payment are subject to verification against the purchase order and receiving evidence.')
    render_standard(out('grn', o.grn_id), 'GOODS RECEIVED NOTE', o.grn_id, [
        ('GRN ID', o.grn_id), ('PO ID', o.po_id), ('Supplier', o.supplier), ('Department', o.dept),
        ('Delivery Date', fmt_date(o.delivery_date)), ('Item Category', o.cat),
        ('Quantity Ordered', o.qty), ('Quantity Received', o.received), ('Defective Units', o.defects),
        ('Quantity Accepted', o.received - o.defects), ('Inspection Status', 'Accepted subject to verification')],
        'Receiving Officer Declaration', 'Any quantity discrepancy should be investigated against the purchase '
                                         'order, delivery documentation and invoice before payment.')
    for inv_id, inv_date in [(o.inv_id, o.inv_date)] + o.extra_invoices:
        render_invoice(out('inv', inv_id), inv_id, [
            ('Invoice ID', inv_id), ('Purchase Order', o.po_id), ('Purchase Requisition', o.pr_id),
            ('Supplier', o.supplier), ('Department', o.dept), ('Invoice Date', fmt_date(inv_date)),
            ('Item Category', o.cat), ('Quantity Invoiced', o.inv_qty), ('Agreed Unit Price', money(o.inv_price)),
            ('Invoice Amount', money(o.inv_amount)), ('Payment Terms', '30 days'),
            ('Invoice Status', 'Pending Verification')])


def render_voucher(v):
    render_standard(os.path.join(DOCS, FOLDERS['pv'], f'{v.pv_id}.pdf'), 'PAYMENT VOUCHER', v.pv_id, [
        ('Payment Voucher ID', v.pv_id), ('Invoice ID', v.inv_id), ('PO ID', v.po_id), ('Supplier', v.supplier),
        ('Invoice Amount', money(v.inv_amount)), ('Amount Paid', money(v.amount)),
        ('Payment Date', fmt_date(v.pay_date)), ('Payment Method', 'Electronic Funds Transfer'),
        ('Supplier Bank Account', v.account), ('Prepared By', v.prepared), ('Approved By', v.approved)],
        'Payment Authorization', 'Payment released against a verified invoice, purchase order and goods received note.')


# =========================================================================== main
def main():
    df = pd.read_csv(CSV)
    os.makedirs(os.path.join(DOCS, FOLDERS['pv']), exist_ok=True)

    # remove anything generated by a previous run (originals are PO/doc numbers 1-50 only)
    for k, folder in FOLDERS.items():
        for f in glob.glob(os.path.join(DOCS, folder, '*.pdf')):
            n = re.search(r'-(\d+)A?\.pdf$', f)
            if k == 'pv' or (n and int(n.group(1)) > N_ORIGINAL):
                os.remove(f)

    orig = original_invoices()
    log_original_issues(df)
    orders = new_orders(df)
    paid_early, resubmitted = plant_order_issues(orders)
    vouchers = build_vouchers(orig, orders, paid_early, resubmitted)

    for o in orders:
        o.finalize()
        render_order(o)
    for v in vouchers:
        render_voucher(v)

    # ---- mapping files (same columns as the original invoice mapping)
    map_path = os.path.join(DOCS, FOLDERS['inv'], 'invoice_transaction_mapping.csv')
    mapping = pd.read_csv(map_path)
    inv_no = pd.to_numeric(mapping.Invoice_ID.str.extract(r'^INV-(\d+)$')[0], errors='coerce')
    mapping = mapping[inv_no <= N_ORIGINAL]            # keep only the original 50 rows
    new_rows = [{'Invoice_ID': inv_id, 'PO_ID': o.po_id, 'PR_ID': o.pr_id, 'Supplier': o.supplier,
                 'Quantity_Invoiced': o.inv_qty, 'Negotiated_Unit_Price': o.inv_price,
                 'Invoice_Amount': o.inv_amount}
                for o in orders for inv_id, _ in [(o.inv_id, o.inv_date)] + o.extra_invoices]
    pd.concat([mapping, pd.DataFrame(new_rows)], ignore_index=True) \
        .to_csv(map_path, index=False, lineterminator='\n')    # original file uses LF line endings

    pd.DataFrame([{'Payment_Voucher_ID': v.pv_id, 'Invoice_ID': v.inv_id, 'PO_ID': v.po_id,
                   'Supplier': v.supplier, 'Invoice_Amount': v.inv_amount, 'Amount_Paid': v.amount,
                   'Payment_Date': fmt_date(v.pay_date), 'Supplier_Bank_Account': v.account,
                   'Prepared_By': v.prepared, 'Approved_By': v.approved} for v in vouchers]) \
        .to_csv(os.path.join(DOCS, FOLDERS['pv'], 'payment_voucher_mapping.csv'), index=False)

    pd.DataFrame([{'Supplier': s, 'Bank_Account': a} for s, a in SUPPLIER_ACCOUNTS.items()]) \
        .to_csv(os.path.join(DOCS, 'supplier_master.csv'), index=False)

    issues = pd.DataFrame(ISSUES)
    issues.to_csv(os.path.join(DOCS, 'planted_issues.csv'), index=False)

    print(f'New document sets: {len(orders)} ({orders[0].po_id} .. {orders[-1].po_id})')
    print(f'Payment vouchers : {len(vouchers)}')
    for k, folder in FOLDERS.items():
        print(f'  {folder:<24} {len(glob.glob(os.path.join(DOCS, folder, "*.pdf")))} PDFs')
    print('\nIssues in answer key:')
    print(issues.groupby(['source', 'category', 'issue_type']).size().to_string())


if __name__ == '__main__':
    main()
