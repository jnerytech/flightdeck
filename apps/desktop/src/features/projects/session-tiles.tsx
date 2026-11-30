import { CornerDownLeft } from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useWand } from "@/features/assistant/index.ts";
import { WandButton, WandPanel } from "@/features/assistant/ui.ts";
import { ApprovalActions } from "@/features/permissions/ui.ts";
import {
  type HubRow,
  type HubRowState,
  hiddenTiles,
  hubRows,
  inputSummary,
  lastLines,
  pendingOf,
  pickTiles,
  TILE_LAYOUTS,
  type TileLayout,
  tileColumns,
} from "@/features/sessions/index.ts";
import { ActionButton, IconTip } from "@/shared/feedback/index.ts";
import { focusLost, useBusy } from "@/shared/hooks/index.ts";
import { composing, statusTone, uniqueKeys } from "@/shared/lib/index.ts";
import { StatusText } from "@/shared/status/index.ts";
import type { Key } from "../../i18n/index.ts";
import { type AppStore, sessionKey } from "../../lib/app-store.ts";
import { useSessionState } from "../../lib/use-store.ts";

const MOVES: Record<string, (at: number, columns: number) => number> = {
  ArrowLeft: (at) => at - 1,
  ArrowRight: (at) => at + 1,
  ArrowUp: (at, columns) => at - columns,
  ArrowDown: (at, columns) => at + columns,
};

/** A question or a plan is answered where it is shown in full, never on a tile (issue #245). */
const ANSWERED_IN_SESSION = new Set(["AskUserQuestion", "ExitPlanMode"]);

/** The request a tile waits on: what it would do, and Approve and Deny, or Open for a question. */
function TileRequest(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    pending: NonNullable<ReturnType<typeof pendingOf>>;
    /** The tile the focus goes to when the answer takes the buttons away (#5139). */
    tile: RefObject<HTMLElement | null>;
    onOpen(): void;
  }>,
) {
  const { store, hostId, pending } = props;
  const { t } = store.i18n;
  // One answer at a time: both buttons wait for it (L5).
  const { busy, run } = useBusy();
  const summary = inputSummary(pending.input);
  const box = useRef<HTMLFieldSetElement>(null);
  const { tile } = props;
  /** The focus was on a button of this box as the answer left: the box may go with the answer (#5139). */
  const hadFocus = useRef(false);
  /** That button, until the answer is settled. */
  const pressed = useRef<HTMLElement | null>(null);
  // Back from busy with the box still here (refused, failed, declined, or the host's event not in yet):
  // the buttons that turned off lost the focus, and it goes back to the one that was pressed, so Enter
  // tries again. Approve may have taken it already.
  useEffect(() => {
    if (busy) return;
    const button = pressed.current;
    pressed.current = null;
    if (button?.isConnected && focusLost()) button.focus();
  }, [busy]);
  // The answer was taken: the host resolves the request and the box leaves, and the focus with it.
  useEffect(
    () => () => {
      if (hadFocus.current && focusLost()) tile.current?.focus();
    },
    [tile],
  );
  const answer = (decision: "allow" | "deny", extra: { held?: boolean } = {}) => {
    const active = document.activeElement;
    hadFocus.current = Boolean(box.current?.contains(active));
    pressed.current = hadFocus.current ? (active as HTMLElement) : null;
    run(() => store.respondTo(hostId, pending.requestId, decision, extra));
  };
  return (
    <fieldset ref={box} aria-label={t("tiles.request")} className="session-tile-request">
      <span className="truncate" title={summary || undefined}>
        {t("tiles.asks", { tool: pending.toolName })}
        {summary && <span className="font-mono text-xs"> {summary}</span>}
      </span>
      {pending.risk === "high" && pending.riskReason && (
        <span className="text-status-error text-xs">{pending.riskReason}</span>
      )}
      {ANSWERED_IN_SESSION.has(pending.toolName) ? (
        <Button size="sm" variant="outline" onClick={props.onOpen}>
          {t("tiles.openToAnswer")}
        </Button>
      ) : (
        /* Issue #182: the same Approve and Deny as every screen, held when the risk is high. */
        <ApprovalActions
          size="sm"
          risk={pending.risk}
          pending={busy}
          onApprove={(held) => answer("allow", { held })}
          onDeny={() => answer("deny")}
        />
      )}
    </fieldset>
  );
}

/** One session: its status, last lines, the request it waits on and a small message box. */
function SessionTile(
  props: Readonly<{ store: AppStore; hostId: string; row: HubRow; onOpen(): void }>,
) {
  const { store, hostId, row } = props;
  const { t } = store.i18n;
  const sessionId = row.sessionId as string;
  useEffect(() => store.subscriptions.watchSession(hostId, sessionId), [store, hostId, sessionId]);
  const session = useSessionState(store, sessionKey(hostId, sessionId));
  const lines = lastLines(session);
  const pending = pendingOf(session);
  const status = session.status;
  const [text, setText] = useState("");
  const [refused, setRefused] = useState(false);
  const caret = useRef<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const tile = useRef<HTMLElement>(null);
  useEffect(() => {
    if (caret.current !== null) box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, []);
  // The AI wand of the message box (phase 40): it improves the text and never sends it.
  const wand = useWand(
    {
      controller: store.assistant,
      kind: "prompt",
      fieldHostId: hostId,
      ...(row.cwd ? { cwd: row.cwd } : {}),
      openSettings: () => store.router.push({ name: "settings", section: "assistant" }),
    },
    text,
    setText,
  );
  const send = () => {
    const value = text.trim();
    if (!value) return undefined;
    setText("");
    setRefused(false);
    // The send icon goes with the text: the focus stays in the box (#4908).
    box.current?.focus();
    return store.commands.sendTo(hostId, sessionId, value).then((taken) => {
      if (taken !== false) return;
      // The host did not take it (the banner says why): the text comes back, before what was typed since (#4903).
      setText((now) => (now.trim() ? `${value}\n\n${now}` : value));
      setRefused(true);
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (wand?.onKeyDown(e)) return;
    if (e.key !== "Enter" || composing(e.nativeEvent)) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const at = e.currentTarget.selectionStart;
      caret.current = at + 1;
      setText(`${text.slice(0, at)}\n${text.slice(e.currentTarget.selectionEnd)}`);
    } else if (!e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };
  return (
    <section
      ref={tile}
      aria-label={row.title}
      // The tile itself takes the keyboard focus, so Alt+arrows can move from one to the next.
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a region the keyboard moves between
      tabIndex={0} // NOSONAR: the tile is the tab stop Alt+arrows move between; a button inside would add a second stop and change the focus order
      aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
      data-slot="session-tile"
      className="session-tile"
    >
      <header className="session-tile-head">
        <Button
          variant="ghost"
          size="sm"
          className="session-tile-title"
          aria-label={t("tiles.open", { name: row.title })}
          onClick={props.onOpen}
        >
          {row.title}
        </Button>
        {status && (
          <StatusText tone={statusTone(status)}>{t(`status.${status}` as Key)}</StatusText>
        )}
      </header>
      <output aria-label={t("tiles.lines")} className="session-tile-lines">
        {lines.length > 0 ? (
          uniqueKeys(lines).map((key, at) => <span key={key}>{lines[at]}</span>)
        ) : (
          <span className="text-muted-foreground">{t("tiles.nothingYet")}</span>
        )}
      </output>
      {pending && (
        <TileRequest
          key={pending.requestId}
          store={store}
          hostId={hostId}
          pending={pending}
          tile={tile}
          onOpen={props.onOpen}
        />
      )}
      {wand && <WandPanel wand={wand} t={t} focusField={() => box.current?.focus()} />}
      {refused && (
        <p role="alert" className="text-status-error text-xs">
          {t("session.sendRefused")}
        </p>
      )}
      <div data-slot="composer-card" className="composer-card">
        {wand && <WandButton wand={wand} t={t} />}
        <Textarea
          ref={box}
          aria-label={t("tiles.message", { name: row.title })}
          aria-keyshortcuts="Enter"
          placeholder={t("tiles.placeholder")}
          title={t("session.shortcuts")}
          rows={1}
          value={text}
          className="composer-box max-h-24 min-h-9 flex-1 resize-none"
          onChange={(e) => {
            setText(e.target.value);
            setRefused(false);
          }}
          onKeyDown={onKeyDown}
        />
        {text.trim() !== "" && (
          <ActionButton
            size="icon"
            aria-label={t("tiles.send")}
            aria-keyshortcuts="Enter"
            onClick={send}
          >
            <CornerDownLeft aria-hidden="true" />
          </ActionButton>
        )}
      </div>
    </section>
  );
}

/** The grid a layout draws: boxes in rows (Auto is a box with a corner dot). */
const DRAWN: Record<TileLayout, { columns: number; rows: number }> = {
  "2": { columns: 2, rows: 1 },
  "3": { columns: 3, rows: 1 },
  "2x2": { columns: 2, rows: 2 },
  "2x3": { columns: 3, rows: 2 },
  auto: { columns: 2, rows: 2 },
};

function LayoutIcon(props: Readonly<{ layout: TileLayout }>) {
  const { columns, rows } = DRAWN[props.layout];
  const w = (16 - (columns - 1) * 2) / columns;
  const h = (12 - (rows - 1) * 2) / rows;
  return (
    <svg aria-hidden="true" viewBox="0 0 16 12" className="size-5" fill="currentColor">
      {Array.from({ length: columns * rows }, (_, i) => (
        <rect
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
          key={i}
          x={(i % columns) * (w + 2)}
          y={Math.floor(i / columns) * (h + 2)}
          width={w}
          height={h}
          rx="1"
          opacity={props.layout === "auto" && i > 0 ? 0.45 : 1}
        />
      ))}
    </svg>
  );
}

/** Sessions of one project side by side: 2, 3, 4 or 6 tiles, the ones that need you first. */
export function SessionTiles(
  props: Readonly<{
    store: AppStore;
    state: HubRowState;
    hostId: string;
    projectKey: string;
    /** The project's folder: a session keyed by its folder still belongs to it. */
    path?: string;
    onOpen(row: HubRow): void;
  }>,
) {
  const { store, hostId } = props;
  const { t } = store.i18n;
  const [layout, setLayout] = useState<TileLayout>(() => store.viewPrefs.tileLayout());
  const project = {
    hostId,
    projectKey: props.projectKey,
    ...(props.path ? { path: props.path } : {}),
  };
  const all = hubRows(props.state, t);
  const rows = pickTiles(all, project, layout);
  const hidden = hiddenTiles(all, project, layout);
  const grid = useRef<HTMLUListElement>(null);
  /** The tile that holds the focus and the keys of the grid then: a tile that leaves takes it along (#5158). */
  const held = useRef<{ key: string; keys: string[] } | null>(null);
  // After every render: while the tile is still there the grid's order is kept; once it left and the
  // focus fell to the page, the focus goes to the tile now in its place, else to the page title.
  useEffect(() => {
    const note = held.current;
    if (!note) return;
    const keys = rows.map((row) => row.key);
    if (keys.includes(note.key)) {
      note.keys = keys;
      return;
    }
    held.current = null;
    if (!focusLost()) return;
    const before = note.keys.slice(0, note.keys.indexOf(note.key)).reverse();
    const after = note.keys.slice(note.keys.indexOf(note.key) + 1);
    const next = [...after, ...before].find((key) => keys.includes(key));
    const tile =
      next === undefined
        ? null
        : grid.current?.querySelectorAll<HTMLElement>("[data-slot='session-tile']")[
            keys.indexOf(next)
          ];
    (tile ?? document.querySelector<HTMLElement>("[data-slot=page-title]"))?.focus();
  });
  if (rows.length === 0) return null;
  const columns = tileColumns(layout, rows.length);
  const tileList = () =>
    Array.from(grid.current?.querySelectorAll<HTMLElement>("[data-slot='session-tile']") ?? []);
  const tileIndex = (target: Node) => tileList().findIndex((tile) => tile.contains(target));
  const move = (e: KeyboardEvent<HTMLUListElement>) => {
    const step = MOVES[e.key];
    if (!e.altKey || !step) return;
    const tiles = tileList();
    const at = tileIndex(e.target as Node);
    if (at < 0) return;
    // The key is the grid's even at its edge: the window's Alt+←/→ (history) must not take it.
    e.preventDefault();
    tiles[step(at, columns)]?.focus();
  };
  return (
    <section aria-labelledby="tiles-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tiles-title" className="font-semibold text-base">
          {t("tiles.title")}
        </h2>
        <fieldset aria-label={t("tiles.layout")} className="tile-count">
          {TILE_LAYOUTS.map((option) => (
            <IconTip key={option} label={t(`tiles.layoutTip.${option}`)}>
              <label className="tile-count-option">
                <input
                  type="radio"
                  name="tile-layout"
                  aria-label={t(`tiles.layoutOption.${option}`)}
                  checked={layout === option}
                  onChange={() => {
                    setLayout(option);
                    store.viewPrefs.setTileLayout(option);
                  }}
                />
                <LayoutIcon layout={option} />
              </label>
            </IconTip>
          ))}
        </fieldset>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("tiles.hint")}
        {hidden > 0 && (
          <span className="ms-2 font-medium">{t("tiles.notShown", { n: hidden })}</span>
        )}
      </p>
      <ul // NOSONAR: one handler for the keys that bubble from every control of every tile; each control is already keyboard-reachable, this only adds the Alt+arrows between tiles
        ref={grid}
        aria-label={t("tiles.title")}
        className="tile-grid"
        data-columns={columns}
        onKeyDown={move}
        onFocus={(e) => {
          const at = tileIndex(e.target as Node);
          if (at >= 0)
            held.current = { key: rows[at]?.key as string, keys: rows.map((r) => r.key) };
        }}
        onBlur={(e) => {
          // The focus left on purpose (to another place, or to the page background): nothing to keep.
          // A tile that is removed is no longer in the page, and that is the case to keep.
          const target = e.target as Node;
          const away = e.relatedTarget && !grid.current?.contains(e.relatedTarget as Node);
          if (away || (!e.relatedTarget && target.isConnected)) held.current = null;
        }}
      >
        {rows.map((row) => (
          <li key={row.key} className="contents">
            <SessionTile store={store} hostId={hostId} row={row} onOpen={() => props.onOpen(row)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
