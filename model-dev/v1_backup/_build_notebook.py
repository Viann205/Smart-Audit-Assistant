# -*- coding: utf-8 -*-
"""Generator for anomaly_detection_unsupervised.ipynb"""
import nbformat as nbf

CELLS = []

def md(src):
    CELLS.append(('md', src))

def code(src):
    CELLS.append(('code', src))

md(r"""# Procurement Anomaly Detection (Unsupervised)

**Purpose:** flag unusual / high-risk procurement transactions for a **smart audit system**.

**Approach:** strictly **unsupervised** anomaly detection. The `Compliance` field shipped with the dataset is **set aside on load and never used** — not for feature engineering, not for fitting, and not for evaluation. "Normal" purchasing behaviour is learned from the transaction record itself, and transactions that deviate strongly from it are flagged for auditor review.

| Item | Value |
|---|---|
| Data | `transactions_procurement_6000.csv` — 6,000 transactions, 2022–2024 |
| Methods | 5 unsupervised detectors + ensemble score |
| Audit appetite | `CONTAMINATION = 0.10` → the ~10% most unusual transactions are flagged |

Run the cells top-to-bottom — the notebook is self-contained.
""")

code(r"""%matplotlib inline
import os
import warnings
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns

from sklearn.preprocessing import StandardScaler
from sklearn.model_selection import KFold
from sklearn.base import clone
from sklearn.ensemble import IsolationForest, RandomForestRegressor
from sklearn.neighbors import LocalOutlierFactor, NearestNeighbors
from sklearn.covariance import EllipticEnvelope
from sklearn.svm import OneClassSVM
from sklearn.cluster import DBSCAN
from sklearn.inspection import permutation_importance
from sklearn.metrics import silhouette_score
from scipy.stats import spearmanr
import joblib

warnings.filterwarnings('ignore')
sns.set_theme(style='whitegrid', palette='Set2')
pd.set_option('display.max_columns', None)
pd.set_option('display.width', 160)

DATA_PATH    = 'transactions_procurement_6000.csv'
RANDOM_STATE = 42
CONTAMINATION = 0.10   # share of transactions we expect to be anomalous (audit appetite)
np.random.seed(RANDOM_STATE)
""")

md(r"""## 1. Load the data and set `Compliance` aside

`Compliance` is popped out of the frame immediately and is **never referenced again** in this notebook. Unique transaction IDs (`PO_ID`, `PR_ID`) are kept aside purely so we can display a human-readable audit worklist later.
""")

code(r"""df = pd.read_csv(DATA_PATH)

# ---- strictly unsupervised: remove the human-provided label immediately ----
compliance_set_aside = df.pop('Compliance')

# ---- unique IDs kept only for lookup in the final report ----
ids = df[['PO_ID', 'PR_ID']].copy()
df  = df.drop(columns=['PO_ID', 'PR_ID'])

print(f'Transactions: {len(df):,}   Features: {df.shape[1]}')
print(f'Label column "{compliance_set_aside.name}" set aside (not used anywhere below).')
df.head()
""")

md(r"""## 2. Exploratory analysis (label-free)

We only inspect the **transaction data itself**; anything unusual here is raw audit-relevant material that later feeds the feature set.
""")

code(r"""print('=== Data types ===')
print(df.dtypes.to_string())

print('\n=== Missing values ===')
print(df.isna().sum().to_string())

for c in df.select_dtypes('object').columns:
    print(f'\n=== {c} ===')
    print(df[c].value_counts(dropna=False).to_string())

print('\n=== Numeric summary ===')
print(df[['Quantity', 'Unit_Price', 'Negotiated_Price', 'Defective_Units']].describe().round(2).to_string())

print('\n=== Raw audit red-flags (informational) ===')
print(f'  Negotiated_Price > Unit_Price : {(df["Negotiated_Price"] > df["Unit_Price"]).sum():,}  (irregular negotiation)')
print(f'  Delivery date missing          : {df["Delivery_Date"].isna().sum():,}')
print(f'  Defective-units missing        : {df["Defective_Units"].isna().sum():,}')
""")

md(r"""## 3. Feature engineering

Raw fields are turned into features that describe the **behaviour** of each transaction. Every feature below is derived **only** from the transaction data:

* **Timing** — `lead_time_days` (delivery − order), `order_month`
* **Money** — `unit_price`, `negotiated_price`, `discount_pct` (1 − negotiated/unit), `total_value` (qty × price)
* **Quality** — `defective_rate` (defective ÷ quantity)
* **Integrity flags** — negotiation above list price, missing delivery date, missing defect count
* **Context** — one-hot encoding of the categorical columns
""")

code(r"""def engineer_features(raw):
    # Raw transaction rows -> engineered feature frame (label-free).
    fe = raw.copy()
    fe['Order_Date']    = pd.to_datetime(fe['Order_Date'], errors='coerce')
    fe['Delivery_Date'] = pd.to_datetime(fe['Delivery_Date'], errors='coerce')

    fe['lead_time_days'] = (fe['Delivery_Date'] - fe['Order_Date']).dt.days
    fe['order_month']    = fe['Order_Date'].dt.month

    fe['unit_price']       = fe['Unit_Price'].astype(float)
    fe['negotiated_price'] = fe['Negotiated_Price'].astype(float)
    fe['discount_pct']     = 1.0 - fe['Negotiated_Price'] / fe['Unit_Price']
    fe['total_value']      = fe['Quantity'] * fe['Unit_Price']
    fe['defective_rate']   = fe['Defective_Units'] / fe['Quantity']

    fe['flag_neg_over_unit']     = (fe['Negotiated_Price'] > fe['Unit_Price']).astype(int)
    fe['flag_missing_delivery']  = fe['Delivery_Date'].isna().astype(int)
    fe['flag_missing_defective'] = fe['Defective_Units'].isna().astype(int)

    # median-impute the two derived numerics that can be missing / undefined
    fe['lead_time_days'] = fe['lead_time_days'].fillna(fe['lead_time_days'].median())
    fe['defective_rate'] = fe['defective_rate'].fillna(fe['defective_rate'].median())

    drop_cols = ['Order_Date', 'Delivery_Date', 'Unit_Price', 'Negotiated_Price', 'Defective_Units']
    return fe.drop(columns=drop_cols)


fe = engineer_features(df)
print('Engineered shape:', fe.shape)
fe.head()
""")

code(r"""# ---- one-hot encode categorical context ----
cat_cols = ['Department', 'Supplier', 'Item_Category', 'Order_Status', 'Procurement_Method']
fe = pd.get_dummies(fe, columns=cat_cols, dtype='float64')

feature_names = list(fe.columns)
scaler = StandardScaler()
X = scaler.fit_transform(fe.values)
X = pd.DataFrame(X, columns=feature_names)

print(f'Feature matrix for detection: {X.shape[0]:,} rows x {X.shape[1]} features (standardised)')
X.head(3)
""")

md(r"""## 4. Five unsupervised detectors

Each detector defines "normal" differently, so combining them is more robust than any single one:

| Detector | What "normal" means |
|---|---|
| **IsolationForest** | normal points are harder to isolate with a few random cuts |
| **LocalOutlierFactor** | normal points live in dense neighbourhoods |
| **EllipticEnvelope** | normal data ≈ one multivariate Gaussian (Mahalanobis distance) |
| **OneClassSVM** | normal data sits inside a learned boundary in kernel space |
| **DBSCAN** | normal data forms dense clusters; isolated points are "noise" |

Every detector gets `contamination = 0.10`. DBSCAN's `eps` is picked so its noise share is close to that same level.
""")

code(r"""fitted = {}

iso = IsolationForest(contamination=CONTAMINATION, random_state=RANDOM_STATE, n_jobs=-1)
fitted['IsolationForest'] = iso.fit(X)

lof = LocalOutlierFactor(contamination=CONTAMINATION, novelty=True, n_neighbors=40, n_jobs=-1)
fitted['LocalOutlierFactor'] = lof.fit(X)

ee = EllipticEnvelope(contamination=CONTAMINATION, random_state=RANDOM_STATE, support_fraction=0.9)
fitted['EllipticEnvelope'] = ee.fit(X)

ocsvm = OneClassSVM(nu=CONTAMINATION, kernel='rbf', gamma='scale')
fitted['OneClassSVM'] = ocsvm.fit(X)

# ---- DBSCAN: pick eps so the noise share is near the audit-appetite level ----
k = 40
knn = NearestNeighbors(n_neighbors=k + 1, n_jobs=-1).fit(X.values)
kdist, _ = knn.kneighbors(X.values)
kdist_max = kdist[:, 1:].max(axis=1)          # distance to the k-th nearest neighbour

eps, share = 3.0, 0.0
for q in np.linspace(0.01, 0.99, 200):
    cand = float(np.quantile(kdist_max, q))
    sh = float((kdist_max > cand).mean())
    eps, share = cand, sh
    if sh <= CONTAMINATION:
        break

db = DBSCAN(eps=eps, min_samples=k).fit(X.values)
actual_share = float((db.labels_ == -1).mean())
fitted['DBSCAN'] = db
print(f'DBSCAN: eps = {eps:.3f}  ->  noise share {actual_share:.1%} (target ≈ {CONTAMINATION:.0%})')

plt.figure(figsize=(9, 4))
plt.hist(kdist_max, bins=60)
plt.axvline(eps, color='crimson', ls='--', linewidth=1.5, label=f'eps = {eps:.2f}')
plt.xlabel('distance to k-th nearest neighbour (standardised space)')
plt.ylabel('count')
plt.title('k-distance distribution - DBSCAN bandwidth')
plt.legend()
plt.show()
""")

md(r"""## 5. Ensemble score

Raw anomaly scores live on different scales per detector, so each is min–max scaled to **[0, 1]** and combined:

* **`anomaly_score`** — mean of the four *novelty-capable* detectors (IsolationForest, LocalOutlierFactor, EllipticEnvelope, OneClassSVM). This is the production score and can be computed for **new transactions**.
* **`vote`** — how many of the **five** detectors (incl. DBSCAN) flag the transaction at the contamination level; agreement across methods is a likelihood signal.
""")

code(r"""scores = {}
det_novel = ['IsolationForest', 'LocalOutlierFactor', 'EllipticEnvelope', 'OneClassSVM']
det_all   = det_novel + ['DBSCAN']

for m in det_novel:
    scores[m] = -fitted[m].decision_function(X.values)
scores['DBSCAN'] = (db.labels_ == -1).astype(float)

def minmax(s):
    s = np.asarray(s, dtype=float)
    return (s - s.min()) / (s.max() - s.min())

norm_params = {m: (float(scores[m].min()), float(scores[m].max())) for m in scores}

scaled = pd.DataFrame({m: minmax(scores[m]) for m in scores})
scaled['anomaly_score'] = scaled[det_novel].mean(axis=1)

# per-detector flag thresholds at the audit-appetite level
thr = {m: float(np.quantile(scaled[m], 1 - CONTAMINATION)) for m in det_novel}
thr['DBSCAN'] = 0.999                     # binary detector: noise members -> score 1.0
scaled['vote'] = (scaled[det_all] >= pd.Series(thr)).sum(axis=1)

anom_thr = float(np.quantile(scaled['anomaly_score'], 1 - CONTAMINATION))
print(f'Flag threshold on anomaly_score: {anom_thr:.4f}')
print(f'-> the {100 * CONTAMINATION:.0f}% most extreme transactions are flagged')
scaled.head()
""")

md(r"""## 6. Unsupervised evaluation

Without human labels there is no ROC-AUC or precision. Instead we judge the detectors on three **label-free** criteria:

1. **Distribution & agreement** — how the score is spread and how often detectors agree
2. **Separation** — do flagged and normal transactions form distinct groups in feature space? (silhouette score)
3. **Stability** — does a detector reach the same conclusion on out-of-fold data as on the full data?
""")

code(r"""fig, axes = plt.subplots(1, 2, figsize=(14, 4.5))

sns.kdeplot(scaled['anomaly_score'], ax=axes[0], fill=True)
axes[0].axvline(anom_thr, color='crimson', ls='--', label=f'flag threshold = {anom_thr:.3f}')
axes[0].set_title('Ensemble anomaly-score distribution')
axes[0].legend()

vote_counts = scaled['vote'].value_counts().sort_index()
axes[1].bar(vote_counts.index.astype(str), vote_counts.values, color='steelblue')
axes[1].axhline(0, color='grey', lw=0.5)
axes[1].set_title('Detector agreement (vote across the 5 detectors)')
axes[1].set_xlabel('# detectors that flag the transaction')
plt.tight_layout()
plt.show()

# ---- separation between the flagged and the normal group ----
flagged = scaled['anomaly_score'] >= anom_thr
sil = silhouette_score(X.values, flagged.astype(int).values, random_state=RANDOM_STATE)
print(f'Silhouette score (normal vs flagged): {sil:.3f}')
print('  > 0  -> the two groups are separable in feature space (detector is doing something real)')

print(f'\nFlagged for review: {flagged.sum():,} of {len(flagged):,}  '
      f'(expected @ {CONTAMINATION:.0%}: {int(CONTAMINATION * len(flagged)):,})')

fr = pd.DataFrame({
    'flag_rate': (scaled['anomaly_score'] >= anom_thr).groupby(df['Order_Status']).mean()
})
fr.index.name = 'Order_Status'
print('\nFlag rate by order status:')
print((fr * 100).round(1).to_string())
""")

code(r"""# ---- 5-fold stability: score each row from a model that never saw it ----
kf = KFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
oof = {m: np.full(len(X), np.nan) for m in det_novel}

for tr, te in kf.split(X):
    for m in det_novel:
        mdl = clone(fitted[m])
        mdl.fit(X.values[tr])
        oof[m][te] = -mdl.decision_function(X.values[te])

print('Stability: Spearman correlation between out-of-fold score and full-data score')
print('(1.0 means the detector gives the same ranking on data it has never seen)')
for m in det_novel:
    rho = spearmanr(oof[m], scores[m])[0]
    print(f'  {m:<18} rho = {rho:.3f}')

top_full = set(np.argsort(scaled['anomaly_score'])[-int(CONTAMINATION * len(X)):].tolist())
oof_ens  = np.nanmean(np.column_stack([oof[m] for m in det_novel]), axis=1)
top_oof  = set(np.argsort(oof_ens)[-int(CONTAMINATION * len(X)):].tolist())
print(f'\nTop-{CONTAMINATION:.0%} flagged list, full-fit vs out-of-fold overlap: '
      f'{len(top_full & top_oof) / len(top_full):.1%}')
""")

md(r"""## 7. Audit worklist — what an auditor actually reviews

Scores are joined back to the original transactions. The **20 most anomalous** rows are shown with the raw business fields an auditor needs. A real smart-audit system always keeps a human in the loop on the top anomalies.
""")

code(r"""report = ids.copy()
for m in det_all:
    report[m] = scaled[m].values
report['anomaly_score'] = scaled['anomaly_score'].values
report['vote']          = scaled['vote'].values
report['flagged']       = scaled['anomaly_score'] >= anom_thr

print(f'Flagged for review: {report["flagged"].sum():,} of {len(report):,} transactions')
print('\nVote distribution among flagged transactions:')
print(report.loc[report['flagged'], 'vote'].value_counts().sort_index().to_string())

worklist = (report.sort_values('anomaly_score', ascending=False)
                  .head(20)
                  .join(df, how='left'))
worklist.round(4)
""")

md(r"""## 8. What drives the detection? (feature influence)

We train a surrogate random forest to *predict* the ensemble anomaly score from the features, then use permutation importance: shuffling an important feature changes the score a lot; shuffling a noise feature does not.
""")

code(r"""surrogate = RandomForestRegressor(n_estimators=300, random_state=RANDOM_STATE, n_jobs=-1)
surrogate.fit(X.values, scaled['anomaly_score'].values)

rng = np.random.RandomState(RANDOM_STATE)
imp = permutation_importance(surrogate, X.values, scaled['anomaly_score'].values,
                             n_repeats=5, random_state=rng, n_jobs=-1)
imp_df = pd.Series(imp.importances_mean, index=feature_names).sort_values(ascending=False)

imp_df.head(15).iloc[::-1].plot.barh(color='steelblue')
plt.title('Feature influence on the anomaly score')
plt.xlabel('mean increase in |score error| when feature is shuffled')
plt.tight_layout()
plt.show()
""")

md(r"""## 9. Production ready — scoring new transactions

The whole trained pipeline (scaler + feature list + detectors + thresholds) is saved to **`models/anomaly_pipeline.joblib`**. New transactions can then be scored or flagged **without re-fitting** using the two helpers defined in the cell below (`score_transaction`, `is_anomaly`).
""")

code(r"""os.makedirs('models', exist_ok=True)
artifact = {
    'feature_names': feature_names,
    'scaler': scaler,
    'detectors': {m: fitted[m] for m in det_all},
    'norm_params': {m: norm_params[m] for m in det_novel},
    'detector_thresholds': thr,
    'anomaly_threshold': anom_thr,
    'contamination': CONTAMINATION,
}
joblib.dump(artifact, os.path.join('models', 'anomaly_pipeline.joblib'))
print('Saved -> models/anomaly_pipeline.joblib')
""")

code(r"""def score_transaction(df_new):
    # Ensembled anomaly score (0-1, higher = more anomalous) for raw rows.
    Xs = engineer_features(df_new)
    Xs = pd.get_dummies(Xs, columns=['Department', 'Supplier', 'Item_Category',
                                     'Order_Status', 'Procurement_Method'], dtype='float64')
    Xs = Xs.reindex(columns=artifact['feature_names'], fill_value=0.0)
    Xs = artifact['scaler'].transform(Xs.values)
    cols = []
    for m in ['IsolationForest', 'LocalOutlierFactor', 'EllipticEnvelope', 'OneClassSVM']:
        s = -artifact['detectors'][m].decision_function(Xs)
        mn, mx = artifact['norm_params'][m]
        cols.append((s - mn) / (mx - mn))
    return pd.Series(np.mean(cols, axis=0), index=df_new.index)


def is_anomaly(df_new, threshold=None):
    # Boolean flag per row: True = transaction should be sent for audit review.
    if threshold is None:
        threshold = artifact['anomaly_threshold']
    return score_transaction(df_new) >= threshold


# ---- demo: one ordinary purchase vs two clearly-risky ones ----
demo = pd.DataFrame([
    {   # ordinary-looking supply order
        'PO_ID': 'PO-DEMO-01', 'Department': 'Finance', 'Supplier': 'Beta_Supplies',
        'Order_Date': '2023-08-15', 'Delivery_Date': '2023-09-05', 'Item_Category': 'MRO',
        'Order_Status': 'Completed', 'Quantity': 940, 'Unit_Price': 58.0,
        'Negotiated_Price': 52.2, 'Procurement_Method': 'RFQ', 'Defective_Units': 14.0,
    },
    {   # big value + high defects + missing delivery date
        'PO_ID': 'PO-DEMO-02', 'Department': 'Operations', 'Supplier': 'Gamma_Co',
        'Order_Date': '2024-01-15', 'Delivery_Date': None, 'Item_Category': 'Electronics',
        'Order_Status': 'Delivered', 'Quantity': 7800, 'Unit_Price': 210.0,
        'Negotiated_Price': 180.0, 'Procurement_Method': 'Direct Procurement',
        'Defective_Units': None,
    },
    {   # negotiated ABOVE list price — textbook audit red flag
        'PO_ID': 'PO-DEMO-03', 'Department': 'Administration', 'Supplier': 'Alpha_Inc',
        'Order_Date': '2022-11-30', 'Delivery_Date': '2023-02-10', 'Item_Category': 'Packaging',
        'Order_Status': 'Partially Delivered', 'Quantity': 4300, 'Unit_Price': 40.0,
        'Negotiated_Price': 55.0, 'Procurement_Method': 'Direct Procurement',
        'Defective_Units': 700.0,
    },
])

demo['anomaly_score'] = score_transaction(demo).round(4)
demo['flagged'] = demo['anomaly_score'] >= artifact['anomaly_threshold']
print(f'Flag threshold: {artifact["anomaly_threshold"]:.4f}   '
      f'(scores above this = flagged for audit review)')
demo[['PO_ID', 'Quantity', 'Unit_Price', 'Negotiated_Price', 'Defective_Units',
      'anomaly_score', 'flagged']]
""")

md(r"""## Summary

**What you have:**

* **Model**: five unsupervised detectors (`IsolationForest`, `LocalOutlierFactor`, `EllipticEnvelope`, `OneClassSVM`, `DBSCAN`) combined into an **ensemble anomaly score** (0–1). `anomaly_score >= threshold` ⇒ flag for audit review (top ~10% at the current `CONTAMINATION`).
* **Audit worklist**: human-readable table of the most anomalous transactions, with raw business fields and detector agreement (`vote`).
* **Artifact**: `models/anomaly_pipeline.joblib` + two helper functions (`score_transaction`, `is_anomaly`) to plug into the smart-audit system backend.
* **No label leakage**: the `Compliance` column was removed in section 1 and is not referenced anywhere.

**Honest limitations**

* Without ground-truth labels there is **no ROC-AUC / precision** to report. The detectors are validated instead by score separation (silhouette), cross-fold stability (out-of-fold scores), detector agreement, and interpretability of the top flags.
* `CONTAMINATION = 0.10` is an *assumption* about the share of genuinely anomalous transactions. For production, have a senior auditor review a random sample of flagged **and** non-flagged rows and re-tune `CONTAMINATION` to the observed true anomaly rate.

**Next steps for the audit system**

1. Load `models/anomaly_pipeline.joblib` in the audit backend.
2. For every new procurement order, call `is_anomaly(order_row)`; route `True` rows into a review queue.
3. Calibrate the threshold with real auditor feedback over time.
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