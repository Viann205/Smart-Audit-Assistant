import type { RiskLevel } from "./transaction";

export interface RiskAlert {
  poId: string;
  supplier: string;
  department: string;
  riskScore: number;
  riskLevel: RiskLevel;
  primaryReason: string;
  status: "Open" | "Under Review" | "Resolved";
  dateRaised: string;
}