



3# -*- coding: utf-8 -*-
"""Final pass: restore the three paragraphs that belong to 1.1 Background
(the first-pass script had already replaced them, but a later re-run of the
replacement removed the opening paragraphs). Idempotent: only inserts if
missing."""
import sys
sys.stdout.reconfigure(encoding='utf-8')
import _update_v1_report as base
from docx.text.paragraph import Paragraph

doc = base.doc
paras = doc.paragraphs
head = None
for p in paras:
    if p.text.strip().startswith('1.1 Background'):
        head = p
        break
if head is None:
    raise SystemExit('1.1 heading not found')

next_el = head._p.getnext()
next_text = ''
if next_el is not None:
    next_text = Paragraph(next_el, doc).text.strip()

NEED = base.CH1[0]
if not next_text.startswith('Auditing is a structured process'):
    anchor = head._p
    for text in [base.CH1[0], base.CH1[1], base.CH1[2]]:
        from docx.oxml.ns import qn
        el = doc.element.body.makeelement(qn('w:p'), {})
        anchor.addnext(el)
        par = Paragraph(el, doc)
        par.add_run(text)
        anchor = el
    print('inserted 1.1 opening paragraphs')
else:
    print('1.1 already intact')

doc.save(base.OUT)
print('saved', base.OUT)
