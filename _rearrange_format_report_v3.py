from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from copy import deepcopy
import shutil

SRC = 'organized_report_pre_evidence_update_reorganized_before_spacing_fix.docx'
OUT = 'organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED.docx'
shutil.copy2(SRC, OUT)
doc = Document(OUT)

names = {
    'student': 'DECLARATION BY THE STUDENT',
    'guide': 'DECLARATION BY THE PROJECT SUPERVISOR / COORDINATOR',
    'ack': 'ACKNOWLEDGEMENT',
    'toc': 'TABLE OF CONTENTS',
    'abbrev': 'LIST OF ABBREVIATIONS',
    'fig': 'LIST OF FIGURES',
    'table': 'LIST OF TABLES',
    'abstract': 'ABSTRACT',
}
found = {}
for p in doc.paragraphs:
    t = p.text.strip().upper()
    for key, val in names.items():
        if t == val:
            found[key] = p
if set(names) - set(found):
    raise RuntimeError('Missing headings: ' + ', '.join(sorted(set(names)-set(found))))

# Map paragraph objects to paragraph XML indices.
all_paras = list(doc.paragraphs)
pos = {key: next(i for i,p in enumerate(all_paras) if p._p is found[key]._p) for key in names}
order = ('student','guide','ack','toc','abbrev','fig','table','abstract')

# Capture each Heading 1 block through the paragraph immediately before the next Heading 1.
blocks = {}
for key in order:
    start = pos[key]
    end = len(all_paras)
    for j in range(start + 1, len(all_paras)):
        if all_paras[j].style.name == 'Heading 1':
            end = j
            break
    blocks[key] = [deepcopy(all_paras[i]._p) for i in range(start,end)]

# Remove original front-matter heading blocks, then insert ordered copies after the cover page.
for key in order:
    start = pos[key]
    end = len(all_paras)
    for j in range(start + 1, len(all_paras)):
        if all_paras[j].style.name == 'Heading 1':
            end = j
            break
    for i in range(start,end):
        el = all_paras[i]._p
        parent = el.getparent()
        if parent is not None:
            parent.remove(el)

student_el = found['student']._p
body = doc.element.body
# cover_anchor is the element immediately before student (some cover elements may precede it)
cover_anchor = student_el.getprevious()
anchor = cover_anchor
for key in order:
    for el in blocks[key]:
        anchor.addnext(el)
        anchor = el

# Refresh paragraph list after XML rearrangement.
paras = list(doc.paragraphs)

def set_font(run, name, size=None, bold=None):
    run.font.name = name
    rpr = run._element.get_or_add_rPr()
    fonts = rpr.rFonts
    if fonts is not None:
        fonts.set(qn('w:ascii'), name)
        fonts.set(qn('w:hAnsi'), name)
        fonts.set(qn('w:eastAsia'), name)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    run.font.color.rgb = RGBColor(0,0,0)

# Declaration headings and content.
for key in ('student','guide'):
    p = next(p for p in paras if p.text.strip().upper() == names[key])
    p.text = p.text.strip().upper()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs:
        set_font(r, 'Arial', 16, True)

# Declaration content ranges (by heading text and next Heading 1).
for key in ('student','guide'):
    p = next(p for p in paras if p.text.strip().upper() == names[key])
    i = next(i for i,x in enumerate(paras) if x._p is p._p)
    end = len(paras)
    for j in range(i+1,len(paras)):
        if paras[j].style.name == 'Heading 1':
            end=j
            break
    for x in paras[i+1:end]:
        for r in x.runs:
            set_font(r, 'Arial', 14, None)

# Headings 4-8 and abstract.
for key in ('ack','toc','abbrev','fig','table','abstract'):
    p = next(p for p in paras if p.text.strip().upper() == names[key])
    p.text = p.text.strip().upper()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs:
        set_font(r, 'Times New Roman', 16, True)

# Chapter/subheading hierarchy: chapter 18 pt, subheadings 16 pt, all bold/black.
for p in doc.paragraphs:
    st = p.style.name if p.style else ''
    if st == 'Heading 1':
        if p.text.strip().upper().startswith('CHAPTER ') or p.text.strip().upper() == 'REFERENCES':
            for r in p.runs:
                set_font(r, 'Times New Roman', 18, True)
    elif st in ('Heading 2','Heading 3','Heading 4'):
        for r in p.runs:
            set_font(r, 'Times New Roman', 16, True)

# Guarantee all bold headings are black.
for p in doc.paragraphs:
    if p.style and p.style.name.startswith('Heading'):
        for r in p.runs:
            r.bold = True
            r.font.color.rgb = RGBColor(0,0,0)

# Prompt Word to update fields such as table of contents.
settings = doc.settings.element
update = settings.find(qn('w:updateFields'))
if update is None:
    from docx.oxml import OxmlElement
    update = OxmlElement('w:updateFields')
    settings.append(update)
update.set(qn('w:val'), 'true')

doc.save(OUT)
print(OUT)
