import type { RiskLevel } from "./transaction";

export interface AuditFinding {
  findingId: string;
  poId: string;
  riskLevel: RiskLevel;
  issue: string;
  evidence: string[];
  recommendedProcedure: string;
  status: "Pending Auditor Review" | "Accepted" | "Modified" | "Rejected";
}

export interface AuditReview {
  findingId: string;
  decision: "Accept" | "Modify" | "Reject" | "Request Additional Evidence" | null;
  comments: string;
  submittedAt: string | null;
}