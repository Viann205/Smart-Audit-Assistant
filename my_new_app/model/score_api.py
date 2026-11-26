"""CLI bridge: Next.js API -> procurement audit model v2.1 (audit_model.py).

The app is procurement-only: every accepted file is scored by the trained
procurement audit model - deterministic audit rules from audit_rules.yaml plus
a calibrated 4-detector ensemble. Its risk level, reasons and rule hits are
passed through as-is.

Intake:
- CSV/TSV/Excel; headers normalised (BOM/whitespace/case tolerant, common
  alternative names such as Vendor -> Supplier), separator auto-detected,
  encoding fallbacks, empty rows dropped.
- A file is accepted only if it has at least MIN_COLUMN_COVERAGE (85%) of the
  columns the model was trained on AND every column the model needs to score.
  Anything else is rejected with the missing columns listed (exit code 2).
- Optional department context: --history (earlier orders, for split-purchase
  and duplicate rules) and --approved (approved counterparties, for R10).
"""
import sys, json, os, warnings as _warnings
# joblib/loky otherwise shells out to wmic on Windows to count physical cores
# (~1.5s per request). Must be set before joblib is imported.
os.environ.setdefault('LOKY_MAX_CPU_COUNT', str(os.cpu_count() or 1))
import pandas as pd
import numpy as np
from pathlib import Path

# sklearn "X does not have valid feature names" noise on stderr.
_warnings.filterwarnings('ignore', category=UserWarning)

BASE = Path(__file__).resolve().parent
# The pickled model references audit_model / rule_engine by module name.
if str(BASE) not in sys.path:
    sys.path.insert(0, str(BASE))
MODEL_PATH = BASE / "anomaly_pipeline.joblib"
RULES_PATH = BASE / "audit_rules.yaml"
_artifact = None
_artifact_tried = False
_artifact_warning = None

# Columns of the training dataset (transactions_procurement_6000.csv).
TRAINING_COLUMNS = ['PO_ID', 'PR_ID', 'Department', 'Supplier', 'Order_Date', 'Delivery_Date',
                    'Item_Category', 'Order_Status', 'Quantity', 'Unit_Price', 'Negotiated_Price',
                    'Procurement_Method', 'Defective_Units', 'Compliance']
# Share of the training columns an upload must have to be accepted.
MIN_COLUMN_COVERAGE = 0.85


def get_artifact():
    """Lazy-load the trained procurement audit model (costly: ~3s sklearn unpickle).

    Rejected files never touch it (the column check runs first). Rules are re-read from model/audit_rules.yaml so edits to
    the rules file apply without re-fitting the detectors.
    """
    global _artifact, _artifact_tried, _artifact_warning
    if not _artifact_tried:
        _artifact_tried = True
        try:
            import joblib
            _artifact = joblib.load(str(MODEL_PATH))
        except Exception as e:
            _artifact = None
            _artifact_warning = f'procurement model could not be loaded ({type(e).__name__}: {e})'
            return None
        if hasattr(_artifact, 'reload_rules') and RULES_PATH.exists():
            try:
                _artifact.reload_rules(str(RULES_PATH))
            except Exception as e:
                _artifact_warning = (f'audit_rules.yaml could not be read ({type(e).__name__}: {e}); '
                                     'using the rules saved with the model')
    return _artifact


ALIASES = {
    'po_id': 'PO_ID', 'poid': 'PO_ID', 'po_number': 'PO_ID',
    'purchase_order': 'PO_ID', 'purchase_order_id': 'PO_ID', 'order_id': 'PO_ID',
    'pr_id': 'PR_ID', 'prid': 'PR_ID', 'pr_number': 'PR_ID',
    'requisition_id': 'PR_ID',
    'order_date': 'Order_Date', 'orderdate': 'Order_Date', 'date_ordered': 'Order_Date',
    'delivery_date': 'Delivery_Date', 'deliverydate': 'Delivery_Date', 'date_delivered': 'Delivery_Date',
    'unit_price': 'Unit_Price', 'unitprice': 'Unit_Price', 'price': 'Unit_Price',
    'negotiated_price': 'Negotiated_Price', 'negotiatedprice': 'Negotiated_Price',
    'agreed_price': 'Negotiated_Price',
    'quantity': 'Quantity', 'qty': 'Quantity', 'order_quantity': 'Quantity',
    'defective_units': 'Defective_Units', 'defectiveunits': 'Defective_Units',
    'defectives': 'Defective_Units', 'defects': 'Defective_Units', 'defective_qty': 'Defective_Units',
    'department': 'Department', 'dept': 'Department', 'division': 'Department',
    'supplier': 'Supplier', 'vendor': 'Supplier', 'contractor': 'Supplier',
    'item_category': 'Item_Category', 'itemcategory': 'Item_Category', 'category': 'Item_Category',
    'product_category': 'Item_Category',
    'order_status': 'Order_Status', 'orderstatus': 'Order_Status',
    'procurement_method': 'Procurement_Method', 'procurementmethod': 'Procurement_Method',
    'tender_type': 'Procurement_Method',
    'compliance': 'Compliance', 'compliant': 'Compliance', 'compliance_status': 'Compliance',
}

def _norm_header(h):
    """Strip BOM/whitespace, lowercase, drop spaces/dashes/underscores for matching."""
    s = str(h).replace('\ufeff', '').strip()
    key = s.lower().replace(' ', '').replace('_', '').replace('-', '')
    canon = ALIASES.get(key) or ALIASES.get(s.strip().lower())
    return canon or s.strip()

def normalize_columns(df):
    df = df.copy()
    df.columns = [_norm_header(c) for c in df.columns]
    # Collapse accidental duplicate headers (works on pandas 1.x and 2.x;
    # groupby(axis=1) was removed in pandas 2, so merge positionally).
    if df.columns.duplicated().any():
        cols = list(df.columns)
        seen: dict[str, int] = {}
        keep: list[int] = []
        for pos, name in enumerate(cols):
            if name not in seen:
                seen[name] = pos
                keep.append(pos)
            else:
                first = seen[name]
                base = df.iloc[:, first]
                extra = df.iloc[:, pos]
                df.iloc[:, first] = base.where(base.notna(), extra)
        df = df.iloc[:, keep]
    # Drop fully-empty rows, and fully-empty columns unless they are a known
    # procurement field: an all-blank Delivery_Date / Defective_Units is itself
    # what audit rules check (and the model needs the column to exist).
    known = set(ALIASES.values())
    empty = [c for c in df.columns if df[c].isna().all() and c not in known]
    df = df.drop(columns=empty).dropna(axis=0, how='all')
    return df

def _clean_str(v, default=''):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return default
    s = str(v).strip()
    return s if s and s.lower() != 'nan' else default

ID_HINTS = ('id', 'code', 'number', 'no', 'ref', 'key', 'po', 'pr', 'order',
            'invoice', 'receipt', 'serial', 'uuid')
DATE_HINTS = ('date', 'time', 'day', 'month', 'year', 'created', 'updated',
              'delivery', 'deadline', 'expir')
TEXT_HINTS = ('name', 'desc', 'note', 'comment', 'remark', 'reason', 'address',
              'email', 'phone', 'title', 'detail')


def sniff_separator(sample_text):
    head = sample_text[:4096]
    best, best_n = ',', -1
    for sep in [';', '\t', '|', ',']:
        lines = [ln for ln in head.splitlines() if ln.strip()][:5]
        if not lines:
            continue
        counts = [ln.count(sep) for ln in lines]
        if min(counts) >= 1 and sum(counts) > best_n:
            best, best_n = sep, sum(counts)
    return best


def read_any_table(path):
    suffix = str(path).lower()
    if suffix.endswith(('.xlsx', '.xls', '.xlsm', '.xlsb', '.ods')):
        try:
            if suffix.endswith('.xlsb'):
                return pd.read_excel(path, engine='pyxlsb')
            return pd.read_excel(path)
        except Exception:
            return pd.read_excel(path)
    raw = Path(path).read_bytes()
    text = None
    for enc in ('utf-8-sig', 'utf-8', 'latin-1'):
        try:
            text = raw.decode(enc)
            break
        except (UnicodeDecodeError, ValueError):
            continue
    if text is None:
        raise ValueError('undecodable text file')
    sep = sniff_separator(text)
    # Fast C parser first; the python engine is far slower but more forgiving.
    for engine in ('c', 'python'):
        for enc in ('utf-8-sig', 'utf-8', 'latin-1'):
            try:
                return pd.read_csv(path, encoding=enc, sep=sep, engine=engine)
            except Exception:
                continue
    return pd.read_csv(path, encoding='latin-1', sep=sep, engine='python')


def detect_roles(df):
    n = len(df)
    roles = {}
    for col in df.columns:
        s = df[col]
        name = str(col).lower()
        non_null = s.dropna()
        uniq = int(non_null.astype(str).nunique()) if len(non_null) else 0
        num = pd.to_numeric(s, errors='coerce')
        num_ok = int(num.notna().sum())
        dt_ok = 0
        # format='mixed' parses element by element (slow), and the datetime
        # role requires a date-like header anyway, so only parse those.
        if len(non_null) and any(h in name for h in DATE_HINTS):
            dt = pd.to_datetime(s, errors='coerce', format='mixed')
            dt_ok = int(pd.Series(dt).notna().sum())
        mostly_numeric = num_ok >= max(2, int(len(non_null) * 0.7)) and num_ok >= 2
        # Date-named, date-valued columns are dates even when mostly unique or
        # named like an id ("Order_Date" contains "order"). Plain numbers such
        # as a Year column stay numeric.
        is_date = (not mostly_numeric and dt_ok >= max(2, int(len(non_null) * 0.7)) and
                   any(h in name for h in DATE_HINTS + ('date', 'time')))
        is_id = (len(non_null) and
                 (uniq == n or uniq >= max(2, int(n * 0.9)) or
                  (any(h in name for h in ID_HINTS) and uniq > n * 0.5)))
        if is_date:
            roles[col] = 'datetime'
        elif is_id:
            roles[col] = 'id'
        elif mostly_numeric:
            roles[col] = 'numeric'
        elif (uniq <= max(2, int(n * 0.2)) + 1 or
              (len(non_null) and uniq <= 100 and uniq / max(1, len(non_null)) < 0.5)):
            roles[col] = 'text' if any(h in name for h in TEXT_HINTS) else 'category'
        else:
            roles[col] = 'text'
    ids = [c for c, r in roles.items() if r == 'id']
    nums = [c for c, r in roles.items() if r == 'numeric']
    if not ids:
        first = list(df.columns)[0]
        roles[first] = 'id'
    if not nums:
        best, best_n = None, -1
        for col in df.columns:
            cnt = int(pd.to_numeric(df[col], errors='coerce').notna().sum())
            if cnt > best_n:
                best, best_n = col, cnt
        if best is not None:
            roles[best] = 'numeric'
    return roles

def apply_department_context(model, history=None, approved=None):
    """Adapt the trained model to the auditing department without re-fitting.

    history  - the department's earlier orders (list of dicts). Added to the
               training history so split-purchase / duplicate rules also see
               orders from the department's previous uploads.
    approved - {field: [values]} the department approved (vendor onboarding
               etc.). Added to the known values the unknown-counterparty rule
               checks against.
    Returns (history_rows_added, approved_values_added).
    """
    added_hist = 0
    if history:
        from rule_engine import HISTORY_COLUMNS
        hist = pd.DataFrame(history).reindex(columns=HISTORY_COLUMNS)
        hist = hist[hist['PO_ID'].notna() & (hist['PO_ID'].astype(str) != '')]
        # The app sends cell text; match the training history's numeric types so
        # group rules (e.g. duplicates on Quantity / Unit_Price) compare like with like.
        for c in ('Quantity', 'Unit_Price', 'Negotiated_Price'):
            hist[c] = pd.to_numeric(hist[c], errors='coerce')
        if len(hist):
            model.add_history(hist)
            added_hist = len(hist)
    added_ok = 0
    known = model.stats_['known_values']
    for field, values in (approved or {}).items():
        if field in known and isinstance(values, list):
            new = {str(v) for v in values if str(v).strip()} - known[field]
            known[field] = known[field] | new
            added_ok += len(new)
    return added_hist, added_ok


def unknown_values(model, df, catalogue):
    """For unknown-counterparty style rules: which field values were not recognised, per row."""
    out = {}
    known = model.stats_['known_values']
    for r, col in zip(model.rules_.rules, model.rule_columns):
        if r['check']['type'] != 'not_in_known_values' or col not in catalogue:
            continue
        fields = [f for f in r['check']['fields'] if f in df.columns and f in known]
        out[col] = {f: df[f].astype(str) for f in fields}
    return out

def rule_catalogue(model):
    """Enabled rules as {column: metadata} for the payload and per-row hits."""
    out = {}
    for r, col in zip(model.rules_.rules, model.rule_columns):
        out[col] = {'id': r['id'], 'label': r.get('label', r['description']),
                    'description': r['description'], 'severity': r['severity'],
                    'category': r.get('category', ''), 'rationale': r.get('rationale', '')}
    return out

def _safe_float(v, default=0.0):
    try:
        f = float(v)
        return f if np.isfinite(f) else default
    except (TypeError, ValueError):
        return default


def column_check(df):
    """None if the file can be scored, else a user-facing reason it was rejected.

    Accepted = at least MIN_COLUMN_COVERAGE of the training columns AND every
    column the model needs (it cannot score without them).
    """
    from audit_model import REQUIRED_COLUMNS
    present = [c for c in TRAINING_COLUMNS if c in df.columns]
    coverage = len(present) / len(TRAINING_COLUMNS)
    missing = [c for c in TRAINING_COLUMNS if c not in df.columns]
    missing_required = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if coverage >= MIN_COLUMN_COVERAGE and not missing_required:
        return None
    need = int(np.ceil(MIN_COLUMN_COVERAGE * len(TRAINING_COLUMNS)))
    msg = (f'This file does not match the procurement transactions the audit model was trained on: '
           f'it has {len(present)} of the {len(TRAINING_COLUMNS)} expected columns ({coverage:.0%})')
    if coverage < MIN_COLUMN_COVERAGE:
        msg += f'; at least {need} ({MIN_COLUMN_COVERAGE:.0%}) are required'
    if missing_required:
        msg += f', and the model cannot score without: {", ".join(missing_required)}'
    msg += f'. Missing: {", ".join(missing)}.'
    msg += ' Common alternative names are accepted (e.g. Vendor for Supplier, Qty for Quantity).'
    return msg


def score_with_model(df, history=None, approved=None):
    """Run the procurement audit model; returns (result_frame, model, context)."""
    model = get_artifact()
    if model is None or not hasattr(model, 'score'):
        raise RuntimeError(_artifact_warning or 'procurement audit model unavailable')
    added_hist, added_ok = apply_department_context(model, history, approved)
    context = {'historyAdded': added_hist, 'approvedAdded': added_ok, 'historyRows': int(len(model.history_))}
    return model.score(df), model, context


def fail(message, code=1):
    print(json.dumps({'error': message}))
    sys.exit(code)


def main():
    path = sys.argv[1]
    opts = dict(zip(sys.argv[2::2], sys.argv[3::2]))

    def load_json(flag):
        try:
            with open(opts[flag], encoding='utf-8') as f:
                return json.load(f)
        except (KeyError, OSError, ValueError):
            return None
    history = load_json('--history')
    approved = load_json('--approved')
    warnings = []
    notes = []
    try:
        df = read_any_table(path)
    except Exception as e:
        fail(f'Could not read file as CSV/Excel: {e}')
    df = normalize_columns(df)
    if df.empty or len(df.columns) == 0:
        fail('No data rows found in file.')
    rejection = column_check(df)
    if rejection:
        fail(rejection, code=2)

    roles = detect_roles(df)
    id_cols = [c for c, r in roles.items() if r == 'id']
    num_cols = [c for c, r in roles.items() if r == 'numeric']
    cat_cols = [c for c, r in roles.items() if r == 'category']
    dt_cols = [c for c, r in roles.items() if r == 'datetime']
    text_cols = [c for c, r in roles.items() if r == 'text']
    # A recognised purchase-order number is the row id whenever the file has one,
    # wherever the column sits (other columns can look "unique" in small files).
    main_id = 'PO_ID' if 'PO_ID' in df.columns else id_cols[0]
    notes.append(f"Detected {len(df.columns)} columns: "
                 f"{len(num_cols)} numeric, {len(cat_cols)} category, "
                 f"{len(dt_cols)} date, {len(text_cols)} text. "
                 f"Row id: '{main_id}'.")

    try:
        proc, model, context = score_with_model(
            df, history if isinstance(history, list) else None, approved if isinstance(approved, dict) else None)
    except Exception as e:
        fail(f'The procurement audit model could not score this file ({type(e).__name__}: {e}).')

    # Calibrated score, rule hits and risk level are the model's own; nothing is re-ranked here.
    catalogue = rule_catalogue(model)
    unknown = unknown_values(model, df, catalogue)
    known = model.stats_['known_values']
    th = float(model.threshold_)
    scores = proc['anomaly_score'].astype(float)
    flags = proc['flagged'].astype(bool)
    level_of = {'High': 'HIGH', 'Medium': 'MEDIUM', 'Low': 'LOW'}
    levels = [level_of.get(str(v), 'LOW') for v in proc['risk_level']]
    excused_ids = [set(filter(None, str(x).split(', '))) for x in proc['exceptions_applied']]
    row_rules, row_reasons, row_extra = [], [], []
    for pos, i in enumerate(df.index):
        hit_cols = [c for c in catalogue if bool(proc.at[i, c])]
        hits = [dict(catalogue[c]) for c in hit_cols]
        excused_text = str(proc.at[i, 'rules_triggered'])
        for h, col in zip(hits, hit_cols):
            h['excused'] = f"{h['label']} (excused)" in excused_text
            if col in unknown:
                h['unknownValues'] = {f: v.at[i] for f, v in unknown[col].items() if v.at[i] not in known[f]}
        model_reasons = [t for t in str(proc.at[i, 'reasons']).split('; ') if t and t != 'nan']
        row_rules.append(hits)
        row_reasons.append([f"Audit rule {h['id']}: {h['label']}" + (' (excused)' if h['excused'] else '') for h in hits]
                           + model_reasons)
        row_extra.append({'rules': hits, 'modelReasons': model_reasons,
                          'detectorsAgreeing': int(proc.at[i, 'detectors_agreeing']),
                          'modelFlag': bool(proc.at[i, 'model_flag']),
                          'exceptionsApplied': sorted(excused_ids[pos])})
    rule_hits = {col: int(proc[col].sum()) for col in catalogue}
    model_info = {
        'name': 'Procurement audit model', 'version': str(getattr(model, 'version', '')),
        'threshold': th, 'highThreshold': float(model.high_threshold_),
        'contamination': float(model.contamination),
        'rulesFile': RULES_PATH.name if RULES_PATH.exists() else 'embedded in model',
        'rules': [dict(meta, hits=rule_hits[col]) for col, meta in catalogue.items()],
        'historyRows': context['historyRows'],
        'departmentHistoryRows': context['historyAdded'],
        'approvedValuesAdded': context['approvedAdded'],
    }
    anomalies = int(flags.sum())
    n_rules = sum(1 for r in row_rules if r)
    notes.append(f"Scored with the procurement audit model v{model_info['version']}: "
                 f"{len(catalogue)} audit rules + 4-detector ensemble. "
                 f"{anomalies} rows flagged ({levels.count('HIGH')} high, {levels.count('MEDIUM')} medium); "
                 f"{n_rules} triggered at least one audit rule.")
    if context['historyAdded'] or context['approvedAdded']:
        notes.append(f"Department context: {context['historyAdded']} earlier order(s) checked for split purchases "
                     f"and duplicates; {context['approvedAdded']} approved counterparty value(s) applied.")
    if _artifact_warning:
        warnings.append(_artifact_warning)

    res = []
    # Plain Python lists/dicts: per-row df.loc / Series.get was ~7s on 20k rows.
    score_list = scores.reindex(df.index).astype(float).tolist()
    flag_list = flags.reindex(df.index).tolist()
    records = df.to_dict('records')
    for pos, r in enumerate(records):
        s = score_list[pos] if np.isfinite(score_list[pos]) else 0.0
        rs = row_reasons[pos]
        po = _clean_str(r.get(main_id), f'ROW-{pos}')
        num_vals = {c: _safe_float(r.get(c), float('nan')) for c in num_cols}
        disp = {c: (None if not np.isfinite(v) else v) for c, v in num_vals.items()}
        qty = _safe_float(r.get('Quantity'), 0.0)
        neg = _safe_float(r.get('Negotiated_Price'), 0.0)
        row = {'rowIndex': int(pos), 'poId': po,
               'rowLabel': po, 'idColumn': str(main_id),
               'prId': _clean_str(r.get('PR_ID')), 'supplier': _clean_str(r.get('Supplier')),
               'department': _clean_str(r.get('Department')), 'itemCategory': _clean_str(r.get('Item_Category')),
               'quantity': qty, 'unitPrice': _safe_float(r.get('Unit_Price'), 0.0),
               # Order value as the model defines it (total_value = Quantity x Negotiated_Price).
               'negotiatedPrice': neg, 'totalAmount': qty * neg,
               'orderDate': _clean_str(r.get('Order_Date')), 'deliveryDate': _clean_str(r.get('Delivery_Date')),
               'procurementMethod': _clean_str(r.get('Procurement_Method')), 'status': _clean_str(r.get('Order_Status')),
               'riskScore': round(s, 4), 'riskLevel': levels[pos],
               'isAnomaly': flag_list[pos],
               'riskReason': '; '.join(rs) if rs else ('Flagged by the anomaly model' if flag_list[pos] else 'None'),
               'measures': disp, 'numericColumns': list(num_cols),
               'categoryColumns': list(cat_cols), 'dateColumns': list(dt_cols)}
        for col in df.columns:
            v = r.get(col)
            if isinstance(v, float) and np.isnan(v):
                row[f'col:{col}'] = ''
            elif isinstance(v, (pd.Timestamp,)):
                row[f'col:{col}'] = v.date().isoformat()
            else:
                row[f'col:{col}'] = '' if v is None else str(v)
        row.update(row_extra[pos])
        res.append(row)
    payload = {'threshold': th, 'count': len(res), 'anomalies': anomalies,
               'results': res, 'dynamic': True, 'model': model_info,
               'schema': {'idColumns': [str(c) for c in id_cols],
                          'numericColumns': [str(c) for c in num_cols],
                          'categoryColumns': [str(c) for c in cat_cols],
                          'dateColumns': [str(c) for c in dt_cols],
                          'textColumns': [str(c) for c in text_cols]},
               'columnsDetected': [str(c) for c in df.columns]}
    if notes:
        payload['notes'] = notes
    if warnings:
        payload['warnings'] = warnings
    print(json.dumps(payload, default=str))


if __name__ == '__main__':
    main()
