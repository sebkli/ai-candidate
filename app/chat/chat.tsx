"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import AccessDialog from "./access-dialog";
import { Avatar, Icon } from "./icons";
import { chatIssue, historyFor, sourceNames, type Turn } from "./messages";

const suggestions = [
  {
    title: "Technologie",
    question: "Jakie są Twoje główne technologie frontendowe?",
    icon: "code",
    tone: "bg-tint text-accent",
  },
  {
    title: "Projekty",
    question: "Co zbudowałeś na potrzeby konferencji Remitly?",
    icon: "layers",
    tone: "bg-[#21362e] text-[#99debb]",
  },
  {
    title: "Współpraca",
    question: "Jak pracowałeś z użytkownikami nietechnicznymi?",
    icon: "branch",
    tone: "bg-[#392e24] text-[#f3ba83]",
  },
] as const;

type Access =
  | { intent: "connect" }
  | { intent: "send"; question: string }
  | { intent: "retry"; turn: Turn };

export default function Chat({
  maxLength,
  historyLimit,
  modelNotice,
}: {
  maxLength: number;
  historyLimit: number;
  modelNotice: ReactNode;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [token, setToken] = useState("");
  const [access, setAccess] = useState<Access | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [waitWindow, setWaitWindow] = useState<{ seconds: number } | null>(
    null,
  );
  const [exhausted, setExhausted] = useState(false);
  const active = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const timeline = useRef<HTMLDivElement>(null);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    const area = timeline.current;
    if (area && turns.length) area.scrollTop = area.scrollHeight;
  }, [turns]);
  useEffect(() => {
    if (!waitWindow) return;
    const retryAt = Date.now() + waitWindow.seconds * 1000;
    const refresh = () => {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setCooldown(remaining);
      if (remaining === 0) setWaitWindow(null);
    };
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [waitWindow]);

  function setWait(seconds: number) {
    setWaitWindow(seconds > 0 ? { seconds } : null);
    setCooldown(seconds);
  }

  function reset() {
    timeline.current?.scrollTo({ top: 0 });
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setTurns([]);
    setDraft("");
    input.current?.focus();
  }

  async function run(turn: Turn, bearer: string) {
    if (active.current || cooldown || exhausted) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    function update(fields: Partial<Turn>) {
      if (active.current === controller)
        setTurns((current) =>
          current.map((item) =>
            item.id === turn.id ? { ...item, ...fields } : item,
          ),
        );
    }
    update({ issue: undefined });
    try {
      const response = await fetch("/api/v1/chat", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bearer}`,
        },
        body: JSON.stringify({ message: turn.message, history: turn.history }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(42000),
        ]),
      });
      const data = await response.json();
      if (active.current !== controller) return;
      if (!response.ok) {
        if (response.status === 401) setToken("");
        if (data.error === "rate_limited") {
          const seconds = Number(response.headers.get("Retry-After")) || 60;
          setWait(seconds);
        }
        if (data.error === "budget_exhausted") setExhausted(true);
        update({ issue: chatIssue(response.status, data.error) });
      } else if (
        typeof data.answer === "string" &&
        Array.isArray(data.sources) &&
        data.sources.every((id: unknown) => typeof id === "string")
      ) {
        update({ reply: { answer: data.answer, sources: data.sources } });
      } else {
        update({ issue: { text: "Serwer zwrócił nieprawidłową odpowiedź." } });
      }
    } catch {
      update({
        issue: {
          text: "Nie udało się odebrać odpowiedzi. Sprawdź połączenie.",
          action: "retry",
        },
      });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  function start(question: string, bearer = token) {
    const message = question.trim();
    if (
      !message ||
      message.length > maxLength ||
      active.current ||
      cooldown ||
      exhausted
    )
      return;
    if (!bearer) {
      setDraft(question);
      setAccess({ intent: "send", question });
      return;
    }
    const turn = {
      id: ++sequence.current,
      message,
      history: historyFor(turns, historyLimit, maxLength),
    };
    setTurns((current) => [...current, turn]);
    setDraft("");
    void run(turn, bearer);
  }

  function connect(
    bearer: string,
    budgetExhausted: boolean,
    waitSeconds: number,
  ) {
    setExhausted(budgetExhausted);
    setWait(waitSeconds);
    setToken(bearer);
    setAccess(null);
    if (budgetExhausted || waitSeconds > 0) {
      if (access?.intent === "retry") {
        const issue = chatIssue(
          429,
          budgetExhausted ? "budget_exhausted" : "rate_limited",
        );
        setTurns((current) =>
          current.map((turn) =>
            turn.id === access.turn.id ? { ...turn, issue } : turn,
          ),
        );
      }
      return;
    }
    if (access?.intent === "send") start(access.question, bearer);
    if (access?.intent === "retry") void run(access.turn, bearer);
  }

  return (
    <div className="flex h-dvh bg-canvas flex-col text-ink">
      <header className="shrink-0 border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-3 px-4 sm:h-[72px] sm:px-9">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <Avatar size={35} />
            <span className="brand-name text-[19px] font-semibold tracking-[-.05em]">
              Kandydat<span className="text-accent">.ai</span>
            </span>
          </div>
          <nav
            aria-label="Nawigacja"
            className="flex items-center gap-2 sm:gap-5"
          >
            <a
              href="/openapi.json"
              target="_blank"
              rel="noreferrer"
              aria-label="Dokumentacja API (nowa karta)"
              className="flex items-center gap-1.5 rounded-lg p-2 text-sm text-muted hover:text-ink"
            >
              <Icon name="docs" size={16} />
              <span className="hidden sm:inline">Dokumentacja API</span>
              <span className="hidden sm:block">
                <Icon name="external" size={13} />
              </span>
            </a>
            <button
              type="button"
              onClick={reset}
              aria-label="Nowa rozmowa"
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium hover:border-outline hover:bg-raised sm:px-3.5 sm:text-sm"
            >
              <Icon name="plus" size={16} />
              <span className="hidden min-[360px]:inline">Nowa rozmowa</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={timeline}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {!turns.length ? (
            <div className="mx-auto flex min-h-full w-full max-w-[836px] flex-col justify-center px-5 pb-8 pt-7 sm:px-8 sm:py-12">
              <div className="flex flex-col items-center text-center">
                <div className="avatar-stage" aria-hidden="true">
                  <div className="avatar-tile">
                    <Avatar size={73} />
                  </div>
                </div>
                <h1 className="mt-4 text-[clamp(2rem,4.6vw,3.55rem)] leading-[1.07] font-semibold tracking-[-.065em]">
                  Zapytaj kandydata<span className="text-accent">.</span>
                </h1>
                <p className="mt-3 max-w-[450px] text-[15px] leading-6 text-muted sm:text-base">
                  Sebastian Kliś, frontend developer. Zapytaj o moje projekty w
                  React, Next.js i Vue albo o współpracę z użytkownikami.
                </p>
              </div>
              <div
                className="mt-7 grid gap-2.5 sm:mt-9 sm:grid-cols-3 sm:gap-3"
                aria-label="Przykładowe pytania"
              >
                {suggestions.map((item) => (
                  <button
                    type="button"
                    key={item.title}
                    onClick={() => start(item.question)}
                    disabled={Boolean(cooldown) || exhausted}
                    className="suggestion group relative grid grid-cols-[auto_1fr_auto] items-center gap-x-3 rounded-2xl border border-line bg-surface p-3.5 text-left hover:-translate-y-0.5 hover:border-tint-line hover:bg-raised sm:flex sm:flex-col sm:items-start sm:p-[18px]"
                  >
                    <span
                      className={`inline-flex size-9 items-center justify-center rounded-[10px] ${item.tone}`}
                    >
                      <Icon name={item.icon} size={19} />
                    </span>
                    <span className="sm:mt-4">
                      <span className="block text-[13px] font-semibold leading-5 text-ink sm:text-[14px]">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-[1.5] text-muted">
                        {item.question}
                      </span>
                    </span>
                    <span className="text-muted group-hover:text-accent sm:absolute sm:right-4 sm:top-4">
                      <Icon name="external" size={16} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              className="mx-auto w-full max-w-[836px] space-y-8 px-5 py-7 sm:px-8 sm:py-10"
              role="log"
              aria-label="Historia rozmowy"
              aria-live="polite"
            >
              <h1 className="sr-only">Rozmowa z kandydatem</h1>
              {turns.map((turn, index) => (
                <article key={turn.id} className="space-y-5">
                  <div className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-tint px-4 py-3 text-[15px] leading-6 break-words">
                    <span className="sr-only">Twoje pytanie. </span>
                    {turn.message}
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-tint-line bg-tint">
                      <Avatar size={27} />
                    </span>
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="mb-1.5 text-sm font-semibold">
                        Kandydat.ai
                      </p>
                      {turn.reply ? (
                        <>
                          <p className="whitespace-pre-wrap text-[15px] leading-7 break-words">
                            {turn.reply.answer}
                          </p>
                          {turn.reply.sources.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                              <span>Źródła</span>
                              {turn.reply.sources.map((id) => (
                                <span
                                  key={id}
                                  title={id}
                                  className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1"
                                >
                                  <Icon name="tag" size={12} />
                                  {sourceNames[id] ?? id}
                                </span>
                              ))}
                            </div>
                          )}
                        </>
                      ) : turn.issue ? (
                        <div
                          role="alert"
                          className="text-sm leading-6 text-muted"
                        >
                          <p>{turn.issue.text}</p>
                          {index === turns.length - 1 && turn.issue.action && (
                            <button
                              type="button"
                              disabled={busy || cooldown > 0}
                              onClick={() => {
                                if (!token || turn.issue?.action === "login")
                                  setAccess({ intent: "retry", turn });
                                else void run(turn, token);
                              }}
                              className="mt-2 inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink hover:border-accent disabled:opacity-60"
                            >
                              <Icon
                                name={
                                  turn.issue.action === "login"
                                    ? "key"
                                    : "retry"
                                }
                                size={15}
                              />
                              {cooldown
                                ? `Poczekaj ${cooldown} s`
                                : turn.issue.action === "login"
                                  ? "Podaj token"
                                  : "Spróbuj ponownie"}
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-sm text-muted" role="status">
                          Przygotowuję odpowiedź…
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="mx-auto w-full max-w-[836px] shrink-0 px-4 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-8 sm:pb-6">
          {(exhausted || cooldown > 0) && (
            <p role="status" className="mb-2 text-sm text-muted">
              {exhausted
                ? chatIssue(429, "budget_exhausted").text
                : `Kolejne pytanie możesz wysłać za ${cooldown} s.`}
            </p>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              start(draft);
            }}
            className="composer rounded-[20px] border border-outline bg-surface p-3.5 focus-within:border-accent sm:p-4"
          >
            <label htmlFor="question" className="sr-only">
              Twoje pytanie
            </label>
            <textarea
              id="question"
              aria-describedby="chat-notice"
              ref={input}
              rows={1}
              maxLength={maxLength}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  start(draft);
                }
              }}
              placeholder="Napisz pytanie do kandydata…"
              className="field-sizing-content max-h-32 min-h-9 w-full resize-none bg-transparent px-1 py-1 text-[16px] leading-6 outline-none! placeholder:text-muted"
            />
            <div className="mt-1 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAccess({ intent: "connect" })}
                className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs text-muted hover:bg-raised hover:text-ink disabled:opacity-60"
              >
                <Icon name={token ? "check" : "key"} size={14} />
                {token ? "Połączono" : "Token dostępu"}
              </button>
              <div className="flex items-center gap-3">
                {draft.length > 0 && (
                  <span className="font-mono text-[11px] text-muted">
                    {draft.length}/{maxLength}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!draft.trim() || busy || cooldown > 0 || exhausted}
                  aria-label="Wyślij pytanie"
                  className="grid size-10 place-items-center rounded-xl bg-accent text-on-accent hover:bg-violet-200 disabled:bg-raised disabled:text-muted"
                >
                  <Icon name="send" size={20} />
                </button>
              </div>
            </div>
          </form>
          <div className="mt-2.5 flex items-center justify-between gap-3 px-1 text-[11px] text-muted sm:mt-3">
            <span id="chat-notice" className="inline-flex items-start gap-1.5">
              <span className="mt-0.5 shrink-0">
                <Icon name="lock" size={12} />
              </span>
              <span>
                {modelNotice}Czat nie udostępnia informacji poufnych ani danych
                innych osób.
              </span>
            </span>
            <span className="hidden shrink-0 sm:inline">
              Enter wysyła · Shift + Enter dodaje wiersz
            </span>
          </div>
        </div>
      </main>
      {access && (
        <AccessDialog
          connected={Boolean(token)}
          onClose={() => setAccess(null)}
          onConnect={connect}
          onDisconnect={() => {
            setToken("");
            setAccess(null);
            reset();
          }}
        />
      )}
    </div>
  );
}
