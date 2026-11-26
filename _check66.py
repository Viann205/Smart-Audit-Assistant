import sys
sys.stdout.reconfigure(encoding='utf-8')
from docx import Document
d = Document('Smart_Audit_Assistant_Project_Report_v1.docx')
for head, n in [('1.1 ', 5), ('1.6 ', 3), ('1.7 ', 5), ('5.14 ', 5), ('2.9 ', 3)]:
    for i, p in enumerate(d.paragraphs):
        if p.text.strip().startswith(head) and p.style.name.startswith('Heading'):
            print('===', head)
            for j in range(i + 1, i + n):
                print('  ', d.paragraphs[j].text[:70])
            break
print('tables:', len(d.tables))
