# -*- coding: utf-8 -*-
"""Second detailed pass over Smart_Audit_Assistant_Project_Report_v1.docx.

Reuses the content lists and helpers from _update_v1_report.py and adds:
- full detailed Chapter Two (literature review) narrative,
- Chapter Five additions: expanded introduction and a new Section 5.14 on the
  synthetic document environment and the planted-issues answer key,
- corrected Chapter One mapping (limitations under 1.6 tail / significance
  under 1.7),
- corrected Chapter Three/Four mappings for the sections the first pass
  shifted,
- fix of the duplicated Final Statement (6.6).
"""
import _update_v1_report as base

doc = base.doc
replace_section_after = base.replace_section_after
CH1, CH3, CH4, CH6 = base.CH1, base.CH3, base.CH4, base.CH6


# ----------------------------------------------------------------- Chapter 2
CH2 = [
    # 2.1 Introduction
    "This chapter reviews the concepts behind the Smart Audit Assistant: "
    "audit analytics and continuous monitoring, transaction anomalies and "
    "procurement fraud risk, rule-based audit checks, the four anomaly "
    "detectors used in the implemented ensemble, ensemble score "
    "calibration, data preparation and feature engineering, OCR, evidence "
    "matching, retrieval-augmented generation, explainability and human "
    "oversight, and privacy and responsible use. The review is deliberately "
    "selective rather than encyclopaedic: each section states what the "
    "literature offers, what its limits are in a procurement-audit setting, "
    "and which design decision in Chapter Three it justifies. The aim is to "
    "justify the chosen approach rather than to claim that any single "
    "algorithm is universally best.",
    # 2.2 Audit Analytics and Continuous Monitoring
    "Audit analytics is the use of data analysis to support audit planning, "
    "testing, investigation and reporting. Techniques range from descriptive "
    "summaries and duplicate tests to rule-based exception reports and "
    "machine-learning models (Aggarwal, 2017; James et al., 2021). The main "
    "advantage over sampling is coverage: analytics allow the auditor to "
    "examine the whole population of transactions rather than a sample, "
    "which is precisely what makes them attractive for procurement, where a "
    "single unusual order can be material. The literature is equally clear "
    "that analytics results depend on reliable source data, on tests that "
    "are appropriate to the risk, and on the auditor's interpretation of "
    "any exception; a flagged record is evidence to examine, not a "
    "conclusion in itself.",
    "Continuous monitoring applies control checks repeatedly or in near "
    "real time, so that exceptions are found close to when they occur "
    "rather than at the next annual review. The Smart Audit Assistant is "
    "file-based: each upload is analysed on demand rather than watching a "
    "live ledger. It does, however, carry context between uploads. Orders "
    "from a department's earlier files are added to the history that the "
    "split-purchase and duplicate rules compare against, and a department's "
    "approved counterparties are remembered. This approximates part of a "
    "continuous control within the limits of a prototype, and Section 6.5 "
    "identifies genuine ERP integration as the step that would complete it.",
    # 2.3 Transaction Anomalies and Procurement Fraud Risk
    "An anomaly is an observation that differs meaningfully from an "
    "expected pattern (Chandola et al., 2009). In procurement data the "
    "signals that matter include unusually large orders, negotiated prices "
    "above the supplier's list price, impossible date sequences (a delivery "
    "date before the order date), missing receipt or inspection evidence, "
    "orders split across days to stay below a tender limit, and duplicate "
    "payments. Procurement and billing schemes remain among the most "
    "common forms of occupational fraud reported by fraud examiners (ACFE, "
    "2024), which is why this transaction domain was chosen for the "
    "project.",
    "The literature also warns against over-reading anomaly scores. A "
    "statistical outlier is not automatically a control breach: valid "
    "transactions can be unusual because of seasonality, emergency "
    "procurement or one-off capital purchases, and fraud is not always "
    "statistically unusual. Anomaly detection is therefore best treated as "
    "a prioritisation mechanism. Each flagged record should carry the "
    "attributes involved, the reason it was prioritised and a clear "
    "verification step; the false-positive rate is managed by calibration "
    "(Section 2.9) and the final judgement is left to the auditor "
    "(Section 2.14). This framing directly shaped the wording used "
    "throughout the implemented system, which says \u201cflagged for "
    "review\u201d, never \u201cfraudulent\u201d.",
    # 2.4 Rule-Based Audit Checks
    "Rule-based checks encode explicit conditions derived from policies, "
    "procedures or data-quality requirements: for example, a negotiated "
    "price above list price, a delivery date before the order date, a "
    "direct procurement above the tender threshold, or a quantity received "
    "that does not agree with the invoice. In Uganda, the Public "
    "Procurement and Disposal of Public Assets Act (2003) and its "
    "regulations set procurement methods and thresholds for public "
    "entities; private organisations set equivalent limits in internal "
    "policy. Rules derived from such sources have a documented rationale "
    "and an authority, which makes their output immediately auditable: "
    "reviewers can see exactly which condition failed and why the "
    "condition exists.",
    "The weakness of rules is that they only detect anticipated "
    "situations; a scheme nobody encoded passes untouched. Good practice "
    "is therefore to version rules, document their rationale and source, "
    "test them before use against data whose behaviour is known, and "
    "record the expected review load so that a rule that floods reviewers "
    "can be recalibrated or disabled. The implemented rule engine follows "
    "this practice directly: rules live in a versioned YAML catalogue with "
    "severities, thresholds, rationale and an expected hit count on the "
    "reference dataset, and Chapter Five reports the actual counts against "
    "those expectations. Approved exceptions (for example a documented "
    "sole-source waiver) are supported, but they lower and display risk "
    "rather than silently deleting a finding, and critical rules cannot be "
    "excused at all.",
    # 2.5 Isolation Forest
    "Isolation Forest (Liu et al., 2008) isolates observations through "
    "random recursive partitioning: an attribute and a split value are "
    "chosen at random, and anomalous points, being few and different, are "
    "isolated in fewer splits than normal points. The average path length "
    "across an ensemble of trees therefore serves as an anomaly score. The "
    "method scales well, needs no distance computation, and works on "
    "mixed numeric features after scaling, which suits transaction tables "
    "with skewed amounts. Its contamination parameter sets the expected "
    "share of anomalies; it is a modelling assumption about review "
    "capacity, not a measured fraud rate, and the implemented model treats "
    "it as such (10% of history, reviewed against actual flag volumes in "
    "Chapter Five).",
    # 2.6 Local Outlier Factor
    "Local Outlier Factor (Breunig et al., 2000) compares the local "
    "density around a point with the density around its k nearest "
    "neighbours. It can find records that are unusual within their own "
    "neighbourhood even when they are not globally extreme, for example a "
    "modestly priced order that is still abnormal for its supplier and "
    "category. Results depend on the number of neighbours, on feature "
    "scaling and on dimensionality, so the parameters must be chosen and "
    "recorded rather than left at defaults. For scoring new data, "
    "scikit-learn's novelty mode must be used so that the fitted model can "
    "score unseen records (Pedregosa et al., 2011); the implemented model "
    "uses 40 neighbours in novelty mode.",
    # 2.7 One-Class Support Vector Machine
    "The One-Class SVM (Sch\u00f6lkopf et al., 2001) learns a boundary "
    "around the region of feature space that contains most of the "
    "training data; points outside the boundary are potential outliers. "
    "With an RBF kernel it models non-linear boundaries, which "
    "complements the axis-aligned splits of Isolation Forest and the "
    "local-density view of LOF. The parameter nu bounds the fraction of "
    "training points treated as outliers and, like contamination, encodes "
    "an assumption rather than a measurement. The method is sensitive to "
    "scaling and becomes costly on very large datasets, which is "
    "acceptable here because a 6,000-row training set is small by SVM "
    "standards and scoring is a per-record percentile lookup at run time.",
    # 2.8 Robust Z-Score and Elliptic Envelope
    "A robust z-score replaces the mean and standard deviation with the "
    "median and the scaled median absolute deviation (MAD \u00d7 1.4826), "
    "so a few extreme values do not hide themselves by inflating the "
    "spread (Iglewicz & Hoaglin, 1993). Taking the largest absolute "
    "robust z-score across features gives a simple univariate detector "
    "that is easy to explain: \u201cthis value is far from typical.\u201d "
    "In the implemented ensemble it is the fourth detector, and it is also "
    "the basis of the per-feature explanation layer, which reports each "
    "feature's tail position against its training distribution.",
    "Elliptic Envelope fits a robust covariance estimate (Rousseeuw & Van "
    "Driessen, 1999) and flags points far from the fitted ellipse. It "
    "assumes an approximately elliptical, unimodal distribution. An early "
    "version of this project used it; it was replaced by the robust "
    "z-score in model v2.1 because procurement features are skewed and "
    "multimodal, and because a per-feature detector produces clearer "
    "explanations. Table 2.1 compares the four techniques retained in the "
    "final model.",
    # 2.9 Ensemble Anomaly Detection and Score Calibration
    "An ensemble combines several detectors to reduce reliance on one "
    "modelling assumption (Aggarwal, 2017; Chandola et al., 2009). Raw "
    "scores from different algorithms are not comparable: they have "
    "different ranges and sign conventions, so they cannot be combined "
    "directly. Common combination methods are min-max normalisation "
    "followed by averaging, rank or percentile normalisation, and "
    "maximum or voting rules. Averaging rewards agreement between "
    "detectors but dilutes a strong signal seen by only one; taking the "
    "maximum of calibrated scores is more sensitive to any single strong "
    "signal and keeps the threshold interpretable.",
    "Calibration is the step most often skipped and most needed. Min-max "
    "normalisation computed at scoring time makes a record's score depend "
    "on the batch it arrives in, so the same transaction can be flagged "
    "or cleared depending on its neighbours. Percentile calibration "
    "against a stored training distribution removes batch dependence: a "
    "score of 0.95 always means \u201cmore unusual than 95% of "
    "history,\u201d regardless of what else is being scored, and the "
    "threshold becomes a statement about review capacity that can be "
    "communicated to auditors. The implemented model stores each "
    "detector's sorted training scores and reports, alongside the "
    "ensemble score, how many detectors place a record in their own top "
    "10%, as a measure of consensus (Fawcett, 2006, on score-based "
    "evaluation informed this design).",
    # 2.10 Data Preparation and Feature Engineering
    "Model results depend on the representation of the data. Preparation "
    "includes normalising column names (real files arrive with headers "
    "such as \u201cVendor\u201d or \u201cqty\u201d), parsing dates "
    "consistently, handling missing values, encoding categories and "
    "scaling numeric variables. Feature engineering creates "
    "audit-relevant signals such as lead time, discount from list price, "
    "order value, defect rate and a price-versus-peer ratio. Two "
    "principles from the literature were adopted as hard requirements. "
    "First, feature statistics must come from training data only, so a "
    "single new record is scored the same way regardless of the batch it "
    "arrives in; this is the failure that ended model v1. Second, missing "
    "values must not be silently replaced with values that imply normal "
    "behaviour: median imputation is used for the model, while the rule "
    "layer treats missingness itself as a finding, so the auditor sees "
    "the gap even when the model does not penalise it.",
    # 2.11 Optical Character Recognition
    "OCR converts text in images into machine-readable text. Tesseract "
    "(Smith, 2007), now with an LSTM-based recogniser, is widely used, "
    "and tesseract.js makes it available in JavaScript without a native "
    "installation. PDFs without a text layer must first be rasterised to "
    "images, and rasterisation resolution materially affects accuracy. "
    "OCR output is not ground truth: characters such as 0/O and 1/I, "
    "commas and decimal points, and similar supplier names can be "
    "confused, and image quality, rotation, stamps and table layouts "
    "reduce accuracy further. The literature therefore recommends keeping "
    "the source file, exposing confidence values, retaining word-level "
    "coordinates so that extracted values can be traced to their location "
    "on the page, and letting a user verify or correct extracted values. "
    "The implemented pipeline follows all four recommendations: per-field "
    "confidence, source-line references, and an auditor verification step "
    "whose corrections take precedence over OCR values.",
    # 2.12 Evidence Matching
    "Evidence matching compares transaction attributes with information "
    "extracted from documents. In procurement, the classic control is the "
    "three-way match of purchase order, goods received note and invoice "
    "before payment. Matching can use exact identifiers, normalised text "
    "comparison, date tolerances, amount tolerances and weighted "
    "similarity. Matching must allow for legitimate differences such as "
    "taxes, partial deliveries and credit notes without hiding real "
    "discrepancies. Crucially, an unmatched record should be reported as "
    "unresolved, not as fraud: absence of evidence is an evidence problem "
    "requiring follow-up, which is how the implemented assistant phrases "
    "it. This literature directly shaped the comparison design in Section "
    "3.14 (per-field Match, Mismatch or not-compared, numbers with a "
    "0.01 tolerance, text case-insensitively).",
    # 2.13 Retrieval-Augmented Generation for Audit Guidance
    "Retrieval-augmented generation combines a retriever with a text "
    "generator so that answers are grounded in retrieved passages rather "
    "than the model's general training (Lewis et al., 2020). For audit "
    "guidance this matters more than anywhere else in the system: an "
    "invented policy clause could direct an auditor to a control that "
    "does not exist. Grounding is therefore treated as central to trust: "
    "an answer should cite the source document and chunk, separate quoted "
    "rules from interpretation, and say when the knowledge base does not "
    "contain the answer. It must never invent a clause, limit or legal "
    "requirement.",
    "Retrieval can be lexical (keyword scoring such as BM25; Robertson & "
    "Zaragoza, 2009) or semantic (vector embeddings). Lexical retrieval "
    "is simple, fast, fully inspectable and requires no external model, "
    "but it cannot bridge vocabulary mismatches between a question and "
    "the policy wording. The prototype uses a scored keyword retriever "
    "with an interface compatible with embedding-based retrievers, so "
    "that upgrading the retriever does not change any caller; Chapter "
    "Five measures its failures honestly, and Chapter Six recommends BM25 "
    "or embeddings as the next step. In the implemented design, any "
    "language model is restricted to rewording tool-generated answers "
    "while keeping all facts and citations, which is the most conservative "
    "grounding arrangement in the RAG literature (extractive or "
    "abstaining behaviour).",
    # 2.14 Explainable AI and Human Oversight
    "Explainability helps users understand why a record was selected. For "
    "anomaly detection, useful explanations name the fields with unusual "
    "values and how unusual they are relative to history, list the rules "
    "that failed, and show how many detectors agree. Explanations must "
    "reflect the implemented logic, not a plausible narrative: a reason "
    "the model does not actually compute is worse than no reason. The "
    "implemented explanation layer therefore reports only features that "
    "are genuinely in the extreme tail of their training distribution, "
    "and states plainly when a record was flagged by combination rather "
    "than by any single field.",
    "Human oversight is essential because audit decisions require "
    "context, materiality and professional scepticism that no model "
    "possesses. The appropriate pattern for a high-stakes advisory system "
    "is decision support: the system suggests leads and drafts findings, "
    "and the auditor decides. The implemented review workflow makes this "
    "concrete: every draft finding must receive one of four human "
    "decisions, auditor edits are preserved alongside the original AI "
    "wording, and reviews survive re-scoring so that human judgement "
    "accumulates rather than being overwritten by the next run.",
    # 2.15 Privacy, Security and Responsible Use
    "Transaction files and audit documents contain confidential financial, "
    "supplier and staff information. Uganda's Data Protection and Privacy "
    "Act (2019) requires lawful processing, minimisation and security "
    "safeguards for personal data, and ISO/IEC 27001 (2022) provides a "
    "framework for information-security controls, with ISO 31000 (2018) "
    "covering the surrounding risk-management process. Responsible use "
    "additionally requires documenting model limitations, avoiding "
    "unsupported fraud labels, providing a route for correction, and "
    "preserving the evidence trail from a finding back to its source "
    "records and documents.",
    "The prototype applies the applicable subset of these requirements: "
    "validated uploads with signature checks, shell-free process "
    "invocation, temporary-file deletion, server-side key storage, input "
    "caps on the assistant, department- and audit-scoped data, and "
    "language throughout that avoids unsupported accusations. Section 3.16 "
    "records what is explicitly out of scope for a prototype (real "
    "authentication, encryption at rest, audit logging) so that the gap "
    "between prototype and production is stated rather than hidden.",
    # 2.16 Summary
    "The reviewed techniques have complementary strengths. Rules provide "
    "exact, auditable checks grounded in policy; calibrated unsupervised "
    "detectors find patterns not specified in advance; OCR makes scanned "
    "records usable; evidence matching links structured and unstructured "
    "records; and retrieval grounds guidance in source documents. No "
    "single technique covers the procurement-audit problem, which is why "
    "the Smart Audit Assistant integrates them: their integration can "
    "improve audit investigation, provided the system preserves "
    "provenance, explains its signals, calibrates its flag rate to "
    "review capacity and keeps the auditor in control. Each of these "
    "conditions is tested in Chapter Five rather than assumed.",
]


# ----------------------------------------------------------------- Chapter 5
CH5_INTRO = [
    "This chapter reports the tests that were executed and their actual "
    "results, including results that reflect badly on the prototype. It "
    "covers the test environment, functional testing of the scoring "
    "bridge, model output and detector behaviour on the 6,000-record "
    "reference dataset, the investigation of the dataset's Compliance "
    "label, a controlled anomaly-injection test, OCR field extraction "
    "against a ground-truth mapping, knowledge retrieval, and the defects "
    "the evaluation uncovered. It also describes the synthetic 100-order "
    "document environment with its planted-issues answer key, which was "
    "built to "
    "let the review workflow be exercised against known answers.",
    "The evaluation used five \u201clayers\u201d of evidence, in "
    "increasing order of independence from the developer's judgement: "
    "regression checks against documented expectations (does every rule "
    "hit exactly its expected count?); distribution and calibration checks "
    "(is the flag rate what the thresholds promise, and is it repeatable?); "
    "a controlled injection test with known answers; ground-truth mapping "
    "of OCR output for 50 invoices; and inspection of the planted-issue "
    "scenarios described in Section 5.14. Where a test produced a bad "
    "result, the result is reported and the resulting defect is logged in "
    "Section 5.10 rather than quietly fixed.",
]

CH5_EXTRA = [
    "The evaluation dataset was extended with a complete synthetic "
    "supporting-document environment so that the document pipeline, "
    "evidence matching, guidance and finding drafting could be tested "
    "against known answers rather than on a single hand-made invoice. A "
    "deterministic generator script (_generate_documents.py, about 540 "
    "lines of Python, fixed seed 2026) produced, for the 100 delivered "
    "orders: a purchase requisition, a quotation, a contract, the purchase "
    "order, a goods received note and an invoice for each order, plus 104 "
    "payment vouchers (INV-00001 to INV-00102 including two resubmitted "
    "invoice copies, and PV-00001 to PV-09xxx for duplicated payments) - "
    "roughly 650 PDFs across seven document types.",
    "The generator also produced a planted-issues answer key: 95 "
    "documented issues spanning five categories - contract splitting "
    "(orders subdivided to stay under the tender limit), duplicate "
    "payments (the same invoice paid twice through the resubmitted "
    "copies), payment-pattern irregularities, three-way-match failures "
    "(invoice or GRN values disagreeing with the purchase order) and "
    "process violations (missing approvals or out-of-sequence dates). "
    "Every planted issue is annotated in the key with its type, the "
    "orders and documents involved, and the values that were altered.",
    "Two properties of this environment matter for interpreting Chapter "
    "Five. First, the detector never reads the answer key: the model and "
    "rules are scored on transactions and documents only, exactly as they "
    "would be in a real engagement. Second, because the generator is "
    "deterministic, the environment can be regenerated bit-for-bit, so "
    "any measurement against the key is reproducible. The key is used in "
    "two ways: manually, as worked scenarios for exercising the review "
    "workflow end to end, and, as recommended in Section 6.4, as the "
    "target for a systematic per-category recall measurement of the "
    "detector against all 95 planted issues.",
]


def main():
    # ---- Chapter One: corrected mapping
    one_to_one = {
        '1.1 Background of the Study':
            CH1[0:3] + CH1[3:5] + CH1[29:30],
        '1.2 Problem Statement': CH1[5:8],
        '1.3 Specific Objectives': CH1[8:16],
        '1.4 Research Questions': CH1[16:21],
        '1.5 Research Gap': CH1[21:23],
        '1.6 Scope of the Project': CH1[23:25] + CH1[28:29],
        '1.7 Significance of the Project': CH1[25:28],
    }
    for head, texts in one_to_one.items():
        replace_section_after(head, texts, dedupe=True)

    # ---- Chapter Two: full detailed narrative
    two_map = {
        '2.1 Introduction': CH2[0:1],
        '2.2 Audit Analytics': CH2[1:3],
        '2.3 Transaction Anomalies': CH2[3:5],
        '2.4 Rule-Based Audit Checks': CH2[5:7],
        '2.5 Isolation Forest': CH2[7:8],
        '2.6 Local Outlier Factor': CH2[8:9],
        '2.7 One-Class Support Vector Machine': CH2[9:10],
        '2.8 Robust Z-Score and Elliptic Envelope': CH2[10:12],
        '2.9 Ensemble Anomaly Detection': CH2[12:14],
        '2.10 Data Preparation': CH2[14:15],
        '2.11 Optical Character Recognition': CH2[15:16],
        '2.12 Evidence Matching': CH2[16:17],
        '2.13 Retrieval-Augmented Generation': CH2[17:19],
        '2.14 Explainable AI': CH2[19:21],
        '2.15 Privacy, Security': CH2[21:23],
        '2.16 Summary of the Literature Review': CH2[23:24],
    }
    for head, texts in two_map.items():
        replace_section_after(head, texts, dedupe=True)

    # ---- Chapter Three: corrected mapping
    three_map = {
        '3.1 Introduction': CH3[0:1],
        '3.2 Development Methodology': CH3[1:2],
        '3.3 Requirements Gathering': CH3[2:3],
        '3.6 System Architecture': CH3[3:4],
        '3.7 Transaction Scoring Flow': CH3[4:5],
        '3.8 Dataset': CH3[5:6],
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
        replace_section_after(head, texts, dedupe=True)

    # ---- Chapter Four: corrected mapping
    four_map = {
        '4.1 Introduction': CH4[0:1],
        '4.3 Front-End Implementation': CH4[1:2],
        '4.4 API Layer': CH4[2:9],
        '4.8 OCR Implementation': CH4[9:15],
        '4.12 Auditor Review Workflow': CH4[15:17],
        '4.13 Sessions, Departments': CH4[16:17],
    }
    for head, texts in four_map.items():
        replace_section_after(head, texts, dedupe=True)

    # ---- Chapter Five: expanded introduction + new Section 5.14
    replace_section_after('5.1 Introduction', CH5_INTRO, dedupe=True)

    from docx.text.paragraph import Paragraph
    from docx.oxml.ns import qn
    paras = doc.paragraphs
    anchor = None
    for p in paras:
        if p.text.strip().startswith('5.13 Summary'):
            anchor = p._p
    if anchor is None:
        raise RuntimeError('5.13 Summary not found')
    # find next Heading 2 (CHAPTER SIX) and insert before it
    end_el = None
    seen = False
    for p in paras:
        if p._p is anchor:
            seen = True
            continue
        if seen and p.style.name.startswith('Heading 2'):
            end_el = p._p
            break
    if end_el is None:
        raise RuntimeError('next chapter heading not found')

    h = doc.add_paragraph('5.14 The Synthetic Document Environment and '
                          'Planted-Issues Answer Key')
    h.style = doc.styles['Heading 3']
    end_el.addprevious(h._p)
    cur = h._p
    for t in CH5_EXTRA:
        p_el = doc.element.body.makeelement(qn('w:p'), {})
        cur.addnext(p_el)
        par = Paragraph(p_el, doc)
        par.add_run(t)
        cur = p_el

    # ---- Chapter Six: corrected mapping (fixes duplicated 6.6)
    six_map = {
        '6.1 Conclusion': CH6[0:2],
        '6.2 Answers': CH6[2:7],
        '6.4 Recommendations': CH6[7:16],
        '6.5 Future Enhancements': CH6[16:17],
        '6.6 Final Statement': CH6[17:18],
    }
    for head, texts in six_map.items():
        replace_section_after(head, texts, dedupe=True)

    doc.save(base.OUT)
    print('saved', base.OUT)


if __name__ == '__main__':
    main()
