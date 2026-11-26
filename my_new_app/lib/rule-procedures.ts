/**
 * Audit procedure for each rule in model/audit_rules.yaml (by rule id).
 * Shared by AI Findings (browser) and the audit assistant (server), so a
 * finding and an assistant answer always recommend the same steps.
 */
export const RULE_PROCEDURES: Record<string, string> = {
  R01: "Obtain the supplier's price list and the signed PO; confirm why the negotiated price exceeds list, and recover any overbilling.",
  R02: "Inspect the GRN and PO approval timestamps; establish whether the PO was raised after delivery (backdating) and who approved it.",
  R03: "Request the goods received note or delivery proof before accepting the payment; confirm the goods were actually received.",
  R04: "Trace the order to the source system and the approval trail to establish its real date and budget period.",
  R05: "Obtain the incoming-inspection record; if none exists, confirm with stores whether the goods were inspected before acceptance.",
  R06: "Review the inspection report and the acceptance decision; check whether defective units were returned or credited by the supplier.",
  R07: "List all orders to this supplier from this department in the window, total them against the tender limit, and confirm whether a tender or waiver was required.",
  R08: "Obtain the documented single-source waiver and its approval; if none exists, report the breach of the tender requirement.",
  R09: "Compare both orders' GRNs and invoices; confirm whether goods were received and paid for twice and recover any double payment.",
  R10: "Check the vendor master file and onboarding approval for this counterparty; confirm it is an approved, legitimate supplier.",
};
