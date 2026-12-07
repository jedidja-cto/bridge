"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/bridgeDexie";

function usePendingCount(): number | undefined {
  return useLiveQuery(() => db.outbox_mutations.where("status").equals("pending").count(), [], undefined);
}

export function AppHeader() {
  const pendingCount = usePendingCount();
  const ready = pendingCount !== undefined;
  const pending = (pendingCount ?? 0) > 0;
  return <header className="app-header">
    <Link href="/" className="brand" aria-label="Bridge home"><span className="brand-mark">B</span><span>Bridge</span></Link>
    <nav className="header-nav" aria-label="Main navigation"><Link href="/diagnostics">Local check</Link></nav>
    <span className={`sync-pill ${pending ? "sync-pill-pending" : "sync-pill-synced"}`} aria-live="polite">
      <span className="sync-dot" />{!ready ? "Checking local queue…" : pending ? `${pendingCount} Offline Pending` : "Synced"}
    </span>
  </header>;
}
