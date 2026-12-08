"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/bridgeDexie";
import { downloadEmergencyBackup } from "@/lib/db/backup";
import { localMutations, LocalStorageQuotaError } from "@/lib/db/mutationInterceptor";

export function LocalStorageCheck() {
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const pendingCount = useLiveQuery(() => db.outbox_mutations.where("status").equals("pending").count(), [], 0) ?? 0;
  const latestSchool = useLiveQuery(() => db.entities.where("table_name").equals("schools").reverse().first(), [], undefined);

  async function queueExample() {
    setWorking(true);
    setMessage("");
    try {
      const record = await localMutations.create("schools", { name: `Offline demo ${new Date().toLocaleTimeString()}`, region: "Local demo" });
      setMessage(`Saved ${record.id} to this device.`);
    } catch (error) {
      setMessage(error instanceof LocalStorageQuotaError ? error.message : "Could not save the local record.");
    } finally {
      setWorking(false);
    }
  }

  async function downloadBackup() {
    await downloadEmergencyBackup();
  }

  return <section className="diagnostic-card" aria-labelledby="local-check-title">
    <div className="card-topline"><span className="status-icon">↻</span><span>IndexedDB · Local only</span></div>
    <h2 id="local-check-title">Verify offline queue</h2>
    <p>This creates a mock school row and its outbox entry in one IndexedDB transaction. No server is contacted.</p>
    <dl className="check-stats">
      <div><dt>Pending mutations</dt><dd className={pendingCount ? "text-orange" : "text-green"}>{pendingCount}</dd></div>
      <div><dt>Latest local school</dt><dd>{latestSchool?.name ? String(latestSchool.name) : "None yet"}</dd></div>
    </dl>
    <div className="button-row">
      <button className="button-primary" onClick={queueExample} disabled={working}>{working ? "Saving…" : "Queue mock offline change"}</button>
      <button className="button-secondary" onClick={downloadBackup}>Export emergency backup</button>
    </div>
    <p className="feedback" role="status">{message}</p>
  </section>;
}
