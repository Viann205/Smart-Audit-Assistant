# -*- coding: utf-8 -*-
"""Evaluates the audit rules defined in audit_rules.yaml.

    engine = RuleEngine.from_yaml('audit_rules.yaml')
    hits = engine.evaluate(batch, history=past_orders, known_values=...)

`hits` has one boolean column per enabled rule (named '<id>_<name>'), True = violated.
Group rules (split purchase, duplicates) look at the batch together with `history`.
"""
from datetime import date

import numpy as np
import pandas as pd
import yaml

SEVERITY_RANK = {'Low': 0, 'Medium': 1, 'High': 2}
HISTORY_COLUMNS = ['PO_ID', 'Department', 'Supplier', 'Item_Category', 'Order_Date',
                   'Quantity', 'Unit_Price', 'Negotiated_Price']


# --------------------------------------------------------------------------- helpers
def _num(s):
    return pd.to_numeric(s, errors='coerce').astype(float)


def _date(s):
    return pd.to_datetime(s, errors='coerce')


def _expr(df, expr):
    # A column name or a product of column names, e.g. 'Quantity * Negotiated_Price'.
    out = None
    for part in str(expr).split('*'):
        col = _num(df[part.strip()])
        out = col if out is None else out * col
    return out


_OPS = {'>': np.greater, '>=': np.greater_equal, '<': np.less, '<=': np.less_equal,
        '==': np.equal, '!=': np.not_equal}


def _compare(left, op, right):
    return pd.Series(_OPS[op](left, right), index=left.index).fillna(False).astype(bool)


# --------------------------------------------------------------------------- checks
# Each check: (frame, params, ctx) -> boolean Series aligned to frame.
# Row checks see the batch only; group checks see batch + history.

def check_compare(df, p, ctx):
    return _compare(_num(df[p['left']]), p['op'], _num(df[p['right']]))


def check_date_compare(df, p, ctx):
    left, right = _date(df[p['left']]), _date(df[p['right']])
    return _compare(left, p['op'], right) & left.notna() & right.notna()


def check_missing_when_status(df, p, ctx):
    return df['Order_Status'].astype(str).isin(p['statuses']) & df[p['field']].isna()


def check_present_when_status(df, p, ctx):
    present = df[p['fields']].notna().any(axis=1)
    return df['Order_Status'].astype(str).isin(p['statuses']) & present


def check_invalid_date(df, p, ctx):
    return _date(df[p['field']]).isna()


def check_ratio_above(df, p, ctx):
    ratio = _num(df[p['numerator']]) / _num(df[p['denominator']]).replace(0, np.nan)
    hit = (ratio > p['threshold']).fillna(False)
    if 'statuses' in p:
        hit &= df['Order_Status'].astype(str).isin(p['statuses'])
    return hit


def check_value_above_when(df, p, ctx):
    hit = (_expr(df, p['value']) > p['threshold']).fillna(False)
    return hit & (df[p['field']].astype(str) == str(p['equals']))


def check_not_in_known_values(df, p, ctx):
    known = ctx['known_values']
    hit = pd.Series(False, index=df.index)
    for f in p['fields']:
        hit |= ~df[f].astype(str).isin(known[f])
    return hit


def check_split_purchase(df, p, ctx):
    value = _expr(df, p['value'])
    when = _date(df[p['date_field']])
    eligible = (value >= p['min_share_of_limit'] * p['limit']) & (value < p['limit']) & when.notna()
    hit = pd.Series(False, index=df.index)
    window = np.timedelta64(int(p['window_days']), 'D')
    for _, idx in df[eligible].groupby(p['group_by']).groups.items():
        order = when[idx].sort_values().index
        t, v = when[order].values, value[order].values
        for i in range(len(t)):
            j = np.searchsorted(t, t[i] + window, side='right')
            if j - i >= p['min_orders'] and v[i:j].sum() >= p['limit']:
                hit[order[i:j]] = True
    return hit


def check_duplicate(df, p, ctx):
    when = _date(df[p['date_field']])
    hit = pd.Series(False, index=df.index)
    window = np.timedelta64(int(p['window_days']), 'D')
    for _, idx in df[when.notna()].groupby(p['fields']).groups.items():
        if len(idx) < 2:
            continue
        order = when[idx].sort_values().index
        close = np.diff(when[order].values) <= window
        hit[order[1:][close]] = True
        hit[order[:-1][close]] = True
    return hit


CHECKS = {
    'compare': (check_compare, 'row'),
    'date_compare': (check_date_compare, 'row'),
    'missing_when_status': (check_missing_when_status, 'row'),
    'present_when_status': (check_present_when_status, 'row'),
    'invalid_date': (check_invalid_date, 'row'),
    'ratio_above': (check_ratio_above, 'row'),
    'value_above_when': (check_value_above_when, 'row'),
    'not_in_known_values': (check_not_in_known_values, 'row'),
    'split_purchase': (check_split_purchase, 'group'),
    'duplicate': (check_duplicate, 'group'),
}


# --------------------------------------------------------------------------- engine
class RuleEngine:

    def __init__(self, config, source=None):
        self.config = config
        self.source = source
        self.thresholds = {k: v['value'] for k, v in config.get('thresholds', {}).items()}
        self.risk_levels = config.get('risk_levels', {'critical': 'High', 'high': 'High', 'medium': 'Medium'})
        self.rules = [r for r in config['rules'] if r.get('enabled', True)]
        self.exceptions = config.get('exceptions') or []
        self._validate()

    @classmethod
    def from_yaml(cls, path):
        with open(path, encoding='utf-8') as f:
            return cls(yaml.safe_load(f), source=str(path))

    def _validate(self):
        ids = [r['id'] for r in self.config['rules']]
        if len(ids) != len(set(ids)):
            raise ValueError('duplicate rule ids in rules file')
        for r in self.rules:
            if r['check']['type'] not in CHECKS:
                raise ValueError(f"rule {r['id']}: unknown check type '{r['check']['type']}'")
            if r['severity'] not in self.risk_levels:
                raise ValueError(f"rule {r['id']}: unknown severity '{r['severity']}'")
        rule_by_id = {r['id']: r for r in self.config['rules']}
        for x in self.exceptions:
            if x['rule'] not in rule_by_id:
                raise ValueError(f"exception {x['id']}: unknown rule {x['rule']}")
            if not rule_by_id[x['rule']].get('suppressible', False):
                raise ValueError(f"exception {x['id']}: rule {x['rule']} is not suppressible")

    def _params(self, rule):
        # Replace references to thresholds / top-level lists (e.g. 'delivered_statuses').
        out = {}
        for k, v in rule['check'].items():
            if isinstance(v, str) and v in self.thresholds:
                v = self.thresholds[v]
            elif isinstance(v, str) and isinstance(self.config.get(v), list):
                v = self.config[v]
            out[k] = v
        return out

    # ---- public API ------------------------------------------------------------------
    @property
    def columns(self):
        return [f"{r['id']}_{r['name']}" for r in self.rules]

    @property
    def labels(self):
        return {f"{r['id']}_{r['name']}": r.get('label', r['description']) for r in self.rules}

    @property
    def severities(self):
        return {f"{r['id']}_{r['name']}": r['severity'] for r in self.rules}

    def evaluate(self, batch, history=None, known_values=None):
        # Boolean hit per (row, enabled rule), indexed like `batch`.
        ctx = {'known_values': known_values or {}}
        full = batch
        if history is not None and len(history):
            hist = history
            if 'PO_ID' in batch.columns:      # don't let a row duplicate its own history copy
                hist = hist[~hist['PO_ID'].isin(batch['PO_ID'])]
            if len(hist):
                hist = hist.set_axis([f'__hist_{i}' for i in range(len(hist))])
                shared = [c for c in HISTORY_COLUMNS if c in batch.columns and c in hist.columns]
                full = pd.concat([batch[shared], hist[shared]], axis=0)

        hits = pd.DataFrame(index=batch.index)
        for rule, col in zip(self.rules, self.columns):
            fn, scope = CHECKS[rule['check']['type']]
            frame = full if scope == 'group' else batch
            hits[col] = fn(frame, self._params(rule), ctx).reindex(batch.index).fillna(False).astype(bool)
        return hits

    def applicable_exceptions(self, batch, hits):
        # Per row: list of exception ids that excuse one of its rule hits.
        col_of = dict(zip([r['id'] for r in self.rules], self.columns))
        order_dates = _date(batch['Order_Date'])
        applied = pd.Series([[] for _ in range(len(batch))], index=batch.index, dtype=object)
        excused = pd.DataFrame(False, index=batch.index, columns=hits.columns)
        for x in self.exceptions:
            col = col_of.get(x['rule'])
            if col is None:
                continue
            m = hits[col].copy()
            for field, val in (x.get('match') or {}).items():
                m &= batch[field].astype(str) == str(val)
            if x.get('valid_until'):
                m &= order_dates <= pd.Timestamp(x['valid_until'])
            excused.loc[m, col] = True
            for i in m[m].index:
                applied[i] = applied[i] + [x['id']]
        return excused, applied.apply(', '.join)

    def risk_from_rules(self, hits, excused):
        # Highest risk level implied by the rule hits; an excused hit drops one level.
        risk = pd.Series(0, index=hits.index)
        for col, sev in self.severities.items():
            level = SEVERITY_RANK[self.risk_levels[sev]]
            lvl = pd.Series(np.where(excused[col], level - 1, level), index=hits.index)
            risk = np.maximum(risk, lvl.where(hits[col], 0))
        return pd.Series(risk, index=hits.index)
