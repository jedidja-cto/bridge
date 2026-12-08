import Link from "next/link";

export default function HomePage() {
  return <main className="page-shell">
    <section className="welcome-card">
      <span className="eyebrow">School workspace</span>
      <h1>Your school day, ready offline.</h1>
      <p>Bridge keeps local changes on this device and queues them for a future sync service.</p>
      <Link className="primary-link" href="/attendance">Open daily attendance register <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/assessments">Open CASS mark logger <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/reports">Compile term reports <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/alerts">Review early warning alerts <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/principal">Open principal school health <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/sponsor">Open sponsor impact view <span aria-hidden="true">→</span></Link>
      <Link className="primary-link" href="/diagnostics">Open local storage check <span aria-hidden="true">→</span></Link>
    </section>
  </main>;
}
