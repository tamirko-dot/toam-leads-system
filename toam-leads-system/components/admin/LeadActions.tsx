"use client";

import { useState, useTransition } from "react";
import { changeLeadStatus, addLeadNote, assignLeadAgent, refreshDnbReport, resendLeadEmail, deleteLead, restoreLead } from "@/app/admin/leads/actions";

interface StatusOption {
  id: string;
  key: string;
  label_he: string;
  is_closed: boolean;
  requires_reason: boolean;
}

export function StatusChangeForm({ leadId, currentStatusId, statuses }: { leadId: string; currentStatusId: string; statuses: StatusOption[] }) {
  const [selectedStatusId, setSelectedStatusId] = useState(currentStatusId);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const selected = statuses.find((s) => s.id === selectedStatusId);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) {
      setError("יש להזין הערה בכל שינוי סטטוס");
      return;
    }
    setError(null);
    startTransition(async () => {
      await changeLeadStatus(leadId, selectedStatusId, note, selected?.requires_reason ? reason : undefined);
      setNote("");
      setReason("");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <select value={selectedStatusId} onChange={(e) => setSelectedStatusId(e.target.value)} className="border rounded px-2 py-1 text-sm w-full">
        {statuses.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label_he}
          </option>
        ))}
      </select>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="הערה חובה בכל שינוי סטטוס..."
        className="border rounded px-2 py-1 text-sm w-full"
        rows={2}
      />
      {selected?.requires_reason && (
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="סיבה"
          className="border rounded px-2 py-1 text-sm w-full"
        />
      )}
      {error && <p className="text-red-600 text-xs">{error}</p>}
      <button disabled={pending} type="submit" className="bg-brand-accent text-white text-sm rounded px-3 py-1">
        {pending ? "מעדכן..." : "עדכון סטטוס"}
      </button>
    </form>
  );
}

export function NoteForm({ leadId }: { leadId: string }) {
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    startTransition(async () => {
      await addLeadNote(leadId, text);
      setText("");
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <textarea value={text} onChange={(e) => setText(e.target.value)} className="border rounded px-2 py-1 text-sm w-full" rows={2} placeholder="הוספת הערה..." />
      <button disabled={pending} type="submit" className="bg-gray-700 text-white text-sm rounded px-3 py-1">
        {pending ? "שומר..." : "הוספת הערה"}
      </button>
    </form>
  );
}

export function AgentAssignSelect({ leadId, currentAgentId, agents }: { leadId: string; currentAgentId: string | null; agents: { id: string; full_name: string }[] }) {
  const [pending, startTransition] = useTransition();
  return (
    <select
      defaultValue={currentAgentId ?? ""}
      disabled={pending}
      onChange={(e) => startTransition(() => assignLeadAgent(leadId, e.target.value || null))}
      className="border rounded px-2 py-1 text-sm"
    >
      <option value="">לא משויך</option>
      {agents.map((a) => (
        <option key={a.id} value={a.id}>
          {a.full_name}
        </option>
      ))}
    </select>
  );
}

export function RefreshReportButton({ leadId }: { leadId: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function handleClick() {
    if (!window.confirm("פעולה זו כרוכה בעלות מול D&B. להמשיך?")) return;
    startTransition(async () => {
      const result = await refreshDnbReport(leadId);
      setMessage(result.success ? "הדוח עודכן בהצלחה" : "רענון הדוח נכשל");
    });
  }

  return (
    <div>
      <button onClick={handleClick} disabled={pending} className="border border-brand-accent text-brand-accent text-sm rounded px-3 py-1">
        {pending ? "מרענן..." : "רענן דוח D&B"}
      </button>
      {message && <p className="text-xs text-gray-500 mt-1">{message}</p>}
    </div>
  );
}

export function DeleteLeadButton({ leadId }: { leadId: string }) {
  const [pending, startTransition] = useTransition();

  function handleClick() {
    if (!window.confirm("למחוק את הליד הזה? הפעולה ניתנת לשחזור על ידי אדמין.")) return;
    startTransition(async () => {
      await deleteLead(leadId);
      // A full hard navigation, not router.push()/router.refresh(). Confirmed
      // via Playwright network trace: after this mutation, router.push("/admin")
      // races a stale PREFETCHED Router Cache entry (same _rsc cache-buster key
      // as the original, pre-delete visit to /admin) against router.refresh()'s
      // fresh fetch — the stale one was winning, so the deleted lead kept
      // showing for 6+ seconds regardless of revalidatePath/force-dynamic/
      // refresh(). Delete is rare enough that a full reload's UX cost is a
      // non-issue, and it sidesteps the Router Cache entirely — a hard
      // reload was the only thing that reliably showed correct data in testing.
      window.location.href = "/admin";
    });
  }

  return (
    <button onClick={handleClick} disabled={pending} className="text-red-600 text-sm underline">
      {pending ? "מוחק..." : "מחיקת ליד"}
    </button>
  );
}

export function RestoreLeadButton({ leadId }: { leadId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      onClick={() => startTransition(() => restoreLead(leadId))}
      disabled={pending}
      className="bg-brand-accent text-white text-sm rounded px-3 py-1"
    >
      {pending ? "משחזר..." : "שחזור ליד"}
    </button>
  );
}

export function ResendEmailButton({ leadId }: { leadId: string }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function handleClick() {
    startTransition(async () => {
      const result = await resendLeadEmail(leadId);
      setMessage(result.success ? "המייל נשלח שוב" : "שליחת המייל נכשלה");
    });
  }

  return (
    <div>
      <button onClick={handleClick} disabled={pending} className="border border-gray-400 text-gray-700 text-sm rounded px-3 py-1">
        {pending ? "שולח..." : "שלח שוב מייל לנציג"}
      </button>
      {message && <p className="text-xs text-gray-500 mt-1">{message}</p>}
    </div>
  );
}
