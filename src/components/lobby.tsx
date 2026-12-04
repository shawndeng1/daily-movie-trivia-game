"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Archive,
  BarChart3,
  Clapperboard,
  Film,
  Flame,
  Info,
  Ticket,
  Trophy,
  X,
} from "lucide-react";
import { currentVersion } from "@/lib/scoring";
import { settlementMs, type State } from "@/lib/contracts";
import { Account } from "./account";
import { Home, Rules, formatDay } from "./home";
import { Round, type Act } from "./round";
import { Results } from "./results";
import { Records, type PageView } from "./records";
import { Button } from "./ui/button";

const nav = [
  { label: "Daily challenge", Icon: Ticket },
  { label: "Statistics", Icon: BarChart3 },
  { label: "Leaderboard", Icon: Trophy },
  { label: "Archive", Icon: Archive },
] as const;
type Header = Pick<State, "day" | "next" | "number" | "now">;
export function Lobby({
  initial,
  initialAccount,
  initialView,
  practiceDay,
  oauthFailed,
}: {
  initial: Header;
  initialAccount: boolean;
  initialView?: string;
  practiceDay?: string;
  oauthFailed: boolean;
}) {
  const [state, setState] = useState<State | null>(null),
    [now, setNow] = useState(initial.now),
    [view, setView] = useState<PageView>(
      initialAccount
        ? "Account"
        : (nav.find((v) => v.label === initialView)?.label ??
            "Daily challenge"),
    );
  const [active, setActive] = useState(false),
    [recordsKey, setRecordsKey] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [period, setPeriod] = useState("daily");
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState<"credits" | "rules" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null),
    lock = useRef(false),
    clock = useRef<{ server: number; received: number } | null>(null),
    bootstrapped = useRef(false),
    attempted = useRef(""),
    retryTime = useRef(0),
    sequence = useRef(0);
  const info = state ?? initial;
  const timedRound = state?.game?.phase === "play";
  const request = useCallback(
    async (body?: object, p = "daily") => {
      const ticket = ++sequence.current;
      let sent = 0;
      const send = () => {
        sent = performance.now();
        return fetch(
          "/api/game?" +
            new URLSearchParams({
              period: p,
              view,
              page: String(page),
              ...(practiceDay ? { practice: practiceDay } : {}),
            }),
          {
            method: body ? "POST" : "GET",
            cache: "no-store",
            ...(body
              ? {
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
                }
              : {}),
          },
        );
      };
      // First visits in two tabs must agree on the browser's new cookie.
      const res =
        !body && !bootstrapped.current && navigator.locks
          ? await navigator.locks.request("cast-call-session", send)
          : await send();
      if (!res.headers.get("content-type")?.includes("application/json"))
        throw new Error(
          "The game is temporarily unavailable. Please try again.",
        );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn’t reach the game.");
      if (ticket === sequence.current) {
        bootstrapped.current = true;
        const received = performance.now();
        const handlerMs = Number(
          res.headers.get("Server-Timing")?.match(/app;dur=([\d.]+)/)?.[1],
        );
        const transit = Number.isFinite(handlerMs)
          ? Math.max(0, received - sent - handlerMs) / 2
          : 0;
        clock.current = { server: data.now + transit, received };
        setNow(clock.current.server);
        setState(data);
        setRecordsKey([view, page, p].join("/"));
        setError("");
      }
      return data as State;
    },
    [page, view, practiceDay],
  );
  const refresh = useCallback(
    () => request(undefined, period).catch((e) => setError(e.message)),
    [request, period],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const t = setInterval(
      () => {
        if (clock.current)
          setNow(
            clock.current.server + performance.now() - clock.current.received,
          );
      },
      timedRound ? 250 : 1000,
    );
    return () => clearInterval(t);
  }, [timedRound]);
  useEffect(() => {
    if (
      now >= info.next &&
      !lock.current &&
      attempted.current !== "reset" + info.day
    ) {
      attempted.current = "reset" + info.day;
      void refresh();
    }
  }, [now, info, refresh]);
  useEffect(() => {
    const resume = () => {
      if (!document.hidden && !lock.current) void refresh();
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [refresh]);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  const command = useCallback(
    async (body: {
      action: "start" | "next" | "answer" | "skip" | "timeout";
      day: string;
      round?: number;
      answer?: string;
    }) => {
      if (lock.current) return;
      lock.current = true;
      setPending(true);
      setError("");
      try {
        await request(body, period);
      } catch (e) {
        try {
          const { game } = await request(undefined, period);
          if (
            game?.day === body.day &&
            (body.action === "start" ||
              (body.action === "next"
                ? game.phase === "results" || game.round !== body.round
                : game.round === body.round && game.phase !== "play"))
          )
            return;
        } catch {
          /* The player can retry when connectivity returns. */
        }
        setError((e as Error).message);
        attempted.current = "";
        retryTime.current = performance.now() + 3000;
      } finally {
        lock.current = false;
        setPending(false);
      }
    },
    [request, period],
  );
  const game = state?.game;
  const act: Act = useCallback(
    async (action, answer) => {
      if (game)
        await command({ action, answer, day: game.day, round: game.round });
    },
    [game, command],
  );
  useEffect(() => {
    if (
      game?.phase !== "play" ||
      now < game.deadline + settlementMs ||
      lock.current ||
      performance.now() < retryTime.current
    )
      return;
    const key = game.day + "/" + game.round;
    if (attempted.current === key) return;
    attempted.current = key;
    void act("timeout");
  }, [now, game, act]);
  async function start() {
    if (!state || lock.current) return;
    if (!state.game)
      await command({ action: "start", day: practiceDay ?? state.day });
    setActive(true);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function change(v: PageView) {
    if (practiceDay) {
      window.location.assign(
        v === "Account" ? "/?account=1" : "/?view=" + encodeURIComponent(v),
      );
      return;
    }
    setPage(1);
    setView(v);
    setActive(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const inPlay = view === "Daily challenge" && active && game?.phase === "play";
  return (
    <div className={inPlay ? "site timed" : "site"}>
      {!inPlay && (
        <header className="topbar">
          <div className="header-inner">
            <button
              className="brand"
              aria-label="Cast Call home"
              onClick={() => change("Daily challenge")}
            >
              Cast Call<span className="brand-dot">.</span>
            </button>
            <nav aria-label="Main navigation">
              {nav.map(({ label, Icon }) => (
                <button
                  key={label}
                  aria-current={view === label ? "page" : undefined}
                  onClick={() => change(label)}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </nav>
            <button
              className="account-nav"
              aria-current={view === "Account" ? "page" : undefined}
              onClick={() => change("Account")}
            >
              Account
            </button>
            {Boolean(state?.streak) && (
              <span className="streak">
                <Flame size={15} />
                {state?.streak ?? 0} day streak
              </span>
            )}
          </div>
        </header>
      )}
      <main>
        {error && (
          <div className="error" role="alert">
            <span>{error}</span>
            <button
              onClick={() => {
                attempted.current = "";
                void refresh();
              }}
            >
              Retry
            </button>
          </div>
        )}
        {view === "Daily challenge" ? (
          active && game ? (
            game.phase === "results" ? (
              <Results state={state!} now={now} />
            ) : (
              <Round
                key={game.day + game.round}
                game={game}
                now={now}
                busy={pending}
                act={act}
              />
            )
          ) : practiceDay ? (
            <section className="content-page">
              <p className="kicker">ARCHIVE PRACTICE</p>
              <h1>{formatDay(practiceDay, true)}</h1>
              <p className="subtitle">
                Play the original seven films. Practice scores stay separate
                from daily standings and streaks.
              </p>
              <Button disabled={!state || pending} onClick={start}>
                {game ? "Resume practice" : "Start practice"}
              </Button>
            </section>
          ) : (
            <Home
              info={info}
              now={now}
              version={state?.scoringVersion}
              game={game ?? null}
              busy={!state || pending}
              onPlay={start}
            />
          )
        ) : recordsKey !== [view, page, period].join("/") &&
          view !== "Account" ? (
          <p role="status">Loading your records…</p>
        ) : view === "Account" && state ? (
          <Account
            key={state.account?.email ?? "guest"}
            state={state}
            refresh={() => request()}
            oauthFailed={oauthFailed}
          />
        ) : state ? (
          <Records
            view={view}
            state={state}
            period={period}
            page={page}
            setPage={setPage}
            setPeriod={(p) => {
              setPage(1);
              setPeriod(p);
            }}
            onPlay={() => change("Daily challenge")}
          />
        ) : (
          <p role="status">Loading your records…</p>
        )}
      </main>
      {!inPlay && (
        <footer>
          <div>
            <span className="footer-brand">
              <Clapperboard size={16} /> Cast Call
            </span>
            <i />
            Daily movie trivia
          </div>
          <div>
            <Link href="/privacy">Privacy</Link>{" "}
            <Link href="/terms">Terms</Link>{" "}
            <Link href="/contact">Contact</Link>
            <button onClick={() => setModal("rules")}>Game rules</button>
            <button onClick={() => setModal("credits")}>
              Credits <Info size={13} />
            </button>
          </div>
        </footer>
      )}
      <dialog
        aria-label={modal === "rules" ? "Game rules" : "Credits"}
        ref={dialog}
        onCancel={() => setModal(null)}
        onClose={() => setModal(null)}
      >
        <button
          aria-label="Close dialog"
          className="dialog-close"
          onClick={() => setModal(null)}
        >
          <X size={20} />
        </button>
        {modal === "rules" ? (
          <>
            <Rules version={state?.scoringVersion ?? currentVersion} />
            <p>
              One official game per guest or account each UTC day. Skipped,
              incorrect and late answers score zero. You can pause between
              rounds.
            </p>
            <Button onClick={() => setModal(null)}>Got it</Button>
          </>
        ) : (
          <>
            <div className="kicker">
              <Film size={18} /> CAST CALL
            </div>
            <h2>Credits</h2>
            <p>
              Original cinema artwork created for Cast Call. Film credits are
              stored on the game server.
            </p>
            <a
              href="https://www.themoviedb.org/"
              target="_blank"
              rel="noreferrer"
            >
              <Image
                width={100}
                height={13}
                unoptimized
                className="tmdb-logo"
                src="/art/tmdb.svg"
                alt="The Movie Database"
              />
            </a>
            <p>
              This product uses the TMDB API but is not endorsed or certified by
              TMDB.
            </p>
          </>
        )}
      </dialog>
    </div>
  );
}
