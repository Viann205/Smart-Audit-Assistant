# -*- coding: utf-8 -*-
"""Post-execution checks for anomaly_detection_unsupervised.ipynb (v2)."""
import os
import numpy as np
import pandas as pd
import nbformat
from audit_model import AuditAnomalyModel

lines = []
def log(s):
    lines.append(str(s))
    print(s)

nb = nbformat.read('anomaly_detection_unsupervised.ipynb', as_version=4)
code_cells = [c for c in nb.cells if c.cell_type == 'code']
errors = [(i, o.get('ename'), o.get('evalue')) for i, c in enumerate(code_cells)
          for o in c.get('outputs', []) if o.get('output_type') == 'error']
log('Code cells: %d | With outputs: %d' % (len(code_cells), sum(1 for c in code_cells if c.get('outputs'))))
log('Errors in notebook: %s' % (errors if errors else 'NONE'))

model = AuditAnomalyModel.load(os.path.join('models', 'anomaly_pipeline.joblib'))
log('Model version: %s | threshold %.4f | contamination %.2f'
    % (model.version, model.threshold_, model.contamination))

df = pd.read_csv('transactions_procurement_6000.csv').drop(columns=['Compliance'])
res = model.score(df)
log('Scores within [0, 1]: %s' % res['anomaly_score'].between(0, 1).all())
log('Flagged: %d of %d' % (res['flagged'].sum(), len(df)))

one = df.iloc[[0]].copy()
one[['Delivery_Date', 'Defective_Units', 'Quantity']] = np.nan
one['Supplier'] = 'Brand_New_Vendor'
r1 = model.score(one)
log('Single row with missing fields: score %.4f, flagged %s' % (r1['anomaly_score'].iloc[0], r1['flagged'].iloc[0]))
log('Single-row score == batch score: %s'
    % np.isclose(model.score(df.iloc[[5]])['anomaly_score'].iloc[0], res['anomaly_score'].iloc[5]))

with open('verify_log.txt', 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines))
print('VERIFY_DONE')
