from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from copy import deepcopy
import shutil

SRC = 'organized_report_pre_evidence_update_reorganized_before_spacing_fix.docx'
OUT = 'organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATED.docx'
shutil.copy2(SRC, OUT)
doc = Document(OUT)

# Helpers
def set_run_font(run, name, size=None, bold=None, color=None):
    run.font.name = name
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.rFonts
    if rFonts is None:
        rFonts = rPr.get_or_add_rFonts()
    rFonts.set(qn('w:ascii'), name)
    rFonts.set(qn('w:hAnsi'), name)
    rFonts.set(qn('w:eastAsia'), name)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color is not None:
        run.font.color.rgb = RGBColor(*color)

# Print/inspect headings in front matter
def move_block_after(p, anchor):
    anchor._p.addnext(p._p)

# Find named front-matter heading paragraphs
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
    for key, text in names.items():
        if t == text:
            found[key] = p

# Rearrange top-level front matter blocks by moving heading plus all following elements
# until the next Heading 1. This preserves each section's content.
def block_elements(start_heading):
    start = start_heading._p
    elems = []
    cur = start
    while True:
        cur = cur.getnext()
        if cur is None:
            break
        tag = cur.tag
        if tag.endswith('}p'):
            txt = ''.join(cur.xpath('.//w:t/text()'))
            style_el = cur.find(qn('w:pPr/w:pStyle'))
            style = style_el.get(qn('w:val')) if style_el is not None else None
            if style == 'Heading1':
                break
        elems.append(cur)
    return [start] + elems

order = ['student', 'guide', 'ack', 'toc', 'abbrev', 'fig', 'table', 'abstract']
# Cover is everything before first front-matter heading (student); keep it fixed.
first_heading = found['student']
anchor = first_heading

# Move complete blocks in requested order by inserting their elements after the previous block end.
# Since blocks are currently interleaved only with other front matter, this reorders headings/content.
blocks = {}
for key in order:
    h = found.get(key)
    if h is not None:
        blocks[key] = block_elements(h)

# Remove and collect in a second pass is tricky for shared next elements; instead move heading blocks individually.
# Build ordered element sequence by paragraphs: identify start indices and end at next Heading1.
paras = list(doc.paragraphs)
indices = {key: paras.index(p) for key,p in found.items()}

block_range = {}
for key in order:
    h = found[key]
    start = paras.index(h)
    end = len(paras)
    for j in range(start + 1, len(paras)):
        if paras[j].style.name == 'Heading 1':
            end = j
            break
    block_range[key] = (start, end)

# Collect elements as XML for each block, including all body elements, to avoid paragraph-only gaps.
def elements_in_paragraph_range(start_i, end_i):
    start_el = paras[start_i]._p
    elems = []
    cur = start_el
    while cur is not None:
        elems.append(cur)
        cur = cur.getnext()
        if cur is None:
            break
        if cur.tag.endswith('}p'):
            txt = ''.join(cur.xpath('.//w:t/text()'))
            style_el = cur.find(qn('w:pPr/w:pStyle'))
            style = style_el.get(qn('w:val')) if style_el is not None else None
            if style == 'Heading1':
                break
    return elems

# Use paragraph ranges, reorder only paragraph elements (safe for these text-only blocks).
ordered_elements = []
for key in order:
    start, end = block_range[key]
    ordered_elements.append((key, [deepcopy(p._p) for p in paras[start:end]]))

# Determine insertion point after cover: first front-matter paragraph element.
cover_anchor = found['student']._p
# Insert reordered deep copies after cover, remove originals.
for key, elems in ordered_elements:
    for el in elems:
        cover_anchor.addnext(el)
        cover_anchor = el
# Remove original blocks by matching old paragraph XML objects.
for key in order:
    start, end = block_range[key]
    for p in paras[start:end]:
        parent = p._p.getparent()
        if parent is not None:
            parent.remove(p._p)

# Format front-matter headings and body
# Declarations: heading Arial 16, bold, black; body Arial 14.
for key in ('student', 'guide'):
    h = found[key]
    h.style = doc.styles['Heading 1']
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    h.text = h.text.strip().upper()
    for r in h.runs:
        set_run_font(r, 'Arial', 16, True, (0,0,0))

    start = paras.index(h)
    end = len(paras)
    for j in range(start + 1, len(paras)):
        if paras[j].style.name == 'Heading 1':
            end = j
            break
    for p in paras[start+1:end]:
        for r in p.runs:
            set_run_font(r, 'Arial', 14, None, (0,0,0))

# Front-matter headings 4-8: TNR, uppercase, bold, 16, black.
for key in ('ack', 'toc', 'abbrev', 'fig', 'table'):
    h = found.get(key)
    if h is None:
        continue
    h.text = h.text.strip().upper()
    h.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in h.runs:
        set_run_font(r, 'Times New Roman', 16, True, (0,0,0))

# Abstract heading: formatted like front-matter heading.
ha = found.get('abstract')
if ha:
    ha.text = ha.text.strip().upper()
    ha.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for r in ha.runs:
        set_run_font(r, 'Times New Roman', 16, True, (0,0,0))

# Chapter headings 18; subheadings 16; all bold, black. Remove blue heading colors.
for p in doc.paragraphs:
    st = p.style.name if p.style else ''
    if st == 'Heading 1':
        size = 18
        for r in p.runs:
            set_run_font(r, 'Times New Roman', size, True, (0,0,0))
    elif st == 'Heading 2':
        size = 16
        for r in p.runs:
            set_run_font(r, 'Times New Roman', size, True, (0,0,0))
    elif st == 'Heading 3':
        size = 16
        for r in p.runs:
            set_run_font(r, 'Times New Roman', size, True, (0,0,0))
    elif st == 'Heading 4':
        size = 16
        for r in p.runs:
            set_run_font(r, 'Times New Roman', size, True, (0,0,0))

# Apply black to every explicitly blue/bold heading run even in chapters.
for p in doc.paragraphs:
    if p.style.name.startswith('Heading'):
        for r in p.runs:
            r.bold = True
            r.font.color.rgb = RGBColor(0,0,0)

# Update fields (TOC/page fields) on opening in Word.
settings = doc.settings.element
update = settings.find(qn('w:updateFields'))
if update is None:
    from docx.oxml import OxmlElement
    update = OxmlElement('w:updateFields')
    settings.append(update)
update.set(qn('w:val'), 'true')

doc.save(OUT)
print(OUT)
