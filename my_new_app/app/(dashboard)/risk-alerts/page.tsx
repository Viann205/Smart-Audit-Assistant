import PageHeader from "@/components/ui/PageHeader";
import RiskAlertList from "@/components/risk/RiskAlertList";

export default function RiskAlertsPage() {
  return (
    <div>
      <PageHeader
        title="RISK ALERTS"
        subtitle="Potential exceptions requiring auditor attention."
      />
      <RiskAlertList />
    </div>
  );
}