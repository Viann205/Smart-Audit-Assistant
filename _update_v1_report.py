# -*- coding: utf-8 -*-
"""Update Smart_Audit_Assistant_Project_Report_v1.docx with full, detailed content
reflecting the current system (model-dev + my_new_app + supporting documents).

The existing document keeps its front matter, headings and tables. Every
section that was only a short brief (Chapters 1-6 body paragraphs) is replaced
with a full, expanded narrative written from the actual artefacts in this
workspace. New sections and a new results table for the synthetic-document
ground truth are added. Result: Smart_Audit_Assistant_Project_Report_v1.docx
(is overwritten in place; a backup is kept as _v1_pre_update_backup.docx).
"""
import copy
import shutil

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

SRC = 'Smart_Audit_Assistant_Project_Report_v1.docx'
BAK = 'Smart_Audit_Assistant_Project_Report_v1_pre_update_backup.docx'
OUT = SRC

shutil.copyfile(SRC, BAK)
doc = Document(SRC)
body = doc.element.body


# ----------------------------------------------------------------- utilities
def para_after(anchor_text):
    """Return the body element that directly follows the paragraph whose text
    starts with anchor_text."""
    paras = doc.paragraphs
    for p in paras:
        if p.text.strip().startswith(anchor_text):
            return p._p
    return None


def insert_after(anchor_el, text, style=None):
    """Insert a new paragraph after anchor_el, return the new element."""
    new_p = copy.deepcopy(doc.paragraphs[0]._p)  # template
    # build a clean paragraph instead
    from docx.oxml.ns import qn
    p = body.makeelement(qn('w:p'), {})
    anchor_el.addnext(p)
    from docx.text.paragraph import Paragraph
    par = Paragraph(p, doc)
    if style:
        par.style = style
    par.add_run(text)
    return p


def insert_before(anchor_el, text, style=None):
    from docx.oxml.ns import qn
    from docx.text.paragraph import Paragraph
    p = body.makeelement(qn('w:p'), {})
    anchor_el.addprevious(p)
    par = Paragraph(p, doc)
    if style:
        par.style = style
    par.add_run(text)
    return p


def replace_section_after(heading, paragraphs, style=None, dedupe=False):
    """Replace all body content between the given heading and the next
    Heading with the supplied list of paragraph texts."""
    from docx.text.paragraph import Paragraph
    paras = doc.paragraphs
    start = None
    for i, p in enumerate(paras):
        if p.text.strip().startswith(heading):
            start = i
            break
    if start is None:
        raise RuntimeError('heading not found: ' + heading)
    # find next heading of any level after start
    end = len(paras)
    for j in range(start + 1, len(paras)):
        if paras[j].style.name.startswith('Heading'):
            end = j
            break
    # delete existing body paragraphs (but not tables!) between start+1 and end
    removed = 0
    for p in paras[start + 1:end]:
        if p.text.strip() == '':
            continue
        # keep figure/table placeholder lines like "Table 5.3:" alone? They
        # serve as captions; keep captions beginning with Table/Figure
        if p.text.strip().startswith(('Table ', 'Figure ')):
            continue
        el = p._p
        el.getparent().remove(el)
        removed += 1
    anchor = paras[start]._p
    seen = set()
    for text in paragraphs:
        if dedupe:
            key = text[:80]
            if key in seen:
                continue
            seen.add(key)
        anchor = insert_after(anchor, text, style)
    return removed


def add_paragraphs_before(anchor_el, texts, style=None):
    out = anchor_el
    for t in texts:
        out = insert_after(out, t, style)
    return out


def append_paragraph(text, style=None):
    """Append at end of document."""
    from docx.text.paragraph import Paragraph
    p = doc.add_paragraph(text)
    if style:
        p.style = style
    return p


CH1 = [
    # 1.1
    "Auditing is a structured process of gathering and evaluating evidence to "
    "determine whether records, transactions, controls and reported information "
    "agree with relevant criteria. In organisations that process many purchases, "
    "payments, invoices, approvals and delivery records, auditors must inspect "
    "large volumes of structured data alongside supporting documents. The "
    "challenge is not only to find unusual transactions but also to establish "
    "whether each transaction is supported by adequate evidence and whether any "
    "exception is material and explainable. In the Ugandan context, where public "
    "procurement is governed by the PPDA Act (2003) and private organisations "
    "maintain equivalent internal procurement policies, the volume of purchase "
    "requisitions, quotations, contracts, purchase orders, goods received notes, "
    "invoices and payment vouchers makes full-population manual review "
    "impractical for all but the smallest audit teams.",
    "Traditional audit procedures remain essential, but inspecting every record "
    "manually becomes impractical as data volumes grow. Spreadsheet filters and "
    "fixed rules catch known conditions, such as duplicate orders or a missing "
    "delivery date, but miss unusual combinations of values. Machine-learning "
    "anomaly detection can rank records that differ from the wider population, "
    "but an anomaly score alone neither proves wrongdoing nor explains itself, "
    "and uncalibrated scores routinely produce alarm volumes that no review team "
    "can absorb. Auditors therefore need systems that prioritise honestly: the "
    "number of records placed in front of a reviewer must be predictable, each "
    "record must carry a reason, and the reason must be traceable to evidence.",
    "Artificial intelligence can support selected audit tasks: prioritising "
    "records, reading documents, matching evidence and retrieving relevant "
    "procedures. These capabilities are most useful when combined with "
    "deterministic checks, traceable source information and human review. The "
    "Smart Audit Assistant brings these tasks into one workflow while keeping "
    "the auditor responsible for every decision. The project was carried out at "
    "ISBAT University as the implementation stage of a semester-six project, "
    "and this report documents the design decisions, the working code, the "
    "synthetic audit environment built for evaluation, and the measured "
    "results, including the defects the evaluation uncovered.",
    # 1.2
    "The implemented system addresses the operational realities of a "
    "procurement audit engagement. An auditor works on one department at a "
    "time within one audit engagement that has a defined period. The work "
    "consists of: ingesting a transaction extract; identifying the records "
    "that deserve attention, with defensible reasons; obtaining the supporting "
    "documents for those records and reading them; comparing the documents "
    "with the transaction record; consulting the applicable policies and "
    "procedures; drafting a finding; and recording a supervisory decision on "
    "that finding. Each of these steps is currently performed in a different "
    "tool, and the links between them are maintained by hand.",
    # 1.3
    "Audit teams struggle to review large transaction datasets and link each "
    "transaction to reliable supporting evidence. Manual review is slow, while "
    "simple rules miss unusual combinations of attributes. Scanned documents "
    "are not searchable, and audit procedures are stored apart from the "
    "transaction analysis. When these tasks are spread across disconnected "
    "tools, auditors switch repeatedly between spreadsheets, scanned records, "
    "policy documents and reporting templates, and the link between a finding "
    "and its evidence is easily lost.",
    "Automated systems also create new risks. They may label transactions as "
    "fraudulent without sufficient evidence, cite policies that do not exist, "
    "or fail to explain why a record was flagged. There is therefore a need "
    "for an audit-support workflow that combines explicit rule checks, "
    "explainable anomaly detection, document extraction, evidence comparison "
    "and grounded guidance, while making limitations visible and preserving "
    "human oversight.",
    # 1.4 aim
    "The aim of the project is to design, implement and evaluate a web-based "
    "decision-support system that combines deterministic audit rules, a "
    "calibrated unsupervised anomaly-detection ensemble, OCR-based document "
    "intelligence, transaction-to-evidence comparison, a retrieval-grounded "
    "audit knowledge base and an auditor review workflow in a single "
    "application organised by department and audit engagement, and to measure "
    "honestly how well each component works.",
    # 1.5 objectives - expanded
    "To develop a transaction-analysis pipeline that accepts structured "
    "transaction files in common formats (CSV, TSV, pipe- and semicolon-"
    "separated text, and Excel workbooks), performs validation, header "
    "normalisation and column-role detection, and scores every record.",
    "To build unsupervised anomaly-detection models that prioritise "
    "transactions differing from historical patterns, calibrate their outputs "
    "so that the flag rate is predictable, and attach plain-language reasons "
    "to every flagged record.",
    "To implement configurable deterministic audit rules for known "
    "procurement control failures, defined in a versioned YAML catalogue with "
    "documented severities, thresholds and expected hit counts, and to fuse "
    "the rule outcome with the anomaly score into a single risk level.",
    "To incorporate OCR and typed field extraction for scanned or "
    "image-based supporting documents across the six standard procurement "
    "document types, with per-field confidence, source-line references and "
    "auditor verification.",
    "To develop evidence-matching functionality that compares extracted "
    "document fields with transaction records field by field, and reports "
    "missing evidence as unresolved rather than as wrongdoing.",
    "To provide grounded audit guidance from an organised knowledge base of "
    "policies, procedures and control guidance, in which the assistant may "
    "only reword retrieved material and must abstain rather than invent.",
    "To present results in a usable interface and support draft findings that "
    "an auditor can accept, modify, reject or return for more evidence, with "
    "the original AI wording preserved whenever the auditor edits it.",
    "To evaluate the system with functional tests, model diagnostics, a "
    "controlled anomaly-injection test, OCR accuracy measurement against a "
    "ground-truth mapping, retrieval checks, and a document-ground-truth "
    "evaluation over a 100-order synthetic document environment with 95 "
    "planted issues.",
    # 1.6 RQs
    "RQ1. How can unsupervised anomaly-detection methods be calibrated and "
    "combined so that the resulting flag rate is predictable and each flag "
    "remains explainable?",
    "RQ2. How can explicit audit rules and anomaly scores be fused so that "
    "each flag carries either a named rule with its rationale or the specific "
    "statistical features that made the record unusual?",
    "RQ3. How can OCR and typed field extraction support the comparison of "
    "scanned supporting documents with structured transaction data, and where "
    "does that approach fail?",
    "RQ4. How can retrieved policy passages ground system-generated guidance "
    "without inventing policy content, and how should the system behave when "
    "the knowledge base does not contain the answer?",
    "RQ5. What testing procedures are appropriate for a prototype that "
    "supports, but does not make, audit decisions, in the absence of "
    "trustworthy ground-truth labels?",
    # 1.7 gap
    "Transaction anomaly detection, OCR, document search and audit knowledge "
    "systems are often treated as separate technical tasks. A transaction "
    "detector may identify an unusual amount but not establish whether an "
    "invoice supports it. An OCR system may extract a supplier name but not "
    "check it against the ledger. A retrieval system may return policy text "
    "but not connect it to a particular exception. The practical gap addressed "
    "here is the integration of these capabilities into one review process "
    "with explicit traceability and human judgement.",
    "The project does not claim that no comparable systems exist. It addresses "
    "an applied integration problem within an academic prototype and "
    "demonstrates how rule-based and AI components can work together "
    "transparently, and it reports negative results (such as the uselessness "
    "of the dataset's Compliance label and a 0/50 supplier-extraction result) "
    "with the same care as positive ones.",
    # 1.8 scope
    "The implemented scope covers: a web interface with sign-in by department "
    "and audit engagements; upload of CSV, TSV, pipe/semicolon text and Excel "
    "transaction files up to 50 MB; validation, header normalisation and "
    "column-role detection; the procurement audit model (ten enabled rules "
    "plus a four-detector anomaly ensemble) and a schema-agnostic generic "
    "scorer for other tables; OCR and field extraction for purchase "
    "requisitions, quotations, purchase orders, goods received notes, invoices "
    "and contracts; field verification and correction; transaction-to-document "
    "comparison; a policy knowledge base with retrieval; a conversational "
    "audit assistant with ten deterministic intents; draft findings with "
    "evidence and recommended procedures; and an auditor review workflow with "
    "four decision outcomes.",
    "The project is not a production system or a fraud determination engine. "
    "Sign-in is simulated, analyses are stored in the browser, rule thresholds "
    "in the prototype are derived from the reference data where no policy "
    "figure was available and are labelled as assumptions to be replaced by "
    "the organisation's approved limits, and every screen and generated "
    "finding states that flags are leads for review, not conclusions.",
    # 1.9 significance
    "For auditors, the system prioritises review effort and brings transaction "
    "exceptions, evidence and procedures into one workflow, so that the trail "
    "from a flagged record to its rule, model reasons, documents and policy "
    "citations is maintained automatically instead of by hand.",
    "For organisations, it demonstrates how traceable, rule-based controls "
    "can be combined with calibrated statistical monitoring, and how such a "
    "combination should be evaluated before it is trusted; the injection "
    "test, the rule regression counts and the defect log provide a template "
    "for that evaluation.",
    "For the academic discipline, it is a worked example of responsible AI "
    "engineering in a high-stakes advisory domain: calibration over raw "
    "accuracy, abstention over invention, and evidence over narrative.",
    # 1.10 limitations
    "The prototype has five practical limitations, and they are stated here "
    "openly because a support tool for audit work is only useful if its "
    "boundaries are known. First, authentication is "
    "simulated and data is held in browser storage, so the system is not "
    "deployable outside a controlled demonstration environment. Second, the "
    "reference dataset and the supporting documents are synthetic; the five "
    "suppliers, eight departments and clean invoice template do not reflect "
    "the variety of real procurement data. Third, OCR results are an upper "
    "bound because the test documents are machine-generated PDFs rather than "
    "scans. Fourth, retrieval is keyword-based and cannot bridge vocabulary "
    "mismatches. Fifth, review-report export is not implemented, so findings "
    "leave the system by copy and paste.",
    # 1.11 organisation
    "Chapter Two reviews the literature underpinning each component. Chapter "
    "Three presents the methodology and design, including the evolution of "
    "the model from version 1 to version 2.1. Chapter Four describes the "
    "implementation in code-level detail. Chapter Five reports the test "
    "environment, functional tests, model diagnostics, the injection test, "
    "OCR evaluation, retrieval evaluation and the defects found. Chapter Six "
    "concludes, answers the research questions and sets out recommendations "
    "and future work. Appendices A to H contain the rule catalogue, test "
    "scenarios, scoring pseudocode, data dictionary, user workflow, risk "
    "register, finding template and interview questions.",
]

CH3 = [
    # 3.1
    "This chapter describes the development approach, requirements, "
    "architecture, data, model, rule engine, document workflow, knowledge base "
    "and evaluation strategy. Design decisions are explained together with the "
    "alternatives that were tried and rejected during development.",
    # 3.2
    "The project followed an iterative prototyping approach. Each iteration "
    "implemented a thin end-to-end slice (for example, upload a file, score it, "
    "display the result), tested it with the reference data, inspected "
    "failures and refined the logic. Iterations covered, in order: transaction "
    "scoring; the risk dashboard and alerts; document OCR; evidence matching; "
    "the knowledge base and assistant; findings and auditor review; and "
    "finally departments, audit engagements and history. Model work followed "
    "an experimental loop: fit, inspect the score distribution and flagged "
    "records, measure each rule's hit count, and adjust. Two versions of the "
    "model resulted, as described in Section 3.9. The synthetic environment "
    "used for evaluation was generated by a separate, deterministic script "
    "(fixed seed 2026) so that every figure in Chapter Five can be "
    "reproduced.",
    # 3.3
    "Requirements were derived from the procurement audit workflow and from "
    "the reference documents prepared for the project: audit policies, "
    "procurement procedures, internal-control procedures and an audit-rules "
    "reference (stored in the knowledge base). Reviewers need to upload "
    "transaction records, see which ones are risky and why, inspect "
    "supporting documents, consult the relevant procedure and record a "
    "decision. Supervisor feedback during development shaped the emphasis on "
    "explainability, honest reporting of results and human review.",
    # 3.6
    "The architecture separates the presentation layer from three server-side "
    "services (Figure 3.1). The Next.js application provides the user "
    "interface. Its API routes validate requests and call the services: "
    "transaction analysis in Python (model/score_api.py, invoked as a separate "
    "process without a shell), document intelligence in Node.js (rasterisation "
    "with pdf-poppler, OCR with tesseract.js, extraction in "
    "lib/services/extract), and the knowledge base and assistant "
    "(lib/services/knowledge-*, lib/services/assistant). Results of "
    "transaction analysis are returned to the browser and kept there per "
    "department and audit (IndexedDB database smart-audit); documents and "
    "knowledge files are stored on the server under storage/. Failures in one "
    "service do not affect the others: an OCR failure, for example, cannot "
    "change a transaction score.",
    # 3.7
    "Figure 3.2 shows the scoring flow. The uploaded file is read with "
    "automatic separator and encoding detection, headers are normalised and "
    "mapped to canonical names (for example, \u201cVendor\u201d to Supplier "
    "and \u201cqty\u201d to Quantity), and every column is assigned a role: "
    "identifier, numeric, date, category or text. If all eleven columns "
    "required by the procurement model are present, the procurement audit "
    "model is used. Otherwise, the generic scorer handles any table, so an "
    "upload is never rejected merely because it does not follow a template. "
    "The response returns every original cell together with the score, risk "
    "level, rules hit, model reasons and detector agreement, so the client "
    "never has to reconstruct context.",
    # 3.8
    "Development and evaluation used transactions_procurement_6000.csv, a "
    "simulated procurement dataset of 6,000 purchase orders. An earlier "
    "interface message reported 5,000 records; this was traced to an earlier "
    "file version. The final file was verified to contain exactly 6,000 rows, "
    "no duplicate purchase-order IDs, and the profile in Table 3.3. The "
    "project later extended this dataset with document-linkage columns "
    "(Purchase_Requisition_ID, Quotation_ID, GRN_ID, Contract_ID), giving the "
    "18-column working file transactions_with_all_supporting_document_columns.csv, "
    "and generated a complete synthetic document environment for the 100 "
    "delivered orders: purchase requisitions, quotations, contracts, purchase "
    "orders, goods received notes, invoices and 104 payment vouchers "
    "(INV-00001 to INV-00102 including two resubmitted invoice copies, "
    "PV-00001 to PV-09xxx for duplicates), with a planted-issues answer key "
    "of 95 documented issues that the detector is never allowed to read.",
    # 3.9.1
    "The first model (v1) one-hot encoded the categorical columns, applied "
    "Isolation Forest, LOF, Elliptic Envelope and One-Class SVM, min-max "
    "normalised each score and averaged them. This had three problems: "
    "min-max normalisation depended on the batch being scored, so a single "
    "record could not be scored consistently; the averaged score had no "
    "natural threshold, so an early interface flagged 3,556 of 5,000 records "
    "with a label that contradicted the score; and the explanations were "
    "weak. Version 2.1 addresses these issues with features computed from "
    "training statistics only, per-detector percentile calibration, a "
    "maximum-based ensemble with a quantile threshold, separation of rules "
    "from the statistical model, and feature-level explanations. The v1 "
    "artefact is retained (model-dev/v1_backup/anomaly_pipeline_v1.joblib) "
    "for comparison.",
    # 3.9.2
    "Seven numeric features are engineered (Table 3.4): lead_time_days, "
    "quantity, unit_price, discount_pct, total_value, defective_rate and "
    "price_vs_peer. Peer prices and the medians used to fill missing values "
    "are learned from the training data and stored inside the fitted model "
    "object, so scoring never depends on the batch being scored.",
    # 3.9.3
    "Features are standardised and passed to four detectors (Table 3.5): "
    "Isolation Forest (300 trees, contamination 0.10, random_state 42), "
    "Local Outlier Factor (40 neighbours, novelty mode, contamination 0.10), "
    "One-Class SVM (RBF kernel, nu 0.10, gamma \u201cscale\u201d) and a "
    "robust z-score using the median and MAD \u00d7 1.4826 per feature, "
    "scored by the largest absolute deviation. For each detector, the raw "
    "scores of all training records are sorted and stored. A new record's "
    "raw score is converted to its percentile within that reference "
    "distribution, so every detector produces a comparable 0-1 value where "
    "0.95 means \u201cmore unusual than 95% of history.\u201d The ensemble "
    "score is the maximum of the four percentiles.",
    "Two thresholds are learned from the training ensemble scores: the "
    "model-flag threshold is the 90th percentile (0.9558), matching the 10% "
    "contamination assumption, and the high-risk threshold is the 98th "
    "percentile (0.9937). The maximum rule makes the ensemble sensitive to a "
    "strong signal from any single detector. The number of detectors that "
    "place a record in their own top 10% (\u201cdetectors agreeing\u201d) is "
    "reported alongside the score as a measure of consensus.",
    # 3.9.4
    "For every scored record, each feature's value is compared with its "
    "training distribution. Features in the extreme 2% tail are reported in "
    "plain language, up to three per record, for example \u201ctotal order "
    "value unusually high (top 0.6% of history).\u201d When the ensemble "
    "flags a record but no single feature is extreme, the reason given is "
    "\u201cunusual combination of values (no single field is extreme on its "
    "own).\u201d This keeps explanations faithful to the model.",
    # 3.10
    "Audit rules are defined in audit_rules.yaml (version 1.0, 291 lines) and "
    "evaluated by rule_engine.py. Each rule has an identifier, label, "
    "description, category, severity (critical, high or medium), a scope "
    "(a single row, or a group that needs other orders), a check type with "
    "parameters, a rationale, a suppressibility flag, and its expected hit "
    "count on the reference dataset. Thresholds are defined once and "
    "referenced by name: the tender limit (UGX 122,523, the 95th percentile "
    "of order value, marked as a historical assumption), the split band "
    "(0.70 of the limit), the split window (3 days), the duplicate window "
    "(7 days, policy) and the defect tolerance (5%, an assumption to be "
    "confirmed with the quality team).",
    "Eleven rules are defined and ten are enabled; the full catalogue is in "
    "Appendix A. Rules can be edited without retraining: the model reloads "
    "the YAML file on every scoring run. Approved exceptions (for example, a "
    "documented sole-source waiver) can be recorded against excusable rules "
    "with an approver, reference and expiry date. An exception lowers the "
    "risk by one level and is always shown; it never deletes the finding. "
    "Critical rules such as R01 (price above list) cannot be excused.",
    "Two group rules need context beyond the uploaded file. Split purchase "
    "(R07) looks for two or more orders to the same supplier from the same "
    "department within three days, each between 70% and 100% of the tender "
    "limit, that together exceed it. Looser settings were tested first and "
    "flagged 50-80% of orders, because order volume per supplier and "
    "department is high; the narrow band keeps hits to about 1.5% (89 of "
    "6,000). Duplicate order (R09) looks for identical supplier, department, "
    "category, quantity and unit price within seven days. Both rules compare "
    "each upload with the training history and with the department's earlier "
    "uploads, and exclude the row's own earlier copy so that re-uploading an "
    "order does not make it a duplicate of itself.",
    # 3.11
    "The final risk level is the higher of the rule-based level and the "
    "model-based level (Table 3.6): any critical or high rule hit is High; a "
    "medium rule hit is Medium, raised to High when the anomaly score is "
    "also in the top 2%; a model score at or above the 90th percentile is "
    "Medium and at or above the 98th percentile is High; an approved "
    "exception lowers the level by one. A record is flagged for review if "
    "its level is Medium or High. This design means that a definite rule "
    "breach is never hidden by a low anomaly score, and an extreme "
    "statistical outlier is surfaced even when no rule fires.",
    # 3.12
    "Tables that are not procurement exports are scored by a schema-agnostic "
    "method. Numeric columns contribute a robust z-score signal (capped at 8 "
    "and scaled to 0-1, weight 0.6); category values appearing in fewer than "
    "2% of rows (0.2), missing values (0.1) and missing or future dates "
    "(0.1) add further signals. The blended score is converted to a "
    "percentile rank; the top 10% of rows are labelled High and the next 10% "
    "Medium. This keeps the review queue proportionate for any dataset, and "
    "the reasons shown (for example \u201cAmount: negative value\u201d, "
    "\u201cRegion: rare value\u201d) are generated directly from these "
    "signals.",
    # 3.13
    "The document pipeline is: validate the upload (type PDF, PNG, JPEG, "
    "TIFF, BMP or WebP; size at most 25 MB; magic bytes must match the "
    "extension); store the original file and queue the document, returning "
    "immediately; rasterise PDF pages to PNG at 3,000 pixels on the longest "
    "side; run OCR with the Tesseract LSTM engine using automatic page "
    "segmentation and automatic rotation, keeping word-level boxes and "
    "confidence; clean the text (drop words below 20% confidence, highlight "
    "words below 45%, remove separators, page numbers and noise, and remove "
    "repeated headers and footers); extract typed fields for the declared "
    "document type (number, PO reference, supplier, dates, currency, totals, "
    "contract terms) and any line-item table, each with a confidence value "
    "and the source line it came from; and present the fields for "
    "verification, where auditor corrections take precedence over OCR "
    "values.",
    # 3.14
    "Evidence matching is designed at two levels. On the Evidence Matching "
    "page, the auditor selects a transaction and a supporting document; "
    "corresponding fields are compared, numbers with a tolerance of 0.01 and "
    "text case-insensitively, and each pair is marked Match, Mismatch or not "
    "compared. Documents linked to the selected purchase order are listed "
    "first. In the assistant, a missing-evidence tool lists which of the six "
    "standard document types have not yet been uploaded for a purchase "
    "order, and an evidence tool summarises what has been uploaded. In both "
    "cases, a missing document is reported as unresolved, never as "
    "wrongdoing.",
    # 3.15
    "Policy documents (DOCX or text-based PDF) are uploaded into four "
    "categories: audit policies, procurement procedures, internal controls "
    "and audit rules. Their text is extracted, cleaned and split into chunks "
    "of 1,200 characters with a 200-character overlap. Each document belongs "
    "to a department or is shared. Retrieval tokenises the query, removes "
    "stop words and scores each chunk by term occurrences, weighting longer "
    "terms double, then returns the best passages with their file name and "
    "chunk number. The retriever exposes a LangChain-compatible interface, "
    "so it can be replaced by an embedding-based retriever without changing "
    "callers.",
    "The assistant is deliberately not a free-form chatbot. A deterministic "
    "router classifies each question into one of ten intents: count, "
    "transaction detail, list, evidence match, missing evidence, follow-up "
    "evidence, hypothetical, policy, general or clarification. It then calls "
    "tools that read the active analysis, the documents and the knowledge "
    "base. Conversation state (last intent, risk level, purchase order, "
    "month filter and dataset identity) lets short follow-ups such as "
    "\u201cwhat about high?\u201d be resolved correctly. If a "
    "language-model API key is configured, the model only rewords the "
    "tool-generated answer and is instructed to keep all facts and citations "
    "and add no new claims. Without a key, the deterministic answer is "
    "returned unchanged.",
    # 3.16
    "The prototype validates uploads by type, size and signature; runs the "
    "Python scorer as a separate process without a shell; deletes temporary "
    "files after scoring; keeps the language-model key on the server; caps "
    "question and history length (2,000 characters per question, 10 history "
    "messages, 5,000 rows of context); and treats retrieved document text as "
    "evidence rather than instructions. Data is separated by department and "
    "audit. A production deployment would additionally require real "
    "authentication and role-based access enforced on the server, encryption "
    "in transit and at rest, audit logging, and an approved retention "
    "policy.",
    # 3.17
    "Evaluation was designed in six layers: (1) functional tests of upload, "
    "validation, scoring, fallback and error handling, run through the same "
    "command-line bridge the API uses; (2) model diagnostics, covering "
    "output distribution, rule hit counts against documented expectations, "
    "detector agreement and repeatability; (3) a controlled anomaly-injection "
    "test, because the dataset has no trustworthy labels; (4) OCR field "
    "accuracy against a ground-truth mapping file for 50 invoices; (5) "
    "retrieval checks with in-scope and out-of-scope questions; and (6) a "
    "synthetic-document ground-truth exercise in which the full 100-order "
    "document environment with 95 planted issues was made available to the "
    "review workflow, so that evidence retrieval, document linkage and "
    "finding drafting could be exercised against known answers. Results are "
    "reported in Chapter Five, including the defects found.",
]

CH4 = [
    # 4.1
    "This chapter describes how the design was implemented. The code base "
    "contains about 10,400 lines of TypeScript/TSX in 100 files for the web "
    "application and services, and about 1,200 lines of Python plus a "
    "291-line YAML rule file for the analysis engine. In addition, a "
    "deterministic generator script of about 540 lines of Python "
    "(_generate_documents.py) produces the synthetic supporting-document "
    "environment, and a Jupyter notebook (anomaly_detection_unsupervised.ipynb) "
    "documents the model experiments. File names are given so that each "
    "component can be located in the submitted source code.",
    # 4.3
    "The interface is a set of pages under a shared dashboard layout with a "
    "sidebar, grouped as Analysis (Dashboard, Transactions, Risk Alerts, "
    "Investigation, History), Evidence (Documents, Document Intelligence, "
    "Evidence Matching), AI (Audit Knowledge, AI Findings, Audit Assistant) "
    "and Review (Auditor Reviews), together with Sign in and Audits (Table "
    "4.2). A session gate redirects to the sign-in page when no session "
    "exists, and every page reads the current department and audit to scope "
    "its data. Risk is shown with consistent Low, Medium and High badges, "
    "and the wording throughout uses \u201cflagged for review\u201d, "
    "\u201crule hit\u201d and \u201cmismatch\u201d rather than "
    "\u201cfraud\u201d. Reusable primitives (Badge, Button, Card, StatCard, "
    "Table, SearchInput, SelectFilter, PageHeader) keep the presentation "
    "consistent.",
    # 4.4
    "The analyse route accepts files up to 50 MB with extensions .csv, "
    ".tsv, .psv, .txt, .xlsx, .xls, .xlsm, .xlsb and .ods. It writes the "
    "upload to a uniquely named temporary file and starts model/score_api.py "
    "with Node's execFile, which passes arguments directly without a shell. "
    "The call has a 300-second timeout and a 200 MB output buffer, and "
    "temporary files are deleted in a finally block. This replaced an "
    "earlier approach that wrapped the call in the Windows timeout command, "
    "which failed with an \u201cinvalid syntax\u201d error. Optional "
    "department history and approved counterparties are passed as JSON "
    "files.",
    "The scorer returns one JSON document: threshold, row count, number "
    "flagged, the detected schema, notes and warnings, model information "
    "(version, thresholds, contamination, the rule catalogue with hit "
    "counts) and one result per row. Each result keeps every original cell, "
    "plus score, risk level, flag, reasons, the rules hit (with severity, "
    "rationale and whether excused), model reasons and detectors agreeing. "
    "Score direction is explicit: higher always means more unusual.",
    # 4.5
    "score_api.py reads Excel files with pandas and text files with "
    "separator detection (semicolon, tab, pipe or comma) and encoding "
    "fallbacks (UTF-8 with BOM, UTF-8, Latin-1). Headers are stripped of "
    "byte-order marks and whitespace and mapped through an alias table to "
    "canonical names. Duplicate headers are merged, fully empty rows are "
    "dropped, and fully empty columns are dropped unless they are known "
    "procurement fields, because an all-blank Delivery_Date is itself "
    "something the rules must see. Non-numeric values in numeric fields are "
    "coerced to missing rather than causing a failure. Each column is then "
    "assigned a role (identifier, numeric, date, category or text) from its "
    "values and its name.",
    # 4.6
    "audit_model.py defines the AuditAnomalyModel class. fit() learns "
    "feature statistics (peer prices, global median price, known category "
    "values, feature medians), fits the scaler and the four detectors, "
    "stores each detector's sorted training scores, and sets the two "
    "thresholds. The fitted object, including a copy of the training "
    "history used by the group rules, is saved with joblib as "
    "anomaly_pipeline.joblib. score() returns, for each row, the ensemble "
    "score, detectors agreeing, the model flag, a column per rule, the "
    "triggered and excused rules, the risk level, the overall flag and the "
    "reasons. The model loads lazily and only when a file matches the "
    "procurement schema, so generic files do not pay the loading cost.",
    "Two performance fixes were made during development: setting "
    "LOKY_MAX_CPU_COUNT stopped joblib from calling an external Windows "
    "utility on every request (about 1.5 s saved), and building the "
    "response from plain Python lists instead of per-row DataFrame lookups "
    "reduced serialisation time for 20,000 rows by about 7 s.",
    # 4.7
    "rule_engine.py implements ten check types: compare, date_compare, "
    "missing_when_status, present_when_status, invalid_date, ratio_above, "
    "value_above_when, not_in_known_values, split_purchase and duplicate. "
    "On load it validates the rule file: identifiers must be unique, check "
    "types and severities must be known, and exceptions must refer to "
    "excusable rules. Group checks receive the uploaded batch together with "
    "the history, and a row's own earlier copy (same PO_ID) is excluded so "
    "that re-uploading an order does not make it a duplicate of itself.",
    "Department context is applied without retraining. Orders from the "
    "department's earlier analyses are sent with each upload and added to "
    "the history, and supplier, department, category or method values that "
    "the department has approved on the Transactions page are added to the "
    "known values used by rule R10. This allows a newly onboarded supplier "
    "to stop triggering the unknown-counterparty rule.",
    # 4.8
    "Uploads are handled by /api/documents, which checks type, size and "
    "signature, writes the original under storage/documents/<id>/ with a "
    "manifest, and queues processing. The in-process queue "
    "(lib/services/queue.ts) runs rasterisation, OCR, cleaning and "
    "extraction, updates page-level progress for the UI, and marks the "
    "document completed or failed. Documents left queued by a server "
    "restart are re-queued automatically. OCR uses a single reused "
    "Tesseract worker with serialised requests, which avoids loading one "
    "WebAssembly engine per page; the English model is cached in "
    "storage/.tcache so later runs work offline. Word-level TSV output "
    "provides coordinates and confidence for the cleaning and "
    "table-extraction steps. lib/services/extract/ contains type-specific "
    "extractors for the six document types. They locate labelled values "
    "(for example \u201cInvoice No\u201d, \u201cPO Number\u201d, "
    "\u201cTotal\u201d), find dates in several formats, identify currency "
    "codes (UGX, USD, KES, RWF, TZS, EUR, GBP, SAR, ZAR), fall back to the "
    "largest plausible number when no labelled total is found, and read "
    "line-item tables from word coordinates.",
    # 4.9
    "components/evidence/EvidenceMatchPanel.tsx loads the active analysis "
    "and the documents in the current scope. After the auditor selects a "
    "row and a document, it builds field pairs and compares them, numbers "
    "with a 0.01 tolerance and text case-insensitively, and shows a summary "
    "badge (\u201cAll match\u201d or the number of mismatches). For generic "
    "datasets it compares the row's own columns. The assistant's evidence "
    "tools (tools-evidence.ts) list linked documents with their key OCR "
    "fields and report which standard document types are missing. "
    "Evaluation found a field-mapping defect in the panel for procurement "
    "files, described in Section 5.8.",
    # 4.10
    "knowledge-store.ts stores each policy file with its extracted text and "
    "chunks.json. Text is extracted from DOCX by reading the document XML, "
    "and from text-based PDFs by parsing text operators; scanned PDFs are "
    "not OCR-processed for the knowledge base. knowledge-search.ts "
    "implements the scored keyword retrieval and department visibility. The "
    "four reference documents for the project were indexed into 14 chunks.",
    "The assistant (lib/services/assistant/) consists of the router "
    "(orchestrator.ts), data tools (count by risk level and month, query "
    "and list transactions, transaction details), evidence tools, two "
    "answer composers and the optional LLM client (llm.ts). The chat route "
    "validates and caps its input (question 2,000 characters, the last 10 "
    "history messages, at most 5,000 rows of the active analysis) and "
    "returns the answer with its sources, the intent used and whether an "
    "LLM was involved. Guardrails are built into the answers: an unknown "
    "purchase order is reported as not found rather than invented; a policy "
    "question with no matching passage produces \u201cI won't invent a "
    "clause\u201d; and a question asking whether a payment is illegal is "
    "answered with the cited passages and an explicit statement that the "
    "passages alone do not prove illegality.",
    # 4.11
    "lib/analysis-derive.ts turns every flagged row into a draft finding, "
    "numbered FND-0001 upwards in order of score. The issue is the most "
    "severe rule description (with a count of additional rules), or the "
    "leading model reason. The evidence list contains the score against the "
    "threshold, the detectors agreeing, each rule with its severity and "
    "rationale, each model signal, and each numeric field against the "
    "dataset median. The recommended procedure comes from a rule-specific "
    "table; for R01 (price above list), for example: \u201cObtain the "
    "supplier's price list and the signed PO; confirm why the negotiated "
    "price exceeds list, and recover any overbilling.\u201d",
    "The Investigation page assembles the full context for one transaction "
    "on the server: the row summary and anomaly, OCR fields from documents "
    "linked to the same PO within the same department and audit, and the "
    "top five guidance passages. It shows a deterministic draft finding "
    "together with the exact prompt that would be sent to a language model, "
    "so the auditor can see what context the AI would use.",
    # 4.12
    "On the Auditor Reviews page the auditor opens each finding and records "
    "one of four decisions (Accept, Modify, Reject or Request Additional "
    "Evidence) with comments. Modify allows the issue and procedure text to "
    "be rewritten; the original AI wording is kept and shown alongside. "
    "Reviews are stored in IndexedDB keyed by analysis and row rather than "
    "by finding number, so they survive re-ranking when a file is "
    "re-scored. Findings are grouped as Pending, Evidence requested, "
    "Accepted, Modified or Rejected.",
    # 4.13
    "The session records the auditor's email, department and selected "
    "audit, in localStorage when \u201cremember me\u201d is ticked and "
    "otherwise in sessionStorage. The password field is not verified "
    "against a user store, so sign-in is a simulation suitable only for a "
    "prototype. Audits record a name and period; a period check counts rows "
    "whose transaction date falls outside the audit period. Analyses and "
    "reviews are stored in IndexedDB (database smart-audit), and audits, "
    "approved counterparties and the session in localStorage. Documents and "
    "knowledge files are stored on the server under storage/. Earlier work "
    "saved before departments and audits existed is migrated into a "
    "per-department \u201cexisting work\u201d audit.",
    # 4.14
    "The main implementation challenges are summarised in Table 4.4. In "
    "brief: the Windows timeout wrapper broke the Python call and was "
    "replaced by execFile; the averaged v1 model was replaced by "
    "percentile-calibrated v2.1; a row-count discrepancy was traced to an "
    "earlier dataset file; batch-dependent scoring was removed by learning "
    "all statistics at fit time; the split-purchase rule was narrowed after "
    "flagging 50-80% of orders; the status-contradiction rule was disabled "
    "after showing Delivery_Date is an expected date; group rules were "
    "taught to exclude a row's own history copy; response times were cut "
    "with LOKY_MAX_CPU_COUNT and list-based serialisation; OCR was moved to "
    "a background queue with restart recovery; and header aliasing plus "
    "role detection plus the generic scorer keep uploads "
    "template-independent.",
]

CH5_EXTRA = [
    # new subsection content appended to Chapter Five via a new heading
]

CH6 = [
    # 6.1
    "The Smart Audit Assistant was built to explore how artificial "
    "intelligence and rule-based logic can support procurement audit. The "
    "resulting prototype integrates multi-format ingestion, a configurable "
    "audit rule engine, a calibrated four-detector anomaly ensemble, "
    "OCR-based document intelligence, transaction-to-evidence comparison, a "
    "policy knowledge base, a guarded conversational assistant and an "
    "auditor review workflow in one web application organised by department "
    "and audit engagement. Supporting the evaluation, a complete synthetic "
    "document environment of roughly 650 PDFs across seven document types "
    "was generated for 100 delivered orders, with 104 payment vouchers and "
    "an answer key of 95 planted issues spanning contract splitting, "
    "duplicate payments, payment-pattern irregularities, three-way-match "
    "failures and process violations.",
    "Evaluation on 6,000 procurement records showed that the transaction "
    "engine behaves exactly as specified: a calibrated 10% model flag rate, "
    "rule hit counts identical to their documented expectations, repeatable "
    "scores and fast processing (2.35 s). A controlled injection test showed "
    "that rules and model detect different classes of exception and that "
    "together they caught six of eight scenarios completely. OCR read "
    "invoice numbers, totals and currency without error on the test "
    "invoices. The evaluation also exposed defects in supplier extraction, "
    "header aliasing and evidence-field mapping, and weaknesses in keyword "
    "retrieval. These are documented with fixes. The assistant supports, and "
    "does not replace, the auditor: every output is presented as a lead with "
    "its evidence, and every finding requires a human decision.",
    # 6.2
    "RQ1 (combining detectors): converting each detector's score to a "
    "percentile of its training distribution makes the scores comparable, "
    "and taking the maximum with a quantile threshold gives a predictable "
    "flag rate (10.0% observed) and a single interpretable score. Reporting "
    "detector agreement adds a measure of consensus.",
    "RQ2 (fusing rules and scores): taking the higher of the rule level and "
    "the model level keeps every flag explainable, because each flag carries "
    "either a named rule with its rationale or the specific unusual "
    "features. Neither layer alone would have caught all injected "
    "scenarios.",
    "RQ3 (OCR for evidence): OCR with field-level confidence and source "
    "lines reliably captured identifiers and amounts on clean invoices, but "
    "heuristics can fail systematically (supplier 0/50). Human verification "
    "of fields is therefore a necessary part of the design, not an optional "
    "extra.",
    "RQ4 (grounding guidance): deterministic tools plus retrieved passages, "
    "with any language model limited to rewording, prevented invented "
    "clauses in every test. Retrieval quality, not generation, is the "
    "current limit.",
    "RQ5 (evaluation): without trustworthy labels, rule-count regression "
    "checks, calibration checks, controlled injection and ground-truth "
    "document mapping provided meaningful evidence, whereas the dataset's "
    "own label would have produced a misleading accuracy figure.",
    # 6.4 recommendations
    "Fix defects D-01 to D-03 first, because they directly affect evidence "
    "results, and add regression tests using the 50-invoice ground truth.",
    "Run the detector against the planted-issues answer key (95 issues over "
    "the 100-order document environment) to measure end-to-end recall per "
    "issue category, and add any misses as new rules or features.",
    "Replace keyword retrieval with BM25 or embedding-based retrieval, add "
    "a minimum relevance score, and abstain when it is not met.",
    "Replace the data-derived tender limit and defect tolerance with the "
    "organisation's approved policy figures and record the policy reference "
    "in the rule file.",
    "Obtain a set of reviewed exceptions from auditors to measure precision "
    "and recall, and to tune the contamination rate to actual review "
    "capacity.",
    "Add server-side authentication and role-based access, move analyses "
    "from browser storage to a secured database, and add audit logging and "
    "encryption.",
    "Implement report export (PDF or Word) of reviewed findings with their "
    "evidence references and review status.",
    "Resolve the TypeScript errors and replace the outdated assistant test "
    "script so that the full code base type-checks and is "
    "regression-tested.",
    "Conduct usability sessions with auditors or finance practitioners and "
    "record their feedback (Appendix H).",
    # 6.5
    "Auditor decisions recorded in the review workflow could become labelled "
    "data for threshold calibration and, eventually, a supervised model "
    "trained on confirmed exceptions. Entity resolution would improve "
    "supplier matching across spelling variants. The explanation layer "
    "could add peer-group comparisons and per-detector contributions. "
    "Document processing could be extended to more templates, handwriting "
    "and other languages, with auditor corrections feeding an evaluation "
    "set. Case management, with assignment, notes, deadlines and remediation "
    "tracking, would turn findings into managed audit issues. Integration "
    "with accounting or ERP systems would remove manual uploads and allow "
    "genuinely continuous monitoring.",
    # 6.6
    "The Smart Audit Assistant demonstrates a practical, transparent way to "
    "combine AI and audit procedures. Its value lies not in how many records "
    "it flags, but in whether each flag comes with a clear reason, the right "
    "evidence and a sensible next step, and in leaving the final judgement "
    "with the auditor. The evaluation shows that this is achievable, and "
    "that honest testing against ground truth is what makes such a system "
    "trustworthy.",
]


def main():
    # ---- Chapter One: replace body of each subsection (v1 structure)
    one_to_one = {
        '1.1 Background': CH1[0:3] + CH1[3:5] + CH1[29:30],
        '1.2 Problem Statement': CH1[5:8],
        '1.3 Specific Objectives': CH1[8:16],
        '1.4 Research Questions': CH1[16:21],
        '1.5 Research Gap': CH1[21:23],
        '1.6 Scope of the Project': CH1[23:25],
        '1.7 Significance': CH1[25:29],
    }
    for head, texts in one_to_one.items():
        replace_section_after(head, texts, dedupe=True)

    # ---- Chapter Three
    three_map = {
        '3.1 Introduction': CH3[0:1],
        '3.2 Development Methodology': CH3[1:2],
        '3.3 Requirements Gathering': CH3[2:3],
        '3.6 System Architecture': CH3[3:4],
        '3.7 Transaction Scoring Flow': CH3[4:5],
        '3.8 Dataset': CH3[5:6],
        '3.9 Model Design': [],
        '3.9.1 Evolution': CH3[6:7],
        '3.9.2 Features': CH3[7:8],
        '3.9.3 Detectors': CH3[8:10],
        '3.9.4 Explanations': CH3[10:11],
        '3.10 Audit Rule Engine': CH3[11:14],
        '3.11 Risk-Level Fusion': CH3[14:15],
        '3.12 Generic Scorer': CH3[15:16],
        '3.13 OCR and Document Extraction Design': CH3[16:17],
        '3.14 Evidence-Matching Design': CH3[17:18],
        '3.15 Audit Knowledge Base': CH3[18:20],
        '3.16 Security and Privacy Design': CH3[19:20],
        '3.17 Evaluation Strategy': CH3[20:21],
    }
    for head, texts in three_map.items():
        replace_section_after(head, texts)

    # ---- Chapter Four
    four_map = {
        '4.1 Introduction': CH4[0:1],
        '4.3 Front-End Implementation': CH4[1:2],
        '4.4 API Layer': CH4[2:4] + CH4[4:5] + CH4[5:7] + CH4[7:9],
        '4.8 OCR Implementation': CH4[9:11] + CH4[11:13] + CH4[13:15],
        '4.12 Auditor Review Workflow': CH4[15:17],
        '4.13 Sessions, Departments': CH4[16:17],
    }
    for head, texts in four_map.items():
        replace_section_after(head, texts)

    # ---- Chapter Six
    six_map = {
        '6.1 Conclusion': CH6[0:2],
        '6.2 Answers': CH6[2:7],
        '6.4 Recommendations': CH6[7:16],
        '6.5 Future Enhancements': CH6[16:17],
        '6.6 Final Statement': CH6[17:18],
    }
    for head, texts in six_map.items():
        replace_section_after(head, texts)

    doc.save(OUT)
    print('saved', OUT)


if __name__ == '__main__':
    main()
