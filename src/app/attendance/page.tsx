import { AttendanceErrorBoundary, AttendanceRegister } from "@/components/AttendanceRegister";

export default function AttendancePage() {
  return <AttendanceErrorBoundary><AttendanceRegister /></AttendanceErrorBoundary>;
}
