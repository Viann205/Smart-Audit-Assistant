from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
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
    text = p.text.strip().upper()
    for key, value in names.items():
        if text == value:
            found[key] = p

if set(names) - set(found):
    missing = sorted(set(names) - set(found))
    raise RuntimeError('Missing front-matter headings: ' + ', '.join(missing))

paras = list(doc.paragraphs)
blocks = {}
for key in ('student','guide','ack','toc','abbrev','fig','table','abstract'):
    start = paras.index(found[key])
    end = len(paras)
    for j in range(start + 1, len(paras)):
        if paras[j].style.name == 'Heading 1':
            end = j
            break
    blocks[key] = paras[start:end]

# Move the requested front-matter blocks beneath the unchanged cover page.
cover_anchor = found['student']._p.getprevious()
anchor = cover_anchor
for key in ('student','guide','ack','toc','abbrev','fig','table','abstract'):
    block = blocks[key]
    for p in block:
        anchor.addnext(p._p)
        anchor = p._p

# Declaration headings: Arial 16, bold, black, all caps, centred.
for key in ('student','guide'):
    p = found[key]
    p.text = p.text.strip().upper()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs:
        r.font.name = 'Arial'
        r._element.rPr.rFonts.set(qn('w:ascii'), 'Arial')
        r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Arial')
        r.font.size = Pt(16)
        r.bold = True
        r.font.color.rgb = RGBColor(0, 0, 0)

# Declaration content: Arial 14.
student_start = paras.index(found['student'])
guide_start = paras.index(found['guide'])
for p in paras[student_start:guide_start]:
    if p is found['student']:
        continue
    for r in p.runs:
        r.font.name = 'Arial'
        r._element.rPr.rFonts.set(qn('w:ascii'), 'Arial')
        r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Arial')
        r.font.size = Pt(14)

# Determine guide's block end and format guide content Arial 14.
guide_end = len(paras)
for j in range(guide_start + 1, len(paras)):
    if paras[j].style.name == 'Heading 1':
        guide_end = j
        break
for p in paras[guide_start+1:guide_end]:
    for r in p.runs:
        r.font.name = 'Arial'
        r._element.rPr.rFonts.set(qn('w:ascii'), 'Arial')
        r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Arial')
        r.font.size = Pt(14)

# Headings 4-8: Times New Roman, uppercase, bold, size 16, black.
for key in ('ack','toc','abbrev','fig','table'):
    p = found[key]
    p.text = p.text.strip().upper()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs:
        r.font.name = 'Times New Roman'
        r._element.rPr.rFonts.set(qn('w:ascii'), 'Times New Roman')
        r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Times New Roman')
        r.font.size = Pt(16)
        r.bold = True
        r.font.color.rgb = RGBColor(0, 0, 0)

# Abstract heading follows the same bold, centred, black heading format.
p = found['abstract']
p.text = p.text.strip().upper()
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
for r in p.runs:
    r.font.name = 'Times New Roman'
    r._element.rPr.rFonts.set(qn('w:ascii'), 'Times New Roman')
    r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Times New Roman')
    r.font.size = Pt(16)
    r.bold = True
    r.font.color.rgb = RGBColor(0, 0, 0)

# Chapter and subchapter heading hierarchy.
for p in doc.paragraphs:
    style_name = p.style.name if p.style else ''
    if style_name == 'Heading 1':
        text = p.text.strip().upper()
        if text.startswith('CHAPTER ') or text == 'REFERENCES':
            size = 18
        else:
            continue
        for r in p.runs:
            r.font.name = 'Times New Roman'
            r._element.rPr.rFonts.set(qn('w:ascii'), 'Times New Roman')
            r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Times New Roman')
            r.font.size = Pt(size)
            r.bold = True
            r.font.color.rgb = RGBColor(0, 0, 0)
    elif style_name in ('Heading 2','Heading 3','Heading 4'):
        for r in p.runs:
            r.font.name = 'Times New Roman'
            r._element.rPr.rFonts.set(qn('w:ascii'), 'Times New Roman')
            r._element.rPr.rFonts.set(qn('w:hAnsi'), 'Times New Roman')
            r.font.size = Pt(16)
            r.bold = True
            r.font.color.rgb = RGBColor(0, 0, 0)

# Guarantee black text for every bold heading run.
for p in doc.paragraphs:
    if p.style and p.style.name.startswith('Heading'):
        for r in p.runs:
            r.bold = True
            r.font.color.rgb = RGBColor(0, 0, 0)

# Prompt Word to refresh the table of contents.
settings = doc.settings.element
update = settings.find(qn('w:updateFields'))
if update is None:
    from docx.oxml import OxmlElement
    update = OxmlElement('w:updateFields')
    settings.append(update)
update.set(qn('w:val'), 'true')

doc.save(OUT)
print(OUT)
