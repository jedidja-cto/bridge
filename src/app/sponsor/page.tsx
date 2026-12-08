import { SponsorDashboard } from "@/components/SponsorDashboard";
import { DashboardErrorBoundary,RoleAccess } from "@/components/RoleAccess";
export default function SponsorPage(){return <DashboardErrorBoundary><RoleAccess roles={["sponsor_admin"]}><SponsorDashboard /></RoleAccess></DashboardErrorBoundary>;}
