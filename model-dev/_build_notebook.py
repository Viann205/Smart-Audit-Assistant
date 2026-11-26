# -*- coding: utf-8 -*-
"""Generator for anomaly_detection_unsupervised.ipynb (v2)"""
import nbformat as nbf

CELLS = []

def md(src):
    CELLS.append(('md', src))

def code(src):
    CELLS.append(('code', src))

md(r"""# Procurement Anomaly Detection (Unsupervised) — v2

**Purpose:** flag unusual / high-risk procurement transactions for a **smart audit system**.

**Approach:** strictly **unsupervised**. The `Compliance` field shipped with the dataset is **set aside on load and never used**. "Normal" purchasing behaviour is learned from the transaction record itself.

The model has two layers:

1. **Audit rules** — deterministic red flags defined in **`audit_rules.yaml`** (price above list, delivered before ordered, split purchases, duplicates, direct procurement over the tender limit …). Auditors can edit thresholds, switch rules on/off and record approved exceptions without touching code.
2. **Anomaly ensemble** — IsolationForest, LocalOutlierFactor, OneClassSVM and a robust z-score detector. Each detector's output is converted to a **percentile of the training history**, and the ensemble score is the **maximum** percentile (0–1).

| Item | Value |
|---|---|
| Data | `transactions_procurement_6000.csv` — 6,000 transactions, 2022–2024 |
| Model code | `audit_model.py` + `rule_engine.py` (importable by the audit backend) |
| Audit rules | `audit_rules.yaml` |
| Audit appetite | `CONTAMINATION = 0.10` → the model flags the ~10% most unusual transactions; rule violations are flagged on top |

Run the cells top-to-bottom — the notebook is self-contained.
""")

code(r"""%matplotlib inline
import os
import warnings
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.model_selection import train_test_split, KFold
from sklearn.metrics import roc_auc_score
from scipy.stats import spearmanr

from audit_model import AuditAnomalyModel, FEATURES, FEATURE_LABELS
from rule_engine import RuleEngine

warnings.filterwarnings('ignore')
sns.set_theme(style='whitegrid', palette='Set2')
pd.set_option('display.max_columns', None)
pd.set_option('display.width', 160)
pd.set_option('display.max_colwidth', 120)

DATA_PATH     = 'transactions_procurement_6000.csv'
RANDOM_STATE  = 42
CONTAMINATION = 0.10   # share of transactions the model flags (audit appetite)
np.random.seed(RANDOM_STATE)
""")

md(r"""## 1. Load the data and set `Compliance` aside

`Compliance` is popped out of the frame immediately and is **never referenced again**. The unique IDs (`PO_ID`, `PR_ID`) stay in the frame for the audit worklist but are not model features.
""")

code(r"""df = pd.read_csv(DATA_PATH)

# ---- strictly unsupervised: remove the human-provided label immediately ----
compliance_set_aside = df.pop('Compliance')

print(f'Transactions: {len(df):,}   Columns: {df.shape[1]}')
print(f'Label column "{compliance_set_aside.name}" set aside (not used anywhere below).')
df.head()
""")

md(r"""## 2. Exploratory analysis (label-free)""")

code(r"""print('=== Missing values ===')
print(df.isna().sum()[lambda s: s > 0].to_string())

for c in ['Department', 'Supplier', 'Item_Category', 'Order_Status', 'Procurement_Method']:
    print(f'\n=== {c} ===')
    print(df[c].value_counts().to_string())

print('\n=== Numeric summary ===')
print(df[['Quantity', 'Unit_Price', 'Negotiated_Price', 'Defective_Units']]
      .describe(percentiles=[.01, .5, .99]).round(2).to_string())

lead = (pd.to_datetime(df['Delivery_Date'], errors='coerce') - pd.to_datetime(df['Order_Date'])).dt.days
print('\n=== Raw audit red-flags (informational) ===')
print(f'  Negotiated_Price > Unit_Price : {(df["Negotiated_Price"] > df["Unit_Price"]).sum():,}')
print(f'  Delivered before ordered      : {(lead < 0).sum():,}')
print(f'  Delivery date missing         : {df["Delivery_Date"].isna().sum():,}')
print(f'  Defective-units missing       : {df["Defective_Units"].isna().sum():,}')
""")

md(r"""## 3. What changed from v1 and why

An evaluation of v1 found these problems; v2 addresses each one:

| v1 problem | v2 fix |
|---|---|
| Missing values were filled with the median of the *batch being scored* → scoring a single new transaction crashed (`Input contains NaN`), and scores depended on the batch | All fill values and statistics are learned at training time and stored in the model |
| Min–max scaling let new scores exceed 1 (demo row scored 3.5; one detector reached 7.2) | Each detector is calibrated to a **percentile of the training history** → score always in [0, 1] |
| Standardised one-hot columns made rare categories look anomalous (57% of "Partially Delivered" orders flagged) | Categories are **not** part of the distance; they are used as context in rules and in the peer-price feature |
| Certain violations (delivered before order date) were caught only 11% of the time; split purchases and duplicates cannot be seen by a per-row model at all | Explicit **audit rules** layer, configured in `audit_rules.yaml`, including group rules that compare an order with past orders |
| EllipticEnvelope was unstable (ρ = 0.84) and produced unbounded scores; DBSCAN cannot score new data | Replaced by a robust z-score detector, which is stable and explains itself |
| Averaging detectors diluted strong single-detector signals | Ensemble uses the **max** calibrated percentile |
| Flags had no explanation | Every flag carries the rules triggered and the fields that are extreme vs. history |
""")

md(r"""## 4. Features and audit rules

Features (all numeric, derived only from the transaction itself, filled with **training** medians when missing):
""")

code(r"""pd.DataFrame({'feature': FEATURES, 'meaning': [FEATURE_LABELS[f] for f in FEATURES]})""")

md(r"""Audit rules, loaded from `audit_rules.yaml`. `expected_hits` is the number of transactions each rule flags in this dataset, measured before the rule was enabled. Thresholds marked *historical* are stand-ins derived from the data because no procurement policy was available.""")

code(r"""rules_cfg = RuleEngine.from_yaml('audit_rules.yaml').config
pd.DataFrame([{k: r.get(k) for k in ['id', 'label', 'category', 'severity', 'enabled',
                                     'suppressible', 'scope', 'expected_hits']}
              for r in rules_cfg['rules']]).set_index('id')
""")

code(r"""pd.DataFrame([{'threshold': k, 'value': v['value'], 'basis': v['basis'], 'note': v.get('note', '')}
              for k, v in rules_cfg['thresholds'].items()]).set_index('threshold')
""")

md(r"""## 5. Validation on held-out data with planted anomalies

Without trustworthy labels, the most direct test is: **does the model catch transactions we know are wrong?**

1. Split the data 80 / 20. The model is fitted on the 80% only.
2. Take the clean rows of the held-out 20% (no existing red flags) and **plant** a specific irregularity in each copy (inflated price, huge quantity, high defect rate, very late delivery …).
3. Measure the share of planted rows that get flagged (**recall**), and the share of untouched held-out rows that get flagged (**false-positive rate**).

The previous model (v1) is re-fitted on the same split as a baseline. The split seed here (7) differs from the one used while designing v2, so this is a fresh check.
""")

code(r"""train_df, test_df = train_test_split(df, test_size=0.20, random_state=7)
model_val = AuditAnomalyModel(contamination=CONTAMINATION, random_state=RANDOM_STATE).fit(train_df)
print(f'Fitted on {len(train_df):,} rows  |  model threshold = {model_val.threshold_:.4f}')


# ---- v1 baseline, re-implemented compactly for a like-for-like comparison ----
def fit_v1(train):
    from sklearn.preprocessing import StandardScaler
    from sklearn.ensemble import IsolationForest
    from sklearn.neighbors import LocalOutlierFactor
    from sklearn.covariance import EllipticEnvelope
    from sklearn.svm import OneClassSVM
    cats = ['Department', 'Supplier', 'Item_Category', 'Order_Status', 'Procurement_Method']
    od = pd.to_datetime(train['Order_Date']); dd = pd.to_datetime(train['Delivery_Date'], errors='coerce')
    med = {'lead': (dd - od).dt.days.median(), 'defr': (train['Defective_Units'] / train['Quantity']).median()}

    def feats(r):
        o = pd.to_datetime(r['Order_Date']); d = pd.to_datetime(r['Delivery_Date'], errors='coerce')
        fe = r[cats + ['Quantity', 'Unit_Price', 'Negotiated_Price']].copy()
        fe['lead'] = (d - o).dt.days.fillna(med['lead']); fe['month'] = o.dt.month
        fe['disc'] = 1 - r['Negotiated_Price'] / r['Unit_Price']; fe['value'] = r['Quantity'] * r['Unit_Price']
        fe['defr'] = (r['Defective_Units'] / r['Quantity']).fillna(med['defr'])
        fe['f1'] = (r['Negotiated_Price'] > r['Unit_Price']).astype(int)
        fe['f2'] = d.isna().astype(int); fe['f3'] = r['Defective_Units'].isna().astype(int)
        return pd.get_dummies(fe, columns=cats, dtype=float)

    F = feats(train); cols = F.columns
    sc = StandardScaler().fit(F.values); X = sc.transform(F.values)
    dets = [IsolationForest(contamination=CONTAMINATION, random_state=RANDOM_STATE, n_jobs=-1),
            LocalOutlierFactor(contamination=CONTAMINATION, novelty=True, n_neighbors=40),
            EllipticEnvelope(contamination=CONTAMINATION, random_state=RANDOM_STATE, support_fraction=0.9),
            OneClassSVM(nu=CONTAMINATION, gamma='scale')]
    mm = []
    for d in dets:
        s = -d.fit(X).decision_function(X); mm.append((s.min(), s.max()))

    def score(r):
        Xs = sc.transform(feats(r).reindex(columns=cols, fill_value=0.0).values)
        return np.mean([(-d.decision_function(Xs) - lo) / (hi - lo) for d, (lo, hi) in zip(dets, mm)], axis=0)
    return score, np.quantile(score(train), 1 - CONTAMINATION)


v1_score, v1_thr = fit_v1(train_df)
""")

code(r"""# clean = held-out rows that trigger no audit rule
clean = test_df[~model_val.score(test_df)[model_val.rule_columns].any(axis=1)].copy()
od = pd.to_datetime(clean['Order_Date'])
dd = pd.to_datetime(clean['Delivery_Date'])
fmt = lambda s: s.dt.strftime('%Y-%m-%d')
tender_limit = model_val.rules_.thresholds['tender_limit']


def plant_split(r):
    # each order resized to 80% of the tender limit, plus a twin order one day later
    q = (0.8 * tender_limit / r.Negotiated_Price).round()
    a = r.assign(Quantity=q, Defective_Units=(q * r.Defective_Units / r.Quantity).round())
    b = a.assign(PO_ID=a.PO_ID + '-B', Order_Date=fmt(od + pd.Timedelta(days=1)),
                 Delivery_Date=fmt(dd + pd.Timedelta(days=1)))
    return pd.concat([a, b], ignore_index=True)


PLANTED = {
    'Unit price x2':                lambda r: r.assign(Unit_Price=r.Unit_Price * 2, Negotiated_Price=r.Negotiated_Price * 2),
    'Unit price x3':                lambda r: r.assign(Unit_Price=r.Unit_Price * 3, Negotiated_Price=r.Negotiated_Price * 3),
    'Quantity x3':                  lambda r: r.assign(Quantity=r.Quantity * 3, Defective_Units=r.Defective_Units * 3),
    'Quantity x6':                  lambda r: r.assign(Quantity=r.Quantity * 6, Defective_Units=r.Defective_Units * 6),
    'No discount negotiated':       lambda r: r.assign(Negotiated_Price=r.Unit_Price),
    'Discount 35%':                 lambda r: r.assign(Negotiated_Price=r.Unit_Price * 0.65),
    'Defect rate 20%':              lambda r: r.assign(Defective_Units=(r.Quantity * 0.20).round()),
    'Defect rate 40%':              lambda r: r.assign(Defective_Units=(r.Quantity * 0.40).round()),
    'Delivery 75 days after order': lambda r: r.assign(Delivery_Date=fmt(od + pd.Timedelta(days=75))),
    'Delivery 200 days after order':lambda r: r.assign(Delivery_Date=fmt(od + pd.Timedelta(days=200))),
    'Price 30% above list':         lambda r: r.assign(Negotiated_Price=r.Unit_Price * 1.3),
    'Delivered before ordered':     lambda r: r.assign(Delivery_Date=fmt(od - pd.Timedelta(days=10))),
    'New, unknown supplier':        lambda r: r.assign(Supplier='Unregistered_Vendor_Ltd'),
    'Split purchase (2 x 80% of limit)': plant_split,
}

base_v2 = model_val.score(clean)
base_v1 = v1_score(clean)
rows = []
for name, plant in PLANTED.items():
    bad = plant(clean.copy())
    s2 = model_val.score(bad)
    s1 = v1_score(bad)
    y = np.r_[np.zeros(len(clean)), np.ones(len(bad))]
    rows.append({
        'planted anomaly': name,
        'v1 recall': (s1 >= v1_thr).mean(),
        'v2 model-only recall': s2['model_flag'].mean(),
        'v2 model+rules recall': s2['flagged'].mean(),
        'v1 AUC': roc_auc_score(y, np.r_[base_v1, s1]),
        'v2 AUC': roc_auc_score(y, np.r_[base_v2['anomaly_score'], s2['anomaly_score']]),
    })
val = pd.DataFrame(rows).set_index('planted anomaly')
val.loc['MEAN'] = val.mean()

print(f'Clean held-out rows: {len(clean):,}')
print(f'Untouched clean rows flagged (false-positive rate):')
print(f'  v1               : {(base_v1 >= v1_thr).mean():.1%}')
print(f'  v2 model-only    : {base_v2["model_flag"].mean():.1%}')
print(f'  v2 model+rules   : {base_v2["flagged"].mean():.1%}')
(val * 100).round(1)
""")

code(r"""plot = val.drop('MEAN')[['v1 recall', 'v2 model-only recall', 'v2 model+rules recall']] * 100
ax = plot.plot.barh(figsize=(10, 7), color=['#bbbbbb', '#66c2a5', '#1b7f5f'])
ax.invert_yaxis()
ax.set_xlabel('% of planted anomalies flagged')
ax.set_title('Recall on planted anomalies (held-out data)')
ax.legend(loc='lower right')
plt.tight_layout()
plt.show()
""")

md(r"""## 6. Stability (label-free)

Each row is scored by a model that never saw it (5-fold), and compared with the score from the full-data model. A stable model gives the same ranking and largely the same worklist.
""")

code(r"""model = AuditAnomalyModel(contamination=CONTAMINATION, random_state=RANDOM_STATE).fit(df)
full_pct = model.detector_percentiles(df)

kf = KFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
oof_pct = pd.DataFrame(index=df.index, columns=full_pct.columns, dtype=float)
for tr, te in kf.split(df):
    fold_model = AuditAnomalyModel(contamination=CONTAMINATION, random_state=RANDOM_STATE).fit(df.iloc[tr])
    oof_pct.iloc[te] = fold_model.detector_percentiles(df.iloc[te]).values

print('Spearman rank correlation, out-of-fold vs full-data (1.0 = identical ranking)')
for m in full_pct.columns:
    print(f'  {m:<20} rho = {spearmanr(oof_pct[m], full_pct[m])[0]:.3f}')
full_ens, oof_ens = full_pct.max(axis=1), oof_pct.max(axis=1)
print(f'  {"ENSEMBLE":<20} rho = {spearmanr(oof_ens, full_ens)[0]:.3f}')

n_top = int(CONTAMINATION * len(df))
overlap = len(set(full_ens.nlargest(n_top).index) & set(oof_ens.nlargest(n_top).index)) / n_top
print(f'\nTop-{CONTAMINATION:.0%} worklist overlap, full-fit vs out-of-fold: {overlap:.1%}')
""")

md(r"""## 7. Production model — fitted on all 6,000 transactions

The model from section 6 (`model`) was fitted on the full dataset. It is saved as a single object; the backend loads it with `AuditAnomalyModel.load(...)`.
""")

code(r"""os.makedirs('models', exist_ok=True)
model.save(os.path.join('models', 'anomaly_pipeline.joblib'))
print('Saved -> models/anomaly_pipeline.joblib')
print(f'Model threshold   : {model.threshold_:.4f}  (top {CONTAMINATION:.0%} anomaly score)')
print(f'High-risk cut-off : {model.high_threshold_:.4f}  (top {1 - model.high_risk_quantile:.0%})')

result = model.score(df)
print(f'\nFlagged by model : {result["model_flag"].sum():,}')
print(f'Flagged by rules : {result[model.rule_columns].any(axis=1).sum():,}')
print(f'Flagged in total : {result["flagged"].sum():,} of {len(df):,} ({result["flagged"].mean():.1%})')
print('\nRisk levels:')
print(result['risk_level'].value_counts().reindex(['High', 'Medium', 'Low']).to_string())
print('\nRule hits:')
print(result[model.rule_columns].sum().to_string())
""")

code(r"""fig, axes = plt.subplots(1, 2, figsize=(14, 4.5))

sns.histplot(result['anomaly_score'], bins=50, ax=axes[0])
axes[0].axvline(model.threshold_, color='crimson', ls='--', label=f'flag threshold = {model.threshold_:.3f}')
axes[0].set_title('Ensemble anomaly score (training-history percentile)')
axes[0].legend()

rate = result.groupby(df['Order_Status'])[['model_flag', 'flagged']].mean() * 100
rate.columns = ['model only', 'model + rules']
rate.plot.bar(ax=axes[1], color=['#66c2a5', '#1b7f5f'])
axes[1].axhline(CONTAMINATION * 100, color='grey', ls=':', lw=1)
axes[1].set_title('Flag rate by order status (%)')
axes[1].set_xlabel('')
axes[1].tick_params(axis='x', rotation=20)
plt.tight_layout()
plt.show()
""")

md(r"""## 8. Audit worklist — what an auditor actually reviews

High-risk transactions first (rule violations, then the most extreme scores), each with a plain-language reason.
""")

code(r"""cols = ['PO_ID', 'Supplier', 'Department', 'Item_Category', 'Order_Status', 'Quantity',
        'Unit_Price', 'Negotiated_Price', 'Defective_Units', 'Order_Date', 'Delivery_Date']
worklist = (df[cols].join(result[['risk_level', 'anomaly_score', 'detectors_agreeing',
                                   'rules_triggered', 'reasons']])
            .loc[result['flagged']]
            .assign(_rank=lambda d: d['risk_level'].map({'High': 0, 'Medium': 1}))
            .sort_values(['_rank', 'anomaly_score'], ascending=[True, False])
            .drop(columns='_rank'))
worklist.to_csv('audit_worklist.csv', index=False)
print(f'{len(worklist):,} flagged transactions written to audit_worklist.csv')
worklist.head(20).round(4)
""")

code(r"""# ---- what drives the flags: count each reason among model-flagged rows ----
reason_counts = (result.loc[result['model_flag'], 'reasons'].str.split('; ').explode()
                 .str.replace(r' \((top|bottom).*\)$', '', regex=True)
                 .value_counts())
reason_counts.head(12).iloc[::-1].plot.barh(figsize=(9, 5), color='steelblue')
plt.title('Most common reasons among model-flagged transactions')
plt.xlabel('number of flagged transactions')
plt.tight_layout()
plt.show()
""")

md(r"""## 9. Scoring new transactions

The backend only needs `audit_model.py` and the saved file:

```python
from audit_model import AuditAnomalyModel
model = AuditAnomalyModel.load('models/anomaly_pipeline.joblib')
result = model.score(new_orders_df)     # or model.score({...}) for a single order
model.add_history(new_orders_df)        # so later split-purchase / duplicate checks see them
model.reload_rules('audit_rules.yaml')  # after auditors edit the rules - no re-fit needed
```

Scoring one transaction at a time works, including with missing fields.
""")

code(r"""prod = AuditAnomalyModel.load(os.path.join('models', 'anomaly_pipeline.joblib'))

demo = pd.DataFrame([
    {   # ordinary-looking supply order
        'PO_ID': 'PO-DEMO-01', 'Department': 'Finance', 'Supplier': 'Beta_Supplies',
        'Order_Date': '2023-08-15', 'Delivery_Date': '2023-09-05', 'Item_Category': 'MRO',
        'Order_Status': 'Completed', 'Quantity': 940, 'Unit_Price': 58.0,
        'Negotiated_Price': 52.2, 'Procurement_Method': 'RFQ', 'Defective_Units': 14.0,
    },
    {   # big value, delivered but no delivery date or defect count recorded
        'PO_ID': 'PO-DEMO-02', 'Department': 'Operations', 'Supplier': 'Gamma_Co',
        'Order_Date': '2024-01-15', 'Delivery_Date': None, 'Item_Category': 'Electronics',
        'Order_Status': 'Delivered', 'Quantity': 7800, 'Unit_Price': 210.0,
        'Negotiated_Price': 180.0, 'Procurement_Method': 'Direct Procurement',
        'Defective_Units': None,
    },
    {   # negotiated ABOVE list price - textbook audit red flag
        'PO_ID': 'PO-DEMO-03', 'Department': 'Administration', 'Supplier': 'Alpha_Inc',
        'Order_Date': '2022-11-30', 'Delivery_Date': '2023-02-10', 'Item_Category': 'Packaging',
        'Order_Status': 'Partially Delivered', 'Quantity': 4300, 'Unit_Price': 40.0,
        'Negotiated_Price': 55.0, 'Procurement_Method': 'Direct Procurement',
        'Defective_Units': 700.0,
    },
    {   # looks ordinary, but the supplier is not in the vendor history
        'PO_ID': 'PO-DEMO-04', 'Department': 'IT', 'Supplier': 'Omega_Trading',
        'Order_Date': '2023-05-02', 'Delivery_Date': '2023-05-20', 'Item_Category': 'Electronics',
        'Order_Status': 'Completed', 'Quantity': 800, 'Unit_Price': 60.0,
        'Negotiated_Price': 55.0, 'Procurement_Method': 'RFQ', 'Defective_Units': 10.0,
    },
])

demo_result = demo[['PO_ID']].join(prod.score(demo)[['anomaly_score', 'flagged', 'risk_level',
                                                     'rules_triggered', 'reasons']])
demo_result.round(4)
""")

code(r"""# ---- group rules work across calls: a split purchase arriving as two separate orders ----
first  = dict(demo.iloc[0], PO_ID='PO-DEMO-10', Supplier='Delta_Logistics', Department='IT',
              Order_Date='2024-02-01', Delivery_Date='2024-02-12', Order_Status='Pending',
              Quantity=1000, Unit_Price=100.0, Negotiated_Price=95.0)
second = dict(first, PO_ID='PO-DEMO-11', Order_Date='2024-02-02', Delivery_Date='2024-02-13')

print('first order :', prod.score(first)['rules_triggered'].iloc[0] or '(no rule hit)')
prod.add_history(pd.DataFrame([first]))          # backend records each order once scored
print('second order:', prod.score(second)['rules_triggered'].iloc[0])
""")

code(r"""# ---- a single transaction, passed as a dict ----
prod.score(demo.iloc[1].to_dict()).T
""")

md(r"""## Summary

**What you have**

* **Model** (`audit_model.py` + `rule_engine.py` → `models/anomaly_pipeline.joblib`): audit rules from `audit_rules.yaml` + a calibrated 4-detector ensemble. Output per transaction: `anomaly_score` (0–1), `flagged`, `risk_level` (High / Medium / Low), `rules_triggered`, `reasons`.
* **Audit worklist**: `audit_worklist.csv`, ordered by risk, with a plain-language reason for every flag.
* **Validation**: on held-out data with planted irregularities, compared directly with v1 (section 5). Stability checked with 5-fold out-of-fold scoring (section 6).
* **No label leakage**: `Compliance` was removed in section 1 and is not referenced anywhere.

**Honest limitations**

* Planted-anomaly recall measures whether the model catches irregularities **of the kinds we tested**. It cannot prove that every flagged row is a real audit issue. Only auditor review can establish precision.
* The `Compliance` column in this dataset mixes two vocabularies (`Yes`/`No` and `Compliant`/`Non-Compliant`), and in separate checks neither this model nor a supervised model could predict it better than chance. It is therefore not usable as ground truth.
* Moderate deviations (for example, delivery about 2 months late, or 2× quantity) are only partly caught. At a 10% audit appetite there is a direct trade-off between catching subtle cases and the number of false alarms.
* `CONTAMINATION = 0.10` is an assumption. Rule flags come on top of it, so the total review load is higher (see section 7).
* The tender limit (95th percentile of order value) and the 5% defect tolerance are **assumptions**, not policy figures. Replace them in `audit_rules.yaml` with the organisation's actual policy values.
* The status-contradiction rule is switched off: almost every Cancelled and Pending order carries a delivery date, which suggests `Delivery_Date` is an expected date in this dataset.

**Next steps for the audit system**

1. Load the model in the backend; call `model.score(order)` for each new purchase order and route `flagged` rows to a review queue, ordered by `risk_level`.
2. Record each auditor's verdict (true issue / false alarm) and use those labels to tune `CONTAMINATION` and, later, to train a supervised layer.
3. Re-fit periodically on recent data so "normal" keeps up with business changes.
""")

# ---- assemble & write the notebook ----
nb = nbf.v4.new_notebook()
nb.metadata['kernelspec'] = {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'}
nb.metadata['language_info'] = {'name': 'python', 'version': '3'}
for kind, src in CELLS:
    if kind == 'md':
        nb.cells.append(nbf.v4.new_markdown_cell(src))
    else:
        nb.cells.append(nbf.v4.new_code_cell(src))

out_path = 'anomaly_detection_unsupervised.ipynb'
with open(out_path, 'w', encoding='utf-8') as f:
    nbf.write(nb, f)
print('Notebook written:', out_path, '| cells:', len(nb.cells))
