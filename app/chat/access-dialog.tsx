"use client";

import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { Icon } from "./icons";

type Props = {
  connected: boolean;
  onClose: () => void;
  onConnect: (token: string, exhausted: boolean, waitSeconds: number) => void;
  onDisconnect: () => void;
};

export default function AccessDialog({
  connected,
  onClose,
  onConnect,
  onDisconnect,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const validating = useRef<AbortController | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      validating.current?.abort();
      element.close();
    };
  }, []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = value.trim();
    if (!token || validating.current) return;
    const controller = new AbortController();
    validating.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/usage", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(12000),
        ]),
      });
      if (controller.signal.aborted) return;
      if (response.ok) {
        const usage = await response.json();
        if (controller.signal.aborted) return;
        const total = usage?.total?.remaining;
        const remaining = usage?.window?.remaining;
        const seconds = usage?.window?.resets_in_seconds;
        if (
          ![total, remaining, seconds].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          )
        ) {
          setError("Serwer nie zwrócił prawidłowych limitów dostępu.");
          return;
        }
        onConnect(token, total === 0, remaining === 0 ? seconds : 0);
        return;
      }
      if (response.status === 401) {
        setError(
          "Token jest niepoprawny lub wygasł. Sprawdź go i spróbuj ponownie.",
        );
      } else {
        setError(
          "Nie udało się potwierdzić dostępu. Spróbuj ponownie za chwilę. Jeśli problem się powtórzy, skontaktuj się z administratorem.",
        );
      }
    } catch {
      if (!controller.signal.aborted)
        setError("Nie udało się połączyć z serwerem.");
    } finally {
      validating.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="access-title"
      className="access-dialog rounded-3xl border border-line bg-surface p-7 text-ink shadow-2xl sm:p-8"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Zamknij"
        className="absolute right-4 top-4 rounded-lg p-2 text-muted hover:bg-raised"
      >
        <Icon name="close" />
      </button>
      <span className="mb-5 inline-flex rounded-xl bg-tint p-3 text-accent">
        <Icon name="key" size={23} />
      </span>
      <h2 id="access-title" className="text-2xl font-semibold tracking-tight">
        Dostęp do rozmowy
      </h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        Wklej kod dostępu otrzymany od administratora. Możesz używać tego samego
        kodu do końca jego ważności.
      </p>
      <form onSubmit={submit} className="mt-6">
        <label htmlFor="access-token" className="text-sm font-medium">
          Token dostępu
        </label>
        <input
          id="access-token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          required
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
          }}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "token-error" : undefined}
          placeholder="Wklej token"
          className="mt-2 w-full rounded-xl border border-outline bg-canvas px-4 py-3 text-base text-ink placeholder:text-muted"
        />
        {error && (
          <p
            id="token-error"
            role="alert"
            className="mt-3 text-sm text-rose-300"
          >
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={!value.trim() || busy}
          className="mt-5 w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-on-accent hover:bg-violet-200 disabled:bg-raised disabled:text-muted"
        >
          {busy ? "Sprawdzam dostęp…" : "Połącz z czatem"}
        </button>
        {connected && (
          <button
            type="button"
            onClick={onDisconnect}
            className="mt-3 w-full rounded-xl p-2 text-sm text-muted hover:text-ink"
          >
            Zakończ sesję
          </button>
        )}
      </form>
    </dialog>
  );
}
