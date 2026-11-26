import Sidebar from "@/components/layout/Sidebar";
import SessionGate from "@/components/layout/SessionGate";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionGate>
      <div className="flex min-h-screen bg-[#f3f6fa]">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1500px] px-5 py-6 sm:px-8 lg:px-10 lg:py-8">
            {children}
          </div>
        </main>
      </div>
    </SessionGate>
  );
}
