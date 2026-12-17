"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import PlayerSelect from "@/components/ui/PlayerSelect";
import TeamChip from "@/components/ui/TeamChip";
import { formatMoney } from "@/lib/format";
import { toMatchPlayer } from "@/lib/planner/evaluatePlan";
import { checkSquadPositions } from "@/lib/planner/positionMatching";
import { sortSquadEntries } from "@/lib/planner/squadOrder";
import { isValidStartingValue, parseBoosts, parseCash, parseWhole } from "@/lib/planner/startingValues";
import { createEmptyTeam } from "@/lib/planner/teamFile";
import type { MyTeam } from "@/lib/planner/types";
import { saveMyTeam } from "@/lib/planner/useMyTeam";
import { PAGE_NAME_VARIANT } from "@/lib/players/shortName";
import { checkImageFile, MAX_IMAGES } from "@/lib/teamImport/browserImage";
import { SQUAD_SIZE, foundLabel } from "@/lib/teamImport/importTeam";
import {
  acceptRow,
  addRow,
  buildReview,
  changeRow,
  noSquadFound,
  removeRow,
  reviewState,
  STATUS_LABEL,
  type ReviewRow,
} from "@/lib/teamImport/review";
import { createImageImport, importFromText, type ImageImport } from "@/lib/teamImport/runImport";
import type { ReaderStage } from "@/lib/teamImport/screenshotReader";
import type { ImportResult } from "@/lib/teamImport/types";

import type { Player } from "@/types/player";

import StartingValueField from "../StartingValueField";
import { PLANNER_COMPLETED_ROUND, PLANNER_SEASON, plannerPlayers, plannerPlayersById, teamPlayersById } from "../plannerData";

/**
 * Import team from screenshots or pasted text. Everything runs in the
 * browser: screenshots are read on this device (the OCR files come from
 * this site's /ocr/ folder) and never uploaded, stored or logged. Nothing
 * is saved until Save; Cancel closes with nothing changed.
 */

export const PRIVACY_LINE = "Read on your device. Nothing is uploaded.";
export const LOADING_LABEL = "Loading reader, about 4 MB, first time only";
export const REPLACE_QUESTION =
  "Replace your current team? Your saved plans stay, and any trade that no longer fits is marked “Not in the squad at this round.”";

type Tab = "screenshots" | "text";

type Phase =
  | { kind: "input"; error: string | null }
  | { kind: "working"; label: string }
  | { kind: "review"; result: ImportResult }
  | { kind: "confirm"; result: ImportResult };

function stageLabel(stage: ReaderStage): string {
  if (stage.kind === "loading") {
    return stage.progress > 0 ? `${LOADING_LABEL} · ${Math.round(stage.progress * 100)}%` : LOADING_LABEL;
  }
  return `Reading screenshot ${stage.image} of ${stage.of} · ${Math.round(stage.progress * 100)}%`;
}

const button =
  "rounded-lg border border-slate-700 px-3 py-2 text-sm font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  "rounded-lg bg-violet-500 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40";

export default function ImportTeamDialog({ team, onClose }: { team: MyTeam | null; onClose: () => void }) {
  const titleId = useId();
  const [tab, setTab] = useState<Tab>("screenshots");
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "input", error: null });
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [cash, setCash] = useState<number | null>(null);
  const [readCash, setReadCash] = useState<number | null>(null);
  const [trades, setTrades] = useState<number | null>(null);
  const [boosts, setBoosts] = useState<number | null>(null);
  const running = useRef<ImageImport | null>(null);
  // A run superseded by Cancel or Start again: its result is ignored.
  const runId = useRef(0);
  const dialog = useRef<HTMLDivElement>(null);

  // Closing (or leaving the page) stops any read and frees the reader.
  useEffect(() => {
    dialog.current?.focus();
    return () => running.current?.cancel();
  }, []);

  const close = () => {
    running.current?.cancel();
    running.current = null;
    runId.current++;
    onClose();
  };

  const showResult = (result: ImportResult) => {
    setRows(buildReview(result));
    setCash(result.cash?.value ?? null);
    setReadCash(result.cash?.value ?? null);
    setTrades(null);
    setBoosts(null);
    setPhase({ kind: "review", result });
  };

  const fail = (error: unknown) =>
    setPhase({ kind: "input", error: error instanceof Error ? error.message : "Something went wrong reading that." });

  async function readScreenshots() {
    const id = ++runId.current;
    setPhase({ kind: "working", label: LOADING_LABEL });
    const job = createImageImport(plannerPlayers, (stage) => {
      if (runId.current === id) setPhase({ kind: "working", label: stageLabel(stage) });
    });
    running.current = job;
    try {
      const result = await job.run(files);
      if (runId.current === id) showResult(result);
    } catch (error) {
      if (runId.current === id) fail(error);
    } finally {
      if (running.current === job) running.current = null;
    }
  }

  async function readText() {
    const id = ++runId.current;
    setPhase({ kind: "working", label: "Matching players" });
    try {
      const result = await importFromText(text, plannerPlayers);
      if (runId.current === id) showResult(result);
    } catch (error) {
      if (runId.current === id) fail(error);
    }
  }

  const cancelRead = () => {
    running.current?.cancel();
    running.current = null;
    runId.current++;
    setPhase({ kind: "input", error: null });
  };

  function pickFiles(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (picked.length > MAX_IMAGES) {
      setFiles([]);
      setPhase({ kind: "input", error: `Choose up to ${MAX_IMAGES} screenshots.` });
      return;
    }
    const problem = picked.map(checkImageFile).find((p) => p !== null) ?? null;
    setFiles(problem ? [] : picked);
    setPhase({ kind: "input", error: problem });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          // Escape closes only before there is a review to lose, and never
          // from a field (the player search uses it to close its list).
          const inField = (e.target as HTMLElement).closest("input, select, textarea, [role=combobox], [role=listbox]");
          if (e.key === "Escape" && !e.defaultPrevented && !inField && phase.kind === "input") close();
        }}
        className="flex max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-700 bg-slate-900 text-slate-100 outline-none sm:max-h-[90vh] sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
          <h2 id={titleId} className="text-lg font-semibold">
            Import team
          </h2>
          <button type="button" className="text-sm text-slate-400 hover:text-white" onClick={close}>
            Cancel
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {(phase.kind === "input" || phase.kind === "working") && (
            <InputStep
              tab={tab}
              setTab={setTab}
              files={files}
              pickFiles={pickFiles}
              text={text}
              setText={setText}
              phase={phase}
              onReadScreenshots={readScreenshots}
              onReadText={readText}
              onCancelRead={cancelRead}
            />
          )}

          {phase.kind === "review" && (
            <ReviewStep
              result={phase.result}
              rows={rows}
              setRows={setRows}
              cash={cash}
              readCash={readCash}
              setCash={setCash}
              trades={trades}
              setTrades={setTrades}
              boosts={boosts}
              setBoosts={setBoosts}
              onStartAgain={() => {
                setFiles([]);
                setPhase({ kind: "input", error: null });
              }}
              onSave={() => {
                if (team && team.players.length > 0) setPhase({ kind: "confirm", result: phase.result });
                else {
                  save(team, rows, cash, trades, boosts);
                  close();
                }
              }}
            />
          )}

          {phase.kind === "confirm" && (
            <section role="alertdialog" aria-labelledby={`${titleId}-replace`} className="space-y-4">
              <p id={`${titleId}-replace`} className="text-base font-semibold">
                {REPLACE_QUESTION}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primary}
                  onClick={() => {
                    save(team, rows, cash, trades, boosts);
                    close();
                  }}
                >
                  Replace team
                </button>
                <button type="button" className={button} onClick={() => setPhase({ kind: "review", result: phase.result })}>
                  Back
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Saves the reviewed squad: the only place Import team writes anything. */
function save(team: MyTeam | null, rows: ReviewRow[], cash: number | null, trades: number | null, boosts: number | null) {
  const ids = [...new Set(rows.flatMap((r) => (r.playerId === null ? [] : [r.playerId])))];
  // Replacing keeps the plans (and their rookie placeholders); a new team starts empty.
  const base = team ?? createEmptyTeam(PLANNER_SEASON, PLANNER_COMPLETED_ROUND);
  saveMyTeam({
    ...base,
    players: sortSquadEntries(
      ids.map((id) => ({ id, pin: null })),
      teamPlayersById(base),
    ),
    cashInBank: cash,
    tradesRemaining: trades,
    boostsRemaining: boosts,
    asOfRound: PLANNER_COMPLETED_ROUND,
  });
}

function InputStep({
  tab,
  setTab,
  files,
  pickFiles,
  text,
  setText,
  phase,
  onReadScreenshots,
  onReadText,
  onCancelRead,
}: {
  tab: Tab;
  setTab: (tab: Tab) => void;
  files: File[];
  pickFiles: (list: FileList | null) => void;
  text: string;
  setText: (text: string) => void;
  phase: Extract<Phase, { kind: "input" | "working" }>;
  onReadScreenshots: () => void;
  onReadText: () => void;
  onCancelRead: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const textId = useId();
  const working = phase.kind === "working";
  const tabs: [Tab, string][] = [
    ["screenshots", "Screenshots"],
    ["text", "Paste text"],
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Import from" className="flex gap-1 rounded-lg bg-slate-950 p-1">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`import-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`import-panel-${key}`}
            disabled={working}
            onClick={() => setTab(key)}
            className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold ${
              tab === key ? "bg-slate-800 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "screenshots" ? (
        <div role="tabpanel" id="import-panel-screenshots" aria-labelledby="import-tab-screenshots" className="space-y-3">
          <p className="text-sm text-slate-300">
            Choose 1 to {MAX_IMAGES} screenshots of your AFL SuperCoach team. Players in more than one are counted once.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={working} onClick={() => fileInput.current?.click()}>
              Choose screenshots
            </button>
            <span className="text-sm text-slate-400">
              {files.length === 0 ? "None chosen" : `${files.length} screenshot${files.length === 1 ? "" : "s"} chosen`}
            </span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              aria-label="Choose screenshots"
              onChange={(e) => {
                pickFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          <p className="text-xs text-slate-400">{PRIVACY_LINE}</p>
          <button type="button" className={primary} disabled={working || files.length === 0} onClick={onReadScreenshots}>
            Read screenshots
          </button>
        </div>
      ) : (
        <div role="tabpanel" id="import-panel-text" aria-labelledby="import-tab-text" className="space-y-3">
          <label htmlFor={textId} className="block text-sm text-slate-300">
            Paste the squad text copied from the AFL SuperCoach team page.
          </label>
          <textarea
            id={textId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={working}
            rows={8}
            placeholder={"L. Whitfield GWS DEF $511,500\nN. Daicos COL MID $611.7k\n…"}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-sm text-white"
          />
          <p className="text-xs text-slate-400">{PRIVACY_LINE}</p>
          <button type="button" className={primary} disabled={working || text.trim() === ""} onClick={onReadText}>
            Read text
          </button>
        </div>
      )}

      {working && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
          <p role="status" className="flex-1 text-sm text-slate-200">
            {phase.label}
          </p>
          <button type="button" className={button} onClick={onCancelRead}>
            Stop
          </button>
        </div>
      )}

      {phase.kind === "input" && phase.error && (
        <p role="alert" className="text-sm text-amber-300">
          {phase.error}
        </p>
      )}
    </div>
  );
}

function ReviewStep({
  result,
  rows,
  setRows,
  cash,
  readCash,
  setCash,
  trades,
  setTrades,
  boosts,
  setBoosts,
  onStartAgain,
  onSave,
}: {
  result: ImportResult;
  rows: ReviewRow[];
  setRows: (rows: ReviewRow[]) => void;
  cash: number | null;
  readCash: number | null;
  setCash: (value: number | null) => void;
  trades: number | null;
  setTrades: (value: number | null) => void;
  boosts: number | null;
  setBoosts: (value: number | null) => void;
  onStartAgain: () => void;
  onSave: () => void;
}) {
  const valuesValid =
    isValidStartingValue("cashInBank", cash) &&
    isValidStartingValue("tradesRemaining", trades) &&
    isValidStartingValue("boostsRemaining", boosts);
  const state = reviewState(rows, valuesValid);
  const chosen = useMemo(
    () => [...new Set(rows.flatMap((r) => (r.playerId === null ? [] : [r.playerId])))].map((id) => plannerPlayersById.get(id)!).filter(Boolean),
    [rows],
  );
  const chosenIds = useMemo(() => new Set(chosen.map((p) => p.id)), [chosen]);
  const squadProblems = useMemo(
    () =>
      state.count >= SQUAD_SIZE
        ? checkSquadPositions(chosen.map((p) => toMatchPlayer(p))).problems.filter((p) => !p.startsWith("The squad has"))
        : [],
    [chosen, state.count],
  );
  const notSquad = noSquadFound(result);
  const unreadable = result.unmatched.length;

  return (
    <div className="space-y-4">
      <section role="status" className="space-y-1">
        <p className="text-lg font-semibold">{foundLabel(result)}</p>
        {notSquad ? (
          <p className="text-sm text-amber-300">That doesn&apos;t look like a squad screenshot.</p>
        ) : (
          result.found < SQUAD_SIZE && (
            <p className="text-sm text-amber-300">Add another screenshot, or add the rest on My Team.</p>
          )
        )}
        {!notSquad &&
          result.sources
            .filter((s) => !s.looksLikeSquad)
            .map((s, i) => (
              <p key={i} className="text-sm text-amber-300">
                {s.label ?? "One input"} doesn&apos;t look like a squad screenshot.
              </p>
            ))}
        {unreadable > 0 && (
          <p className="text-xs text-slate-400">
            {unreadable} more tile{unreadable === 1 ? "" : "s"} couldn&apos;t be matched to a player.
          </p>
        )}
      </section>

      {rows.length > 0 && (
        <ul aria-label="Players found" className="divide-y divide-slate-800 rounded-xl border border-slate-800">
          {rows.map((row) => (
            <ReviewRowItem
              key={row.rowId}
              row={row}
              duplicate={row.playerId !== null && state.duplicates.includes(row.playerId)}
              onAccept={() => setRows(acceptRow(rows, row.rowId))}
              onChange={(id) => setRows(changeRow(rows, row.rowId, id))}
              onRemove={() => setRows(removeRow(rows, row.rowId))}
            />
          ))}
        </ul>
      )}

      <div className="flex">
        <PlayerSelect
          idPrefix="import-add"
          label="Add a player"
          placeholder="Add a player: search by name or team"
          players={plannerPlayers}
          value={null}
          excludeIds={chosenIds}
          priceFor={(p) => p.price}
          keepOpenAfterSelect
          nameVariant={PAGE_NAME_VARIANT.myTeam}
          onSelect={(p) => setRows(addRow(rows, p.id))}
        />
      </div>

      {(state.duplicates.length > 0 || squadProblems.length > 0) && (
        <section role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">
          <ul className="list-disc space-y-1 pl-5">
            {state.duplicates.map((id) => (
              <li key={`dup-${id}`}>{plannerPlayersById.get(id)?.name ?? "A player"} is listed twice; it is saved once.</li>
            ))}
            {squadProblems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Cash, trades and boosts" className="grid gap-4 rounded-xl border border-slate-800 p-4 sm:grid-cols-3">
        <div>
          <StartingValueField label="Cash in bank ($)" money placeholder="e.g. 450,000" parse={parseCash} value={cash} onChange={setCash} />
          {readCash !== null && cash === readCash && (
            <p className="mt-1 text-xs font-semibold text-amber-300">Read from Salary Left: check this</p>
          )}
        </div>
        <StartingValueField label="Trades remaining (season)" placeholder="e.g. 30" parse={(t) => parseWhole(t)} value={trades} onChange={setTrades} />
        <StartingValueField label="Boosts remaining" placeholder="e.g. 3" parse={parseBoosts} value={boosts} onChange={setBoosts} />
      </section>

      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
        <button type="button" className={primary} disabled={!state.canSave} aria-describedby="import-save-reason" onClick={onSave}>
          Save team
        </button>
        <button type="button" className={button} onClick={onStartAgain}>
          Start again
        </button>
        <p id="import-save-reason" className="text-sm text-slate-400">
          {state.canSave ? `${state.count} of ${SQUAD_SIZE} players, ready to save.` : `To save: ${state.blockers.join(", ")}.`}
        </p>
      </footer>
    </div>
  );
}

function ReviewRowItem({
  row,
  duplicate,
  onAccept,
  onChange,
  onRemove,
}: {
  row: ReviewRow;
  duplicate: boolean;
  onAccept: () => void;
  onChange: (id: number) => void;
  onRemove: () => void;
}) {
  const [searching, setSearching] = useState(false);
  const player = row.playerId === null ? null : plannerPlayersById.get(row.playerId) ?? null;
  const name = player?.name ?? row.previous?.name ?? "Unknown player";
  const options = [row.playerId, ...row.alternatives]
    .filter((id): id is number => id !== null)
    .filter((id, i, all) => all.indexOf(id) === i)
    .map((id) => plannerPlayersById.get(id))
    .filter((p): p is Player => !!p);
  const statusText = row.status === "notInList" ? `Not in the ${PLANNER_SEASON} list` : STATUS_LABEL[row.status];
  const tone = row.resolved
    ? "bg-emerald-500/20 text-emerald-200"
    : row.status === "check"
      ? "bg-amber-500/20 text-amber-200"
      : "bg-red-500/20 text-red-200";

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5" data-status={row.status}>
      <div className="flex min-w-[12rem] flex-1 items-center gap-2.5">
        <TeamChip team={player?.team ?? row.previous?.team ?? ""} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {name}
            {duplicate && <span className="ml-1.5 text-xs font-normal text-amber-300">(listed twice)</span>}
          </p>
          <p className="text-xs text-slate-400">
            {player
              ? `${player.team || "No team"} · ${player.positions.join("/")} · ${formatMoney(player.price)}`
              : `${row.previous?.team ?? ""} · last season only`}
          </p>
        </div>
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${tone}`}>
          {statusText}
          {row.resolved && row.status !== "good" ? " · OK" : ""}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {searching ? (
          <div className="flex w-64">
            <PlayerSelect
              idPrefix={`import-${row.rowId}`}
              label={`Other player instead of ${name}`}
              placeholder="Search by name or team"
              players={plannerPlayers}
              value={null}
              autoFocus
              priceFor={(p) => p.price}
              nameVariant={PAGE_NAME_VARIANT.myTeam}
              onSelect={(p) => {
                setSearching(false);
                onChange(p.id);
              }}
            />
          </div>
        ) : (
          <select
            aria-label={`Change player for ${name}`}
            value={row.playerId ?? ""}
            onChange={(e) => {
              if (e.target.value === "other") setSearching(true);
              else if (e.target.value !== "") onChange(Number(e.target.value));
            }}
            className="max-w-[11rem] rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs"
          >
            {row.playerId === null && <option value="">Replace with…</option>}
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.team} · {formatMoney(p.price)}
              </option>
            ))}
            <option value="other">Other player…</option>
          </select>
        )}
        {!row.resolved && row.playerId !== null && (
          <button type="button" onClick={onAccept} className="rounded-lg border border-emerald-500/50 px-2.5 py-1.5 text-xs font-semibold text-emerald-200">
            Accept
          </button>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
        >
          Remove
        </button>
      </div>
    </li>
  );
}
