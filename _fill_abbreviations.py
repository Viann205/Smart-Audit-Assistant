from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

SRC='organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED.docx'
OUT='organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED_ABBREVIATIONS.docx'
doc=Document(SRC)

heading=next(p for p in doc.paragraphs if p.text.strip().upper()== 'LIST OF ABBREVIATIONS')
next_heading=heading._p.getnext()

entries=[
('AI','Artificial Intelligence'),
('API','Application Programming Interface'),
('AUC','Area Under the Curve'),
('CSV','Comma-Separated Values'),
('ERP','Enterprise Resource Planning'),
('FPR','False Positive Rate'),
('GRN','Goods Received Note'),
('HTTP','Hypertext Transfer Protocol'),
('HTTPS','Hypertext Transfer Protocol Secure'),
('I/O','Input/Output'),
('ID','Identifier'),
('ISBAT','International School of Business and Technology'),
('JSON','JavaScript Object Notation'),
('LOF','Local Outlier Factor'),
('MAD','Median Absolute Deviation'),
('ML','Machine Learning'),
('OCR','Optical Character Recognition'),
('PDF','Portable Document Format'),
('PO','Purchase Order'),
('PPDA','Public Procurement and Disposal of Public Assets'),
('PR','Purchase Requisition'),
('PV','Payment Voucher'),
('RAG','Retrieval-Augmented Generation'),
('RBF','Radial Basis Function'),
('RPA','Robotic Process Automation'),
('SaaS','Software as a Service'),
('SQL','Structured Query Language'),
('SVM','Support Vector Machine'),
('TPR','True Positive Rate'),
('TSV','Tab-Separated Values'),
('UI','User Interface'),
('UX','User Experience'),
('XLSX','Microsoft Excel Open XML Spreadsheet'),
('YAML','YAML Ain’t Markup Language'),
]

# Insert a compact 2-column table immediately after the abbreviations heading.
table=doc.add_table(rows=1,cols=2)
table.alignment=WD_TABLE_ALIGNMENT.CENTER
table.style='Table Grid'
table.autofit=True
headers=('Abbreviation','Meaning')
for i,text in enumerate(headers):
    cell=table.rows[0].cells[i]
    cell.text=text
    cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
    for r in cell.paragraphs[0].runs:
        r.bold=True
        r.font.name='Times New Roman'
        r.font.size=Pt(12)
        r.font.color.rgb=RGBColor(0,0,0)

for abbrev,meaning in entries:
    row=table.add_row()
    row.cells[0].text=abbrev
    row.cells[1].text=meaning
    for cell in row.cells:
        cell.vertical_alignment=WD_CELL_VERTICAL_ALIGNMENT.CENTER
        for p in cell.paragraphs:
            p.paragraph_format.space_after=Pt(0)
            for r in p.runs:
                r.font.name='Times New Roman'
                r.font.size=Pt(12)
                r.font.color.rgb=RGBColor(0,0,0)

# Move table XML from the end of the document to immediately after the heading.
heading._p.addnext(table._tbl)

# Remove existing blank paragraphs in the abbreviations section.
cur = heading._p.getnext()
while cur is not table._tbl:
    next_el = cur.getnext()
    if cur.tag.endswith('}p'):
        text = ''.join(cur.xpath('.//w:t/text()')).strip()
        if not text:
            cur.getparent().remove(cur)
    cur = next_el

doc.save(OUT)
print(OUT)
