# -*- coding: utf-8 -*-
"""Third pass: remove the stray empty paragraphs after 6.6 Final Statement."""
from docx import Document

SRC = 'Smart_Audit_Assistant_Project_Report_v1.docx'
doc = Document(SRC)
removed = 0
seen = False
for p in list(doc.paragraphs):
    if p.text.strip().startswith('6.6 Final'):
        seen = True
        continue
    if seen:
        if p.style.name.startswith('Heading 2'):
            break
        el = p._p
        if not p.text.strip():
            el.getparent().remove(el)
            removed += 1
        else:
            el.getparent().remove(el)
            removed += 1
doc.save(SRC)
print('removed', removed)
