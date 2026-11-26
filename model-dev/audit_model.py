# -*- coding: utf-8 -*-
"""Procurement anomaly model (v2.1) for the smart audit assistant.

Two layers:
  1. audit rules (audit_rules.yaml) - definite findings, evaluated by rule_engine.py
  2. unsupervised ensemble          - IsolationForest, LOF, OneClassSVM, robust z-score,
                                      each calibrated to a training percentile; the
                                      ensemble score is the max percentile (0-1)

Usage:
    model = AuditAnomalyModel(rules_path='audit_rules.yaml').fit(train_df)
    model.save('models/anomaly_pipeline.joblib')
    model = AuditAnomalyModel.load('models/anomaly_pipeline.joblib')
    result = model.score(new_df)          # one row or many
    model.reload_rules('audit_rules.yaml')  # after editing rules - no re-fit needed
"""
import os

import numpy as np
import pandas as pd
import joblib
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import IsolationForest
from sklearn.neighbors import LocalOutlierFactor
from sklearn.svm import OneClassSVM

from rule_engine import RuleEngine, HISTORY_COLUMNS

VERSION = '2.1'
DEFAULT_RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'audit_rules.yaml')

REQUIRED_COLUMNS = ['Department', 'Supplier', 'Order_Date', 'Delivery_Date', 'Item_Category',
                    'Order_Status', 'Quantity', 'Unit_Price', 'Negotiated_Price',
                    'Procurement_Method', 'Defective_Units']
CAT_COLS = ['Department', 'Supplier', 'Item_Category', 'Order_Status', 'Procurement_Method']
RISK_NAMES = np.array(['Low', 'Medium', 'High'])

FEATURE_LABELS = {
    'lead_time_days': 'delivery lead time',
    'quantity':       'order quantity',
    'unit_price':     'unit (list) price',
    'discount_pct':   'negotiated discount',
    'total_value':    'total order value',
    'defective_rate': 'defective-unit rate',
    'price_vs_peer':  'price vs. same supplier/category',
}
FEATURES = list(FEATURE_LABELS)


# --------------------------------------------------------------------------- features
def _check_columns(raw):
    missing = [c for c in REQUIRED_COLUMNS if c not in raw.columns]
    if missing:
        raise ValueError(f'missing required columns: {missing}')


def _base_features(raw):
    od = pd.to_datetime(raw['Order_Date'], errors='coerce')
    dd = pd.to_datetime(raw['Delivery_Date'], errors='coerce')
    qty = pd.to_numeric(raw['Quantity'], errors='coerce').astype(float)
    unit = pd.to_numeric(raw['Unit_Price'], errors='coerce').astype(float).replace(0, np.nan)
    neg = pd.to_numeric(raw['Negotiated_Price'], errors='coerce').astype(float)
    dfct = pd.to_numeric(raw['Defective_Units'], errors='coerce').astype(float)

    fe = pd.DataFrame(index=raw.index)
    fe['lead_time_days'] = (dd - od).dt.days.astype(float)
    fe['quantity'] = qty
    fe['unit_price'] = unit
    fe['discount_pct'] = 1.0 - neg / unit
    fe['total_value'] = qty * neg
    fe['defective_rate'] = dfct / qty.replace(0, np.nan)
    return fe


def _peer_key(raw):
    return raw['Supplier'].astype(str) + '|' + raw['Item_Category'].astype(str)


def fit_feature_stats(train):
    # Everything the feature code needs from training data, so scoring never
    # depends on the batch being scored (works for a single row).
    _check_columns(train)
    fe = _base_features(train)
    stats = {
        'peer_price': train.groupby(_peer_key(train))['Unit_Price'].median().to_dict(),
        'global_price': float(train['Unit_Price'].median()),
        'known_values': {c: set(train[c].dropna().astype(str)) for c in CAT_COLS},
    }
    fe['price_vs_peer'] = fe['unit_price'] / _peer_key(train).map(stats['peer_price'])
    stats['feature_medians'] = fe[FEATURES].median().to_dict()
    return stats


def build_features(raw, stats):
    # Raw transactions -> numeric feature frame (no NaNs), using training statistics only.
    _check_columns(raw)
    fe = _base_features(raw)
    peer = _peer_key(raw).map(stats['peer_price']).astype(float).fillna(stats['global_price'])
    fe['price_vs_peer'] = fe['unit_price'] / peer
    return fe[FEATURES].fillna(pd.Series(stats['feature_medians']))


# --------------------------------------------------------------------------- detectors
class RobustZ:
    """Univariate detector: largest |robust z-score| (median / MAD) over all features."""

    def fit(self, X):
        X = np.asarray(X, dtype=float)
        self.median_ = np.median(X, axis=0)
        self.scale_ = np.median(np.abs(X - self.median_), axis=0) * 1.4826
        self.scale_[self.scale_ == 0] = X.std(axis=0)[self.scale_ == 0] + 1e-9
        return self

    def zscores(self, X):
        return (np.asarray(X, dtype=float) - self.median_) / self.scale_

    def decision_function(self, X):
        # sklearn convention: lower = more anomalous
        return -np.abs(self.zscores(X)).max(axis=1)


def _make_detectors(contamination, random_state):
    return {
        'IsolationForest':    IsolationForest(n_estimators=300, contamination=contamination,
                                              random_state=random_state, n_jobs=-1),
        'LocalOutlierFactor': LocalOutlierFactor(n_neighbors=40, novelty=True,
                                                 contamination=contamination),
        'OneClassSVM':        OneClassSVM(nu=contamination, kernel='rbf', gamma='scale'),
        'RobustZ':            RobustZ(),
    }


# --------------------------------------------------------------------------- model
class AuditAnomalyModel:

    def __init__(self, contamination=0.10, high_risk_quantile=0.98, random_state=42,
                 rules_path=DEFAULT_RULES_PATH):
        self.contamination = contamination
        self.high_risk_quantile = high_risk_quantile
        self.random_state = random_state
        self.rules_path = rules_path

    # ---- fitting -------------------------------------------------------------------
    def fit(self, train):
        self.stats_ = fit_feature_stats(train)
        self.rules_ = RuleEngine.from_yaml(self.rules_path)
        self.history_ = train.reindex(columns=HISTORY_COLUMNS).reset_index(drop=True)

        F = build_features(train, self.stats_)
        self.feature_ref_ = {f: np.sort(F[f].values) for f in FEATURES}
        self.scaler_ = StandardScaler().fit(F.values)
        X = self.scaler_.transform(F.values)

        self.detectors_ = _make_detectors(self.contamination, self.random_state)
        self.reference_ = {}
        for name, det in self.detectors_.items():
            det.fit(X)
            self.reference_[name] = np.sort(-det.decision_function(X))

        ens = self.detector_percentiles(train).max(axis=1)
        self.threshold_ = float(np.quantile(ens, 1 - self.contamination))
        self.high_threshold_ = float(np.quantile(ens, self.high_risk_quantile))
        self.version = VERSION
        return self

    def reload_rules(self, path=None):
        # Pick up edits to the rules file without re-fitting the detectors.
        self.rules_path = path or self.rules_path
        self.rules_ = RuleEngine.from_yaml(self.rules_path)
        return self

    def add_history(self, orders):
        # Append scored orders so later split-purchase / duplicate checks can see them.
        new = orders.reindex(columns=HISTORY_COLUMNS)
        if 'PO_ID' in orders.columns:
            self.history_ = self.history_[~self.history_['PO_ID'].isin(orders['PO_ID'])]
        self.history_ = pd.concat([self.history_, new], ignore_index=True)
        return self

    @property
    def rule_columns(self):
        return self.rules_.columns

    @property
    def rule_labels(self):
        return self.rules_.labels

    # ---- scoring -------------------------------------------------------------------
    def _matrix(self, raw):
        return self.scaler_.transform(build_features(raw, self.stats_).values)

    def detector_percentiles(self, raw):
        # Each detector's raw score -> percentile of the training distribution (0-1).
        X = self._matrix(raw)
        out = {}
        for name, det in self.detectors_.items():
            ref = self.reference_[name]
            out[name] = np.searchsorted(ref, -det.decision_function(X), side='right') / (len(ref) + 1)
        return pd.DataFrame(out, index=raw.index)

    def anomaly_score(self, raw):
        return self.detector_percentiles(raw).max(axis=1)

    def explain(self, raw, top=3, tail=0.02):
        # Plain-language reasons: features in the extreme `tail` of the training history.
        F = build_features(raw, self.stats_)
        pct = pd.DataFrame({f: np.searchsorted(self.feature_ref_[f], F[f].values, side='right')
                               / len(self.feature_ref_[f]) for f in FEATURES}, index=raw.index)
        extremity = (pct - 0.5).abs()
        reasons = []
        for i, row in pct.iterrows():
            hits = [f for f in extremity.loc[i].sort_values(ascending=False).index
                    if row[f] >= 1 - tail or row[f] <= tail][:top]
            reasons.append('; '.join(
                f'{FEATURE_LABELS[f]} unusually high (top {max(1 - row[f], 0.001):.1%} of history)'
                if row[f] >= 1 - tail else
                f'{FEATURE_LABELS[f]} unusually low (bottom {max(row[f], 0.001):.1%} of history)'
                for f in hits))
        return pd.Series(reasons, index=raw.index)

    def score(self, raw):
        # Full audit decision for raw transaction rows (DataFrame, one row or many).
        if isinstance(raw, dict):
            raw = pd.DataFrame([raw])
        _check_columns(raw)
        pct = self.detector_percentiles(raw)
        hits = self.rules_.evaluate(raw, history=self.history_,
                                    known_values=self.stats_['known_values'])
        excused, exceptions = self.rules_.applicable_exceptions(raw, hits)

        out = pd.DataFrame(index=raw.index)
        out['anomaly_score'] = pct.max(axis=1)
        out['detectors_agreeing'] = (pct >= 1 - self.contamination).sum(axis=1)
        out['model_flag'] = out['anomaly_score'] >= self.threshold_
        out = out.join(hits)

        labels = self.rules_.labels
        out['rules_triggered'] = [
            '; '.join(labels[c] + (' (excused)' if excused.at[i, c] else '')
                      for c in hits.columns if hits.at[i, c])
            for i in raw.index]
        out['exceptions_applied'] = exceptions

        high = out['anomaly_score'] >= self.high_threshold_
        rule_rank = self.rules_.risk_from_rules(hits, excused)
        rule_rank = rule_rank.where(~((rule_rank == 1) & high), 2)   # medium rule + extreme score
        model_rank = np.where(high, 2, np.where(out['model_flag'], 1, 0))
        rank = np.maximum(rule_rank.values, model_rank)
        out['risk_level'] = RISK_NAMES[rank]
        out['flagged'] = rank > 0

        reasons = self.explain(raw)
        combo = out['model_flag'] & (reasons == '')
        reasons[combo] = 'unusual combination of values (no single field is extreme on its own)'
        out['reasons'] = reasons
        return out

    def is_anomaly(self, raw):
        return self.score(raw)['flagged']

    # ---- persistence ---------------------------------------------------------------
    def save(self, path):
        joblib.dump(self, path)

    @staticmethod
    def load(path):
        return joblib.load(path)
