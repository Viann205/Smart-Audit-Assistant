"""Apply front-matter Roman and chapter Arabic pagination to the report."""

from copy import deepcopy
from pathlib import Path

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

INPUT_FILE = Path("final-report_cover_updated.docx")
OUTPUT_FILE = Path("final-report_cover_updated_NUMBERED.docx")


def set_section_break(paragraph, template, *, page_format=None, hide_footer=False):
    """Append a copied section definition to the paragraph mark."""
    p = paragraph._p
    p_pr = p.get_or_add_pPr()
    existing = p_pr.find(qn("w:sectPr"))
    if existing is not None:
        p_pr.remove(existing)

    sect_pr = deepcopy(template)
    section_type = sect_pr.find(qn("w:type"))
    if section_type is None:
        section_type = OxmlElement("w:type")
        refs = sect_pr.xpath("./w:headerReference | ./w:footerReference")
        sect_pr.insert(len(refs), section_type)
    section_type.set(qn("w:val"), "nextPage")

    if hide_footer:
        for footer_ref in sect_pr.findall(qn("w:footerReference")):
            sect_pr.remove(footer_ref)

    if page_format:
        page_num = sect_pr.find(qn("w:pgNumType"))
        if page_num is None:
            page_num = OxmlElement("w:pgNumType")
            sect_pr.append(page_num)
        page_num.set(qn("w:fmt"), page_format)
        page_num.set(qn("w:start"), "1")

    p_pr.append(sect_pr)
    return sect_pr


def set_page_number_format(sect_pr, page_format):
    page_num = sect_pr.find(qn("w:pgNumType"))
    if page_num is None:
        page_num = OxmlElement("w:pgNumType")
        sect_pr.append(page_num)
    page_num.set(qn("w:fmt"), page_format)
    page_num.set(qn("w:start"), "1")


def to_roman(number):
    values = (
        (1000, "m"), (900, "cm"), (500, "d"), (400, "cd"),
        (100, "c"), (90, "xc"), (50, "l"), (40, "xl"),
        (10, "x"), (9, "ix"), (5, "v"), (4, "iv"), (1, "i"),
    )
    result = []
    for value, numeral in values:
        count, number = divmod(number, value)
        result.append(numeral * count)
    return "".join(result)


def heading_index(paragraphs, title):
    target = " ".join(title.upper().split())
    for index, paragraph in enumerate(paragraphs):
        if paragraph.style.name.startswith("Heading") and " ".join(paragraph.text.upper().split()) == target:
            return index
    raise ValueError(f"Could not find heading: {title}")


def update_static_toc(paragraphs):
    toc_entries = [p for p in paragraphs if p.style.name.lower().startswith("toc") and "\t" in p.text]
    chapter_one = next(
        (p for p in toc_entries if p.text.split("\t", 1)[0].strip().upper().startswith("CHAPTER ONE")),
        None,
    )
    if chapter_one is None:
        raise ValueError("Could not find Chapter One in the table of contents")

    first_chapter_original_page = int(chapter_one.text.rsplit("\t", 1)[1].strip())
    arabic_offset = first_chapter_original_page - 1
    in_chapters = False
    for paragraph in toc_entries:
        title, old_page = paragraph.text.rsplit("\t", 1)
        old_page_number = int(old_page.strip())
        if title.strip().upper().startswith("CHAPTER ONE"):
            in_chapters = True
        new_page = old_page_number - arabic_offset if in_chapters else to_roman(old_page_number - 1)
        paragraph.text = f"{title}\t{new_page}"


def request_field_refresh(doc):
    settings = doc.settings._element
    update_fields = settings.find(qn("w:updateFields"))
    if update_fields is None:
        update_fields = OxmlElement("w:updateFields")
        settings.append(update_fields)
    update_fields.set(qn("w:val"), "true")


def main():
    doc = Document(INPUT_FILE)
    paragraphs = doc.paragraphs
    declaration_i = heading_index(paragraphs, "DECLARATION BY THE STUDENT")
    chapter_one_i = heading_index(paragraphs, "CHAPTER ONE: INTRODUCTION")
    if declaration_i == 0 or chapter_one_i == 0:
        raise ValueError("A section boundary heading has no preceding paragraph")

    final_sect_pr = doc._element.body.sectPr
    set_section_break(paragraphs[declaration_i - 1], final_sect_pr, hide_footer=True)
    roman_sect_pr = set_section_break(
        paragraphs[chapter_one_i - 1], final_sect_pr, page_format="lowerRoman"
    )
    set_page_number_format(final_sect_pr, "decimal")

    # Existing page-break-before formatting already put these headings on a new page.
    paragraphs[declaration_i].paragraph_format.page_break_before = False
    paragraphs[chapter_one_i].paragraph_format.page_break_before = False

    update_static_toc(paragraphs)
    request_field_refresh(doc)
    doc.save(OUTPUT_FILE)
    print(f"Saved: {OUTPUT_FILE}")
    print("Pagination: cover unnumbered; declaration through abstract lower-Roman; chapters restart at Arabic 1.")
    print(f"Sections after save: {len(Document(OUTPUT_FILE).sections)}")


if __name__ == "__main__":
    main()
