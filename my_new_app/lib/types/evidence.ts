export type MatchResult = "Match" | "Mismatch" | "Potential Discrepancy";

export interface EvidenceField {
  field: string;
  purchaseOrder: string;
  invoice: string;
  result: MatchResult;
}

export interface EvidenceComparison {
  poId: string;
  poVsInvoice: EvidenceField[];
  poVsGrn: {
    quantityOrdered: number;
    quantityReceived: number;
    result: MatchResult;
    note: string;
  };
}