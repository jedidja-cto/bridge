import { LocalStorageCheck } from "@/components/LocalStorageCheck";

export default function DiagnosticsPage() {
  return <main className="page-shell">
    <div className="page-heading"><span className="eyebrow">Device only</span><h1>Local storage check</h1><p>Queue a sample school record. It stays in IndexedDB; this check makes no network requests.</p></div>
    <LocalStorageCheck />
  </main>;
}
