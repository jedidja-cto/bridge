"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/bridgeDexie";
import { useEffect, useState } from "react";
import { syncNow } from "@/lib/sync/client";
import { findBridgeSession, type BridgeRole } from "@/lib/roles/session";

function usePendingCount(): number | undefined {
  return useLiveQuery(() => db.outbox_mutations.where("status").equals("pending").count(), [], undefined);
}

export function AppHeader() {
  const [notice, setNotice] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [role, setRole] = useState<BridgeRole | null>(null);
  useEffect(() => {
    setRole(findBridgeSession(window.localStorage)?.role ?? null);
    const online = () => { void syncNow().catch(() => undefined); };
    const focus = () => { if (document.visibilityState === "visible") online(); };
    const conflicts = (event: Event) => {
      const count = (event as CustomEvent<unknown[]>).detail?.length ?? 0;
      setNotice(`${count} sync conflict${count === 1 ? "" : "s"} need review.`);
    };
    const workerMessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === "bridge:sync-request") void syncNow().catch(() => undefined);
    };
    window.addEventListener("online", online);
    window.addEventListener("focus", focus);
    window.addEventListener("bridge:sync-conflicts", conflicts);
    navigator.serviceWorker?.addEventListener("message", workerMessage);
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
    online();
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("focus", focus);
      window.removeEventListener("bridge:sync-conflicts", conflicts);
      navigator.serviceWorker?.removeEventListener("message", workerMessage);
    };
  }, []);
  const pendingCount = usePendingCount();
  const ready = pendingCount !== undefined;
  const pending = (pendingCount ?? 0) > 0;
  return <header className="app-header">
    <Link href="/" className="brand" aria-label="Bridge home"><span className="brand-mark">B</span><span>Bridge</span></Link>
    <nav className="header-nav" aria-label="Main navigation"><Link href="/attendance">Attendance</Link><Link href="/assessments">Assessments</Link><Link href="/reports">Reports</Link>{(role === "teacher" || role === "principal") && <Link href="/alerts">Alerts</Link>}{role === "principal" && <Link href="/principal">Principal</Link>}{role === "sponsor_admin" && <Link href="/sponsor">Sponsor</Link>}<Link href="/diagnostics">Local check</Link></nav>
    <button className={`sync-pill ${pending ? "sync-pill-pending" : "sync-pill-synced"}`} aria-live="polite" onClick={() => { setSyncing(true); void syncNow().catch(() => undefined).finally(() => setSyncing(false)); }} disabled={syncing}>
      <span className="sync-dot" />{syncing ? "Syncing…" : notice || (!ready ? "Checking local queue…" : pending ? `${pendingCount} Offline Pending · Sync Now` : "Synced · Sync Now")}
    </button>
  </header>;
}
