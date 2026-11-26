export type RiskLevel = "HIGH" | "MEDIUM" | "LOW";

export type ComplianceStatus = "Compliant" | "Non-Compliant" | "Pending";

export type ProcurementMethod =
  | "Open Tender"
  | "Restricted Tender"
  | "Direct Procurement"
  | "Framework Agreement"
  | "Request for Quotation";

export type OrderStatus = "Open" | "Completed" | "Pending" | "Cancelled";

export interface Transaction {
  poId: string;
  prId: string;
  supplier: string;
  department: string;
  itemCategory: string;
  quantity: number;
  unitPrice: number;
  negotiatedPrice: number;
  totalAmount: number;
  orderDate: string;
  deliveryDate: string;
  procurementMethod: ProcurementMethod;
  compliance: ComplianceStatus;
  riskLevel: RiskLevel;
  riskScore: number;
  riskReason: string;
  status: OrderStatus;
}