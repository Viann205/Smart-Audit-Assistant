import PageHeader from "@/components/ui/PageHeader";
import TransactionTable from "@/components/transactions/TransactionTable";
import TransactionUpload from "@/components/transactions/TransactionUpload";
import ApprovedCounterparties from "@/components/transactions/ApprovedCounterparties";

export default function TransactionsPage() {
  return (
    <div>
      <PageHeader
        title="TRANSACTION REGISTER"
        subtitle="Upload, review and explore the audited department's transactions."
      />
      <TransactionUpload />
      <ApprovedCounterparties />
      <TransactionTable />
    </div>
  );
}