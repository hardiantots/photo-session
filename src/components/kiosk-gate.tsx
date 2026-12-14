"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

export default function KioskGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "locked" | "open">("checking");
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/kiosk/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((result: { authenticated?: boolean }) => {
        if (!cancelled) setState(result.authenticated ? "open" : "locked");
      })
      .catch(() => {
        if (!cancelled) {
          setState("locked");
          setMessage("Tidak dapat memeriksa sesi kiosk. Periksa koneksi internet.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/kiosk/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const result: { error?: string } = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Gagal masuk.");
      setState("open");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal masuk.");
    } finally {
      setPin("");
      setBusy(false);
    }
  }

  if (state === "open") return <>{children}</>;
  if (state === "checking") return <p role="status">Memeriksa sesi kiosk…</p>;

  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12, maxWidth: 320 }}>
      <label htmlFor="kiosk-pin">PIN operator kiosk</label>
      <input
        id="kiosk-pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        value={pin}
        onChange={(event) => setPin(event.target.value)}
        style={{ padding: 12, fontSize: 18 }}
      />
      <button className="button button-primary" type="submit" disabled={busy || pin.length === 0}>
        {busy ? "Memeriksa…" : "Buka kiosk"}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
