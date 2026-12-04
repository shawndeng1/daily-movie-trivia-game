"use client";
import { Table as DataTable } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { awardTier } from "@/lib/scoring";
import type { Snapshot } from "@/server/challenges";

type Row = Record<string, unknown>;
type Report = {
  role: string;
  calendar: Row[];
  preview: {
    scoringVersion: number;
    revision: number;
    rounds: Snapshot[];
  } | null;
  movies: Row[];
  actors: Row[];
  cases: Row[];
  participation: Row[];
  answers: Row[];
  scores: Row[];
  catalog: Row[];
  flags?: Row[];
  jobs?: Row[];
  errors?: Row[];
  history?: Row[];
};
function Table({ name, rows }: { name: string; rows: Row[] }) {
  return (
    <details>
      <summary>
        {name} ({rows.length})
      </summary>
      {rows.length ? (
        <DataTable>
          <thead>
            <tr>
              {Object.keys(rows[0]).map((k) => (
                <th key={k}>{k.replaceAll("_", " ")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {Object.entries(r).map(([k, v]) => (
                  <td key={k}>
                    {typeof v === "object" && v !== null
                      ? JSON.stringify(v)
                      : String(v ?? "—")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </DataTable>
      ) : (
        <p>No entries.</p>
      )}
    </details>
  );
}
const actions = {
  investigate: "Open gameplay review",
  create: "Create edition",
  replace: "Replace or refresh movie",
  publish: "Approve and publish preview",
  movie: "Correct movie",
  actor: "Correct actor and aliases",
  credit: "Correct cast credit",
  resolve: "Resolve review",
  adjust: "Set ranking adjustment",
  schedule: "Set catalog schedule",
};
type Action = keyof typeof actions;

export default function Administration() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ date, search });
  const [report, setReport] = useState<Report | null>(null);
  const [action, setAction] = useState<Action>("create");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetch(
        "/api/admin?" +
          new URLSearchParams({ day: filters.date, search: filters.search }),
        { cache: "no-store", signal },
      );
      const data = await res.json();
      if (!res.ok) {
        setReport(null);
        throw new Error(data.message ?? "Dashboard unavailable.");
      }
      setReport(data);
    },
    [filters],
  );
  useEffect(() => {
    const cancel = new AbortController();
    Promise.resolve()
      .then(() => load(cancel.signal))
      .catch((e) => {
        if (!cancel.signal.aborted) setMessage(e.message);
      });
    return () => cancel.abort();
  }, [load]);
  const field = (
    name: string,
    title: string,
    type = "text",
    min?: number,
    max?: number,
  ) => (
    <label>
      {title}
      <Input
        key={action + name}
        name={name}
        type={type}
        required
        min={min}
        max={max}
        maxLength={300}
      />
    </label>
  );
  return (
    <main className="content-page account-page ops-page">
      <Link href="/?account=1">Player account</Link>
      <h1>Editorial desk</h1>
      <p role="status">{message}</p>
      {report && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setReport(null);
              setFilters({ date, search });
            }}
          >
            <label>
              Edition date
              <Input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              Movie, performer, case or game ID
              <Input
                value={search}
                maxLength={120}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <button>Load edition and catalog</button>
          </form>
          <h2>{filters.date} preview</h2>
          {report.preview ? (
            <>
              <p>
                Revision {report.preview.revision} · Scoring version{" "}
                {report.preview.scoringVersion}
              </p>
              <ol>
                {report.preview.rounds.map((r) => (
                  <li key={r.film.id}>
                    <details>
                      <summary>
                        {r.film.title} ({r.film.year}) · ID {r.film.id}
                      </summary>
                      <ul>
                        {r.cast.map((a) => (
                          <li key={a.id}>
                            {a.name} · {a.character} ·{" "}
                            {
                              awardTier(
                                a.points,
                                report.preview!.scoringVersion,
                              ).label
                            }{" "}
                            · {a.points} points
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p>No editable draft for this date.</p>
          )}
          <Table name="Publication calendar" rows={report.calendar} />
          <Table name="Movies" rows={report.movies} />
          <Table name="Actors and aliases" rows={report.actors} />
          <h2>Editorial action</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                number = (k: string) => Number(f.get(k)),
                value = (k: string) => String(f.get(k) ?? "");
              const command: Record<string, unknown> = { action };
              if (["create", "replace", "publish"].includes(action))
                Object.assign(command, {
                  day: filters.date,
                  revision: report.preview?.revision,
                });
              for (const key of [
                "movie",
                "actor",
                "tier",
                "round",
                "previous",
                "delta",
              ])
                if (f.has(key)) command[key] = number(key);
              for (const key of ["title", "name", "caseId", "status", "game"])
                if (f.has(key)) command[key] = value(key);
              if (action === "actor")
                command.aliases = value("aliases")
                  .split("\n")
                  .map((a) => a.trim())
                  .filter(Boolean);
              if (action === "credit")
                command.character = value("character").trim() || null;
              if (action === "schedule")
                command.enabled = value("enabled") === "on";
              setBusy(true);
              try {
                const res = await fetch("/api/admin", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ reason: value("reason"), command }),
                });
                if (!res.ok)
                  throw new Error(
                    (await res.json()).message ?? "Action failed.",
                  );
                await load();
                setMessage("Action recorded.");
              } catch (e) {
                setMessage((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Action
              <select
                value={action}
                onChange={(e) => setAction(e.target.value as Action)}
              >
                {(Object.entries(actions) as [Action, string][])
                  .filter(
                    ([a]) =>
                      report.role === "administrator" ||
                      ![
                        "publish",
                        "adjust",
                        "schedule",
                        "investigate",
                      ].includes(a),
                  )
                  .map(([a, label]) => (
                    <option key={a} value={a}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            {["replace", "movie", "credit"].includes(action) &&
              field("movie", "Movie ID", "number", 1)}
            {["actor", "credit"].includes(action) &&
              field("actor", "Actor ID", "number", 1)}
            {action === "investigate" && field("game", "Flagged game ID")}
            {["replace", "investigate"].includes(action) &&
              field("round", "Round", "number", 1, 7)}
            {action === "movie" && (
              <>
                {field("title", "Movie title")}
                {field("tier", "Difficulty tier", "number", 1, 7)}
              </>
            )}
            {action === "actor" && (
              <>
                {field("name", "Performer name")}
                <label>
                  Full alias list, one per line
                  <textarea name="aliases" />
                </label>
              </>
            )}
            {action === "credit" && (
              <label>
                Credited role (leave empty to remove this credit)
                <Input name="character" maxLength={120} />
              </label>
            )}
            {["resolve", "adjust"].includes(action) &&
              field("caseId", "Review case ID")}
            {action === "resolve" && (
              <label>
                Outcome
                <select name="status">
                  <option>upheld</option>
                  <option>dismissed</option>
                </select>
              </label>
            )}
            {action === "adjust" && (
              <>
                {field("previous", "Current adjustment", "number", -7000, 7000)}
                {field(
                  "delta",
                  "New adjustment (zero restores awarded points)",
                  "number",
                  -7000,
                  7000,
                )}
              </>
            )}
            {action === "schedule" && (
              <label>
                Daily catalog import
                <select name="enabled">
                  <option value="on">Enabled</option>
                  <option value="off">Paused</option>
                </select>
              </label>
            )}
            {field("reason", "Reason for audit log")}
            <button
              disabled={
                busy ||
                (["replace", "publish"].includes(action) && !report.preview)
              }
            >
              {actions[action]}
            </button>
          </form>
          <h2>Review and operations</h2>
          {(
            [
              ["Answer disputes", report.cases],
              ["Participation", report.participation],
              ["Answer distribution", report.answers],
              ["Score distribution", report.scores],
              ["Catalog progress", report.catalog],
              ["Fast finishes for human review", report.flags],
              ["Scheduled jobs", report.jobs],
              ["Operational errors", report.errors],
              ["Administrative audit", report.history],
            ] as [string, Row[] | undefined][]
          ).map(
            ([name, rows]) =>
              rows && <Table key={name} name={name} rows={rows} />,
          )}
        </>
      )}
    </main>
  );
}
