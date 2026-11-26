from docx import Document

path='organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED.docx'
d=Document(path)
names=['DECLARATION BY THE STUDENT','DECLARATION BY THE PROJECT SUPERVISOR / COORDINATOR','ACKNOWLEDGEMENT','TABLE OF CONTENTS','LIST OF ABBREVIATIONS','LIST OF FIGURES','LIST OF TABLES','ABSTRACT','CHAPTER ONE: INTRODUCTION']
positions=[]
for name in names:
    for i,p in enumerate(d.paragraphs):
        if p.text.strip().upper()==name:
            positions.append((name,i)); break
print(positions)
for p in d.paragraphs:
    if p.style.name in ('Heading 1','Heading 2','Heading 3','Heading 4'):
        if p.text.strip().upper().startswith(('CHAPTER','1.','2.','3.','4.','5.','6.')):
            print(p.style.name,p.text[:70],[(r.font.name,r.font.size.pt if r.font.size else None,r.bold,str(r.font.color.rgb) if r.font.color.type=='rgb' else None) for r in p.runs[:1]])
