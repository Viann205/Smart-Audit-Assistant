from docx import Document

source = "organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED_ABBREVIATIONS.docx"
output = "organized_report_pre_evidence_update_reorganized_before_spacing_fix_FORMATTED_ABBREVIATIONS_DECLARATIONS_UPDATED.docx"

student_name = "Kiyingi Vianney"
project_title = "Smart Audit Assistant: An AI-Powered System for Transaction Anomaly Detection and Evidence-Based Audit Support"

doc = Document(source)

# Locate declarations by heading so paragraph indexes remain safe.
student_heading = next(p for p in doc.paragraphs if p.text.strip().upper() == "DECLARATION BY THE STUDENT")
guide_heading = next(p for p in doc.paragraphs if p.text.strip().upper() in {
    "DECLARATION BY THE PROJECT GUIDE",
    "DECLARATION BY THE PROJECT SUPERVISOR / COORDINATOR",
})

student_text = [
    f'I, {student_name} (Registration No. _______), a student of Bachelor of Science in Artificial Intelligence and Machine Learning, FICT at ISBAT University, Kampala, Uganda, hereby declare that the project entitled "{project_title}" submitted in partial fulfillment of the requirements for the award of this degree is my original work.',
    'This project has been carried out by me under the guidance of Umesh Kumar, Lecturer, AIML, FICT, ISBAT University, Kampala during the academic year from SPRING 2024 to FALL 2026. The work embodied in this report has not been submitted to any other University or Institute for the award of any degree, diploma, or certificate.',
    'I further declare that all sources of information used in this project have been duly acknowledged.',
    f'Student name: {student_name}',
    'Signature: __________________________________',
]

guide_text = [
    f'This is to certify that project work embodied in this report entitled "{project_title}" submitted in partial fulfilment of the requirements for the award of the degree of Bachelor of Science in Artificial Intelligence and Machine Learning, FICT at ISBAT University, Kampala, Uganda has been carried out by {student_name} (Registration No. _______) under my supervision and guidance at ISBAT University, Kampala, Uganda.',
    'To the best of my knowledge and belief, this work is original and has not been submitted elsewhere in part or in full for the award of any degree or diploma of any University/Institute.',
    'Umesh Kumar                                 Dr. Vaibhav Bhushan Tyagi',
    '(Project Guide)                                (Dean FICT)',
]

def set_text(paragraph, text):
    for run in paragraph.runs:
        run.text = ""
    if paragraph.runs:
        paragraph.runs[0].text = text
    else:
        paragraph.add_run(text)

student_heading_index = next(
    i for i, paragraph in enumerate(doc.paragraphs)
    if paragraph.text.strip().upper() == "DECLARATION BY THE STUDENT"
)
guide_heading_index = next(
    i for i, paragraph in enumerate(doc.paragraphs)
    if paragraph.text.strip().upper() in {
        "DECLARATION BY THE PROJECT GUIDE",
        "DECLARATION BY THE PROJECT SUPERVISOR / COORDINATOR",
    }
)

set_text(doc.paragraphs[student_heading_index], "DECLARATION BY THE STUDENT")
for offset, text in enumerate(student_text, start=1):
    set_text(doc.paragraphs[student_heading_index + offset], text)

# Apply the guide declaration using the heading index captured before the student text was written.
set_text(doc.paragraphs[guide_heading_index], "DECLARATION BY THE PROJECT GUIDE")
set_text(doc.paragraphs[guide_heading_index + 1], guide_text[0])
set_text(doc.paragraphs[guide_heading_index + 2], guide_text[1])
set_text(doc.paragraphs[guide_heading_index + 3], guide_text[2])
set_text(doc.paragraphs[guide_heading_index + 4], guide_text[3])

if guide_heading_index + 5 < len(doc.paragraphs):
    set_text(doc.paragraphs[guide_heading_index + 5], "Date: ______________________________________")

for paragraph in doc.paragraphs:
    if paragraph.text.strip().startswith("DECLARATION BY THE PROJECT SUPERVISOR"):
        set_text(paragraph, "DECLARATION BY THE PROJECT GUIDE  1")

for paragraph in doc.paragraphs:
    paragraph_format = paragraph.paragraph_format
    if paragraph.text.strip() in student_text or paragraph.text.strip() in guide_text:
        paragraph_format.space_after = 120

doc.save(output)
print(output)
