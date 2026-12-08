import { PrincipalDashboard } from "@/components/PrincipalDashboard";
import { DashboardErrorBoundary,RoleAccess } from "@/components/RoleAccess";
export default function PrincipalPage(){return <DashboardErrorBoundary><RoleAccess roles={["principal"]}><PrincipalDashboard /></RoleAccess></DashboardErrorBoundary>;}
