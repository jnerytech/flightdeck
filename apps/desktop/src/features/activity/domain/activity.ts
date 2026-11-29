import {
  type AppState,
  type NeedsYouState,
  needsYou,
  type PendingItem,
} from "../../../lib/app-store.ts";
import {
  groupName,
  type HubRow,
  type HubRowState,
  hubRows,
  isOver,
  sessionKey,
} from "../../sessions/index.ts";

/** The parts of the state the board is made of: its rows, the requests and what was not opened. */
export const ACTIVITY_KEYS = [
  "hostsLoaded",
  "cards",
  "externalRequests",
  "externals",
  "hosts",
  "meta",
  "personas",
  "runs",
  "vaultApprovals",
  "hub",
  "names",
  "background",
  "unread",
] as const satisfies readonly (keyof AppState)[];
export type ActivityState = NeedsYouState & HubRowState & Pick<AppState, "unread">;

/** The columns of the Activity board, in order. */
export type ActivityColumn = "needs_you" | "working" | "done" | "idle";
export const ACTIVITY_COLUMNS: readonly ActivityColumn[] = ["needs_you", "working", "done", "idle"];

/** A finished turn counts as Done for this long if it was not opened. */
export const DONE_WINDOW_MS = 2 * 60 * 60 * 1000;

export interface ActivityCard {
  column: ActivityColumn;
  row: HubRow;
  /** The repository (or folder) name of the session's project. */
  project: string;
  /** The request waiting for the person, when the session is asking and it can be answered here. */
  pending: PendingItem | null;
  /** When the session last changed, in ms. */
  changedAt: number;
}

export interface ActivityFilter {
  text: string;
  host: string;
  project: string;
  persona: string;
}

export const NO_ACTIVITY_FILTER: ActivityFilter = { text: "", host: "", project: "", persona: "" };

export interface ActivityBoardData {
  columns: Record<ActivityColumn, ActivityCard[]>;
  /** Cards that pass the filter, and all the cards of the columns on show. */
  shown: number;
  total: number;
  /** The idle sessions that pass the filter and are left out because Idle is off (#4241). */
  hiddenIdle: number;
}

/** What the board is: waiting for a first answer, or the columns. */
export type ActivityStage = "loading" | "board";

/**
 * Until the saved hosts are read, or while no host has answered yet and one is being reached, with
 * no session known, the board is not a quiet day (#4241). `known` counts every session the hosts
 * told, the ones Idle hides too. The no-host state is the shell's: Add host shows before any route.
 */
export function activityStage(
  state: { hosts: readonly { status: string }[]; hostsLoaded: boolean },
  known: number,
): ActivityStage {
  if (!state.hostsLoaded) return "loading";
  const reaching =
    state.hosts.some((host) => host.status === "connecting") &&
    !state.hosts.some((host) => host.status === "online");
  return known === 0 && reaching ? "loading" : "board";
}

/**
 * The names of the hosts the board cannot hear from: offline, refusing this app, needing an update,
 * or reconnecting while their last cards are still on show. What the board shows of them is the
 * last state read (#4721). A host reached for the first time has nothing on show: it is not named.
 */
export function offlineHostNames(state: {
  hosts: readonly { name: string; status: string; sessions: readonly unknown[] }[];
}): string[] {
  return state.hosts
    .filter(
      (host) =>
        host.status !== "online" && (host.status !== "connecting" || host.sessions.length > 0),
    )
    .map((host) => host.name);
}

/**
 * Hosts are saved and none is online or on its way: an empty board then cannot tell a quiet day
 * from a host that is not there (#4720). No saved host at all is the shell's no-host state.
 */
export function noHostReached(state: { hosts: readonly { status: string }[] }): boolean {
  return (
    state.hosts.length > 0 &&
    state.hosts.every((host) => host.status !== "online" && host.status !== "connecting")
  );
}

/** The rows the board is about: live sessions, not the history and not what was archived. */
const live = (row: HubRow) => row.origin !== "history" && !row.archived && !isOver(row.state);

const columnOf = (row: HubRow, unread: boolean, now: number, changedAt: number): ActivityColumn => {
  if (row.state === "needs_you") return "needs_you";
  if (row.state === "running") return "working";
  return unread && now - changedAt < DONE_WINDOW_MS ? "done" : "idle";
};

/**
 * Every live session of every host in its column. Done is a finished turn nobody opened in the
 * last two hours (the app's `unread`); Idle is the rest and only comes with `showIdle`. Newest
 * change first. `shown` counts the cards that pass the filter among the columns on show.
 */
export function activityBoard(
  state: ActivityState,
  now: number,
  filter: ActivityFilter,
  showIdle: boolean,
): ActivityBoardData {
  const requests = needsYou(state);
  const cards: ActivityCard[] = hubRows(state)
    .filter(live)
    .map((row) => {
      const changedAt = Date.parse(row.lastActivity) || 0;
      const unread =
        row.sessionId !== null && state.unread[sessionKey(row.hostId, row.sessionId)] === true;
      const pending =
        row.state === "needs_you"
          ? (requests.find(
              (item) =>
                item.hostId === row.hostId &&
                (item.sessionId === row.sessionId || item.sessionId === row.claudeSessionId) &&
                !item.gate &&
                !item.vault &&
                !item.waiting &&
                item.toolName !== "AskUserQuestion",
            ) ?? null)
          : null;
      return {
        column: columnOf(row, unread, now, changedAt),
        row,
        project: groupName(row.projectKey),
        pending,
        changedAt,
      };
    });
  const text = filter.text.trim().toLowerCase();
  const passes = (card: ActivityCard) =>
    (text === "" ||
      `${card.row.title}\n${card.row.hostName}\n${card.project}\n${card.row.persona?.name ?? ""}\n${card.row.summary?.request ?? ""}`
        .toLowerCase()
        .includes(text)) &&
    (!filter.host || card.row.hostName === filter.host) &&
    (!filter.project || card.project === filter.project) &&
    (!filter.persona || card.row.persona?.id === filter.persona);
  const onShow = (card: ActivityCard) => showIdle || card.column !== "idle";
  const kept = cards
    .filter((card) => onShow(card) && passes(card))
    .sort((a, b) => b.changedAt - a.changedAt);
  const columns: Record<ActivityColumn, ActivityCard[]> = {
    needs_you: [],
    working: [],
    done: [],
    idle: [],
  };
  for (const card of kept) columns[card.column].push(card);
  return {
    columns,
    shown: kept.length,
    total: cards.filter(onShow).length,
    hiddenIdle: cards.filter((card) => !onShow(card) && passes(card)).length,
  };
}

/** What the filters can pick: the hosts, projects and personas of the live sessions. */
export function activityOptions(state: HubRowState): {
  hosts: string[];
  projects: string[];
  personas: Array<{ id: string; name: string }>;
} {
  const rows = hubRows(state).filter(live);
  const unique = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));
  const personas = new Map<string, string>();
  for (const row of rows) if (row.persona) personas.set(row.persona.id, row.persona.name);
  return {
    hosts: unique(rows.map((r) => r.hostName)),
    projects: unique(rows.map((r) => groupName(r.projectKey))),
    personas: [...personas].map(([id, name]) => ({ id, name })),
  };
}

/**
 * The filter as it applies now: without the host, project or persona that no live session lists
 * (the lists only hold what exists); the same object when nothing was left out (#4508).
 */
export function clampFilter(
  filter: ActivityFilter,
  options: ReturnType<typeof activityOptions>,
): ActivityFilter {
  const host = options.hosts.includes(filter.host) ? filter.host : "";
  const project = options.projects.includes(filter.project) ? filter.project : "";
  const persona = options.personas.some((p) => p.id === filter.persona) ? filter.persona : "";
  return host === filter.host && project === filter.project && persona === filter.persona
    ? filter
    : { ...filter, host, project, persona };
}
