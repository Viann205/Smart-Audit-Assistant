from docx import Document
from docx.shared import Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from copy import deepcopy
import shutil

SRC='organized_report_pre_evidence_update_reorganized_before_spacing_fix.docx'
OUT='organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED.docx'
shutil.copy2(SRC,OUT)
doc=Document(OUT)

names={'student':'DECLARATION BY THE STUDENT','guide':'DECLARATION BY THE PROJECT SUPERVISOR / COORDINATOR','ack':'ACKNOWLEDGEMENT','toc':'TABLE OF CONTENTS','abbrev':'LIST OF ABBREVIATIONS','fig':'LIST OF FIGURES','table':'LIST OF TABLES','abstract':'ABSTRACT'}
found={}
for p in doc.paragraphs:
    t=p.text.strip().upper()
    for k,v in names.items():
        if t==v: found[k]=p
missing=set(names)-set(found)
if missing: raise RuntimeError('Missing headings: '+', '.join(sorted(missing)))

paras=list(doc.paragraphs)
order=('student','guide','ack','toc','abbrev','fig','table','abstract')
# Identify body ranges by paragraphs, preserving tables and XML gaps within the text blocks.
block_ranges={}
for k in order:
    start=next(i for i,p in enumerate(paras) if p._p is found[k]._p)
    end=len(paras)
    for j in range(start+1,len(paras)):
        if paras[j].style.name=='Heading 1':
            end=j; break
    block_ranges[k]=(start,end)

# Capture cover as elements through the element before Student.
student_el=found['student']._p
cover_end=student_el.getprevious()
cover_end is not None

# Capture XML elements for each block and remove original elements.
block_el={}
for k in order:
    start,end=block_ranges[k]
    els=[]
    for i in range(start,end):
        els.append(deepcopy(paras[i]._p))
    block_el[k]=els
    for i in range(start,end):
        el=paras[i]._p
        if el.getparent() is not None: el.getparent().remove(el)

# Reinsert blocks after cover in requested order.
anchor=cover_end
for k in order:
    for el in block_el[k]:
        anchor.addnext(el)
        anchor=el

# Refresh paragraph objects.
paras=list(doc.paragraphs)

def set_font(r,name,size=None,bold=None):
    r.font.name=name
    rpr=r._element.get_or_add_rPr()
    fonts=rpr.rFonts
    if fonts is not None:
        fonts.set(qn('w:ascii'),name)
        fonts.set(qn('w:hAnsi'),name)
        fonts.set(qn('w:eastAsia'),name)
    if size is not None: r.font.size=Pt(size)
    if bold is not None: r.bold=bold
    r.font.color.rgb=RGBColor(0,0,0)

# Declaration heading and content formatting.
for k in ('student','guide'):
    p=next(p for p in paras if p.text.strip().upper()==names[k])
    p.text=p.text.strip().upper()
    p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs: set_font(r,'Arial',16,True)
    i=next(i for i,x in enumerate(paras) if x._p is p._p)
    end=len(paras)
    for j in range(i+1,len(paras)):
        if paras[j].style.name=='Heading 1': end=j; break
    for x in paras[i+1:end]:
        for r in x.runs: set_font(r,'Arial',14,None)

# Front-matter headings 4-8 and Abstract.
for k in ('ack','toc','abbrev','fig','table','abstract'):
    p=next(p for p in paras if p.text.strip().upper()==names[k])
    p.text=p.text.strip().upper()
    p.alignment=WD_ALIGN_PARAGRAPH.CENTER
    for r in p.runs: set_font(r,'Times New Roman',16,True)

# Chapter headings 18; subheadings 16; all bold and black.
for p in doc.paragraphs:
    st=p.style.name if p.style else ''
    if st=='Heading 1' and (p.text.strip().upper().startswith('CHAPTER ') or p.text.strip().upper()=='REFERENCES'):
        for r in p.runs: set_font(r,'Times New Roman',18,True)
    elif st in ('Heading 2','Heading 3','Heading 4'):
        for r in p.runs: set_font(r,'Times New Roman',16,True)

for p in doc.paragraphs:
    if p.style and p.style.name.startswith('Heading'):
        for r in p.runs:
            r.bold=True
            r.font.color.rgb=RGBColor(0,0,0)

settings=doc.settings.element
update=settings.find(qn('w:updateFields'))
if update is None:
    from docx.oxml import OxmlElement
    update=OxmlElement('w:updateFields'); settings.append(update)
update.set(qn('w:val'),'true')

doc.save(OUT)
print(OUT)
