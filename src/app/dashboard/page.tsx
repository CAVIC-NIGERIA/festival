import { redirect } from "next/navigation";
import { currentUser } from "@/lib/ticketing/http";
import { dashboardData } from "@/lib/ticketing/admin";
import { Dashboard } from "@/components/ticketing/dashboard";
export const dynamic = "force-dynamic";
export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <Dashboard initial={await dashboardData(user)} />;
}
