# -*- coding: utf-8 -*-
"""Post-execution checks for anomaly_detection_unsupervised.ipynb."""
import os
import json
import pandas as pd
import nbformat

lines = []
def log(s):
    lines.append(str(s))
    print(s)

nb = nbformat.read('anomaly_detection_unsupervised.ipynb', as_version=4)
code_cells = [c for c in nb.cells if c.cell_type == 'code']
out_counts = [len(c.get('outputs', [])) for c in code_cells]
errors = []
for i, c in enumerate(code_cells):
    for o in c.get('outputs', []):
        if o.get('output_type') == 'error':
            errors.append((i, o.get('ename'), o.get('evalue')))
log('Code cells: %d | With outputs: %d | Total outputs: %d' %
    (len(code_cells), sum(1 for o in out_counts if o), sum(out_counts)))
log('Errors in notebook: %s' % (errors if errors else 'NONE'))

if not os.path.isdir('models'):
    log('MISSING models/ directory')
else:
    log('models/ contents: %s' % os.listdir('models'))
    import joblib
    art = joblib.load(os.path.join('models', 'anomaly_pipeline.joblib'))
    log('Artifact keys: %s' % sorted(art.keys()))
    log('Anomaly threshold: %.4f' % art['anomaly_threshold'])
    log('Contamination: %.2f' % art['contamination'])
    log('Feature count: %d' % len(art['feature_names']))

    def engineer_features(raw):
        fe = raw.copy()
        fe['Order_Date'] = pd.to_datetime(fe['Order_Date'], errors='coerce')
        fe['Delivery_Date'] = pd.to_datetime(fe['Delivery_Date'], errors='coerce')
        fe['lead_time_days'] = (fe['Delivery_Date'] - fe['Order_Date']).dt.days
        fe['order_month'] = fe['Order_Date'].dt.month
        fe['unit_price'] = fe['Unit_Price'].astype(float)
        fe['negotiated_price'] = fe['Negotiated_Price'].astype(float)
        fe['discount_pct'] = 1.0 - fe['Negotiated_Price'] / fe['Unit_Price']
        fe['total_value'] = fe['Quantity'] * fe['Unit_Price']
        fe['defective_rate'] = fe['Defective_Units'] / fe['Quantity']
        fe['flag_neg_over_unit'] = (fe['Negotiated_Price'] > fe['Unit_Price']).astype(int)
        fe['flag_missing_delivery'] = fe['Delivery_Date'].isna().astype(int)
        fe['flag_missing_defective'] = fe['Defective_Units'].isna().astype(int)
        fe['lead_time_days'] = fe['lead_time_days'].fillna(fe['lead_time_days'].median())
        fe['defective_rate'] = fe['defective_rate'].fillna(fe['defective_rate'].median())
        drop_cols = ['Order_Date', 'Delivery_Date', 'Unit_Price', 'Negotiated_Price', 'Defective_Units']
        return fe.drop(columns=drop_cols)

    def score_transaction(df_new):
        import numpy as np
        Xs = engineer_features(df_new)
        Xs = pd.get_dummies(Xs, columns=['Department', 'Supplier', 'Item_Category',
                                         'Order_Status', 'Procurement_Method'], dtype='float64')
        Xs = Xs.reindex(columns=art['feature_names'], fill_value=0.0)
        Xs = art['scaler'].transform(Xs.values)
        cols = []
        for m in ['IsolationForest', 'LocalOutlierFactor', 'EllipticEnvelope', 'OneClassSVM']:
            s = -art['detectors'][m].decision_function(Xs)
            mn, mx = art['norm_params'][m]
            cols.append((s - mn) / (mx - mn))
        return pd.Series(np.mean(cols, axis=0), index=df_new.index)

    demo = pd.DataFrame([
        {'PO_ID': 'PO-DEMO-01', 'Department': 'Finance', 'Supplier': 'Beta_Supplies',
         'Order_Date': '2023-08-15', 'Delivery_Date': '2023-09-05', 'Item_Category': 'MRO',
         'Order_Status': 'Completed', 'Quantity': 940, 'Unit_Price': 58.0,
         'Negotiated_Price': 52.2, 'Procurement_Method': 'RFQ', 'Defective_Units': 14.0},
        {'PO_ID': 'PO-DEMO-02', 'Department': 'Operations', 'Supplier': 'Gamma_Co',
         'Order_Date': '2024-01-15', 'Delivery_Date': None, 'Item_Category': 'Electronics',
         'Order_Status': 'Delivered', 'Quantity': 7800, 'Unit_Price': 210.0,
         'Negotiated_Price': 180.0, 'Procurement_Method': 'Direct Procurement',
         'Defective_Units': None},
        {'PO_ID': 'PO-DEMO-03', 'Department': 'Administration', 'Supplier': 'Alpha_Inc',
         'Order_Date': '2022-11-30', 'Delivery_Date': '2023-02-10', 'Item_Category': 'Packaging',
         'Order_Status': 'Partially Delivered', 'Quantity': 4300, 'Unit_Price': 40.0,
         'Negotiated_Price': 55.0, 'Procurement_Method': 'Direct Procurement',
         'Defective_Units': 700.0},
    ])
    sco = score_transaction(demo).round(4)
    flag = sco >= art['anomaly_threshold']
    table = demo[['PO_ID']].copy()
    table['anomaly_score'] = sco.values
    table['flagged'] = flag.values
    log('Demo scoring:')
    log(table.to_string(index=False))

with open('verify_log.txt', 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines))
print('VERIFY_DONE')