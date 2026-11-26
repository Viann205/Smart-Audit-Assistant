# -*- coding: utf-8 -*-
"""Expand the body text of Smart_Audit_Assistant_Project_Report_v1.docx in place.

Approach:
- Walk every paragraph in document order.
- Each paragraph is identified by its index (0-based) as dumped by the earlier dump.
- For paragraphs listed in REPLACEMENTS, replace the text with a longer version.
- Replacement is done on the runs: first run keeps its formatting and receives the
  new text; remaining runs are cleared. This preserves style, alignment and
  (for the first run) character formatting.
- Tables, figures, headings and page layout are not touched.
"""
import copy
import docx

SRC = "Smart_Audit_Assistant_Project_Report_v1.docx"
DST = "Smart_Audit_Assistant_Project_Report_v1_expanded.docx"

# index in dump -> new full paragraph text
REPLACEMENTS = {}

R = REPLACEMENTS

def set_para_text(p, text):
    runs = p.runs
    if not runs:
        p.add_run(text)
        return
    # keep first run's formatting, drop the rest
    first = runs[0]
    for r in runs[1:]:
        r._element.getparent().remove(r._element)
    first.text = text

def main():
    doc = docx.Document(SRC)

    # Build index of body-level paragraphs in document order
    body_paras = [p for p in doc.paragraphs]

    replaced = 0
    for idx, new_text in R.items():
        if idx >= len(body_paras):
            print("MISSING index", idx)
            continue
        p = body_paras[idx]
        set_para_text(p, new_text)
        replaced += 1

    doc.save(DST)
    print("Replaced", replaced, "paragraphs ->", DST)

if __name__ == "__main__":
    main()
