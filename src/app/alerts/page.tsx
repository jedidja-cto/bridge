import { AlertQueue } from "@/components/AlertQueue";
import { DashboardErrorBoundary,RoleAccess } from "@/components/RoleAccess";
export default function AlertsPage(){return <DashboardErrorBoundary><RoleAccess roles={["teacher"]}><AlertQueue /></RoleAccess></DashboardErrorBoundary>;}
