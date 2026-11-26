# -*- coding: utf-8 -*-
"""Apply the corrected Chapter One mapping to the already-detailed report,
without re-running the full content passes (which are already in place)."""
import sys
sys.path.insert(0, '.')
import importlib
import _update_v1_report as base
importlib.reload(base)

CH1 = base.CH1
replace = base.replace_section_after

one_to_one = {
    '1.1 Background of the Study': CH1[0:5] + CH1[29:30],
    '1.2 Problem Statement': CH1[5:8],
    '1.3 Specific Objectives': CH1[8:16],
    '1.4 Research Questions': CH1[16:21],
    '1.5 Research Gap': CH1[21:23],
    '1.6 Scope of the Project': CH1[23:25],
    '1.7 Significance': CH1[25:29],
}
for head, texts in one_to_one.items():
    try:
        replace(head, texts, dedupe=True)
        print('ok', head)
    except RuntimeError as e:
        print('SKIP', head, e)

base.doc.save(base.OUT)
print('saved', base.OUT)
