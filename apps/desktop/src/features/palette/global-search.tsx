import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { pendingText, pendingWhere } from "@/features/needs-you/index.ts";
import { basename, composing } from "@/shared/lib/index.ts";
import type { T } from "../../i18n/index.ts";
import { type AppState, type AppStore, needsYou, type PendingItem } from "../../lib/app-store.ts";
import { anyHostHas } from "../../lib/version.ts";
import type { GlobalHit } from "../history/index.ts";
import {
  type PaletteItem,
  type PaletteScope,
  type PaletteSection,
  type PaletteTarget,
  paletteScope,
  paletteSections,
} from "./domain/palette.ts";
import { staysOnScreen } from "./domain/palette-route.ts";
import { PaletteScopeChips, PaletteSectionView } from "./palette-section.tsx";

/** Characters of context kept before the first match: the line is one row, and a narrow window shows about 40. */
const LEAD_KEPT = 24;

/** The snippet from a little before its first match, so the match is never behind the line's end. */
function fromMatch(text: string): string {
  const first = text.indexOf("«");
  if (first <= LEAD_KEPT) return text;
  const cut = first - LEAD_KEPT;
  const space = text.indexOf(" ", cut);
  return `…${text.slice(space >= 0 && space < first ? space + 1 : cut)}`;
}

/** Renders a daemon snippet, where every match comes wrapped in `«` and `»`. */
function Snippet({ text }: Readonly<{ text: string }>) {
  const parts = fromMatch(text).split(/[«»]/);
  // A part's position in the text is its key (parts are immutable and ordered).
  let at = 0;
  return (
    <span className="text-sm">
      {/* Odd parts sit between the markers. */}
      {parts.map((part, i) => {
        const key = at;
        at += part.length + 1;
        return i % 2 === 1 ? (
          <mark key={key} className="rounded bg-status-needs-you/30 px-0.5 text-foreground">
            {part}
          </mark>
        ) : (
          <span key={key}>{part}</span>
        );
      })}
    </span>
  );
}

/** Rows a section shows before its "more" button, and how many each press adds. */
const SECTION_CAP = 8;
const SECTION_MORE = 20;

/** One place the arrows stop at: a row, the "more" button of a section, or a history hit. */
type Stop =
  | { id: string; kind: "item"; item: PaletteItem }
  | { id: string; kind: "more"; section: PaletteSection }
  | { id: string; kind: "hit"; hit: GlobalHit };

const hitStopId = (hit: GlobalHit) => `hit:${hit.hostId}/${hit.claudeSessionId}/${hit.uuid}`;

/** How many rows of a section show: all when it is uncapped, else what its "more" button has added. */
const capFor = (section: PaletteSection, limits: Record<string, number>) =>
  section.uncapped ? section.items.length : (limits[section.title] ?? SECTION_CAP);

/** The rows a section shows; the actions list shows them all. */
const shownRows = (section: PaletteSection, limits: Record<string, number>, actions: boolean) =>
  actions ? section.items : section.items.slice(0, capFor(section, limits));

/** The rows a section keeps behind its "more" button. */
const hiddenRows = (section: PaletteSection, limits: Record<string, number>, actions: boolean) =>
  actions ? 0 : Math.max(0, section.items.length - capFor(section, limits));

/** The arrows' walk: each section's rows and its "more" button, then the history hits. */
function walkOf(
  sections: PaletteSection[],
  shown: (section: PaletteSection) => PaletteItem[],
  hiddenOf: (section: PaletteSection) => number,
  hits: GlobalHit[],
): Stop[] {
  return [
    ...sections.flatMap((section, i): Stop[] => [
      ...shown(section).map((item): Stop => ({ id: `${i}:${item.id}`, kind: "item", item })),
      ...(hiddenOf(section) > 0
        ? [{ id: `more:${section.title}`, kind: "more" as const, section }]
        : []),
    ]),
    ...hits.map((hit): Stop => ({ id: hitStopId(hit), kind: "hit", hit })),
  ];
}

/**
 * What a screen reader hears as the list changes, and what a sighted person reads when it holds
 * nothing: how many rows and history hits match (the rows behind a "more" button count); that the
 * text matches nothing and Enter searches the history; that the history search for this very text
 * found nothing; that the hosts that answered found nothing while others stayed silent; or that no
 * host answered it. A search
 * for other text is not this text's answer, so it only adds its hits to the count.
 */
function statusOf(
  t: T,
  o: {
    query: string;
    search: AppState["search"];
    inActions: boolean;
    count: number;
    /** How many hosts are online and not silent: the ones the search can have heard from. */
    answering: number;
  },
) {
  const { query, search } = o;
  const hitCount = search?.hits.length ?? 0;
  const typed = query.trim() !== "" && !o.inActions;
  const current = search !== null && search.query.trim() === query.trim();
  const searching = current && search.waiting.length > 0;
  const noMatch = typed && o.count + hitCount === 0 && !current;
  // The search for this text ended and every host it asked stayed silent: it did not run.
  const noAnswer =
    typed &&
    current &&
    !searching &&
    hitCount === 0 &&
    search.silent.length > 0 &&
    o.answering === 0;
  // Every host that did not answer refused the search: it was heard, and said no (#4683).
  const allRefused = noAnswer && search.silent.every((id) => (search.refused ?? []).includes(id));
  const historyNone =
    typed && current && !searching && hitCount === 0 && search.silent.length === 0;
  // Some hosts answered with nothing and others stayed silent, and no row matches either (#4591).
  const historyPartial =
    typed &&
    current &&
    !searching &&
    o.count + hitCount === 0 &&
    search.silent.length > 0 &&
    o.answering > 0;
  let status = "";
  if (historyNone) status = t("searchUi.historyNone", { query: query.trim() });
  else if (allRefused) status = t("searchUi.allRefused", { query: query.trim() });
  else if (noAnswer) status = t("searchUi.noAnswer", { query: query.trim() });
  else if (historyPartial) status = t("searchUi.historyPartial", { query: query.trim() });
  else if (noMatch) status = t("searchUi.noMatch", { query: query.trim() });
  else if (typed && !searching) status = t("searchUi.found", { n: o.count + hitCount });
  return { status, shown: noMatch || historyNone || noAnswer || historyPartial };
}

/** The chips of the scope the list is narrowed to: the host, and its project. */
function chipsOf(
  scope: PaletteScope,
  state: AppState,
  t: T,
  nameOf: (hostId: string) => string,
): { key: string; kind: string; name: string }[] {
  if (!scope.hostId) return [];
  const chips = [{ key: "host", kind: t("palette.filterHost"), name: nameOf(scope.hostId) }];
  if (scope.projectId) {
    const project = state.projects[scope.hostId]?.find((p) => p.id === scope.projectId);
    chips.push({
      key: "project",
      kind: t("palette.filterProject"),
      name: project?.name ?? scope.projectId,
    });
  }
  return chips;
}

/**
 * The window is not modal: Esc with the focus on the page behind, or a click there, leaves too.
 * Returns what takes the listeners off.
 */
function leavesOnOutside(
  dialog: { current: HTMLDialogElement | null },
  dismissing: { current: () => void },
): () => void {
  const outside = (e: Event) => {
    if (!dialog.current?.contains(e.target as Node)) dismissing.current();
  };
  const onEscape = (e: globalThis.KeyboardEvent) => {
    if (e.key === "Escape" && !composing(e)) outside(e);
  };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("keydown", onEscape);
  return () => {
    document.removeEventListener("pointerdown", outside);
    document.removeEventListener("keydown", onEscape);
  };
}

/** What the palette's keys need of it: where the cursor is and what each key may do. */
interface KeyContext {
  chosen: Stop | undefined;
  cursor: number;
  stopCount: number;
  emptyQuery: boolean;
  inActions: boolean;
  recent: PaletteItem[];
  hasChips: boolean;
  choose(item: PaletteItem): void;
  activate(stop: Stop): void;
  toggleActions(chosen: PaletteItem | undefined): void;
  back(): void;
  setCursor(at: number): void;
}

/** Tab: into the chosen entry's actions, unless it goes on to the scope chips. */
function onTab(e: KeyboardEvent<HTMLInputElement>, k: KeyContext) {
  // With nothing chosen, Tab goes on to the scope chips (the rows are out of the tab order).
  const leaves = k.chosen?.kind !== "item" && !k.inActions && !e.shiftKey && k.hasChips;
  if (leaves) return;
  e.preventDefault();
  k.toggleActions(k.chosen?.kind === "item" ? k.chosen.item : undefined);
}

/** The keys of the text field: Alt+1…6, the arrows, Enter, Tab and Esc inside the actions. */
function handleKey(e: KeyboardEvent<HTMLInputElement>, k: KeyContext) {
  if (composing(e.nativeEvent)) {
    // The Enter that commits a composition must not also submit the form around the field.
    if (e.key === "Enter") e.preventDefault();
    return;
  }
  const alt = /^[1-6]$/.test(e.key) && e.altKey && k.emptyQuery && !k.inActions;
  if (alt) {
    // Alt+1…6 open the recent entries; nowhere outside the palette do they mean anything.
    e.preventDefault();
    const recent = k.recent[Number(e.key) - 1];
    if (recent) k.choose(recent);
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const step = e.key === "ArrowDown" ? 1 : -1;
    k.setCursor(Math.max(-1, Math.min(k.stopCount - 1, k.cursor + step)));
  } else if (e.key === "Enter" && k.chosen) {
    // With nothing chosen, Enter submits the form: the history search.
    e.preventDefault();
    k.activate(k.chosen);
  } else if (e.key === "Tab") {
    onTab(e, k);
  } else if (e.key === "Escape" && k.inActions) {
    // Back to the list; the dialog only closes from there.
    e.stopPropagation();
    k.back();
  }
}

/** The history search: the hosts still answering or silent, and the hits found, merged by date. */
function HistoryHits(
  props: Readonly<{
    search: NonNullable<AppState["search"]>;
    uid: string;
    t: T;
    name(hostId: string): string;
    formatDateTime(iso: string): string;
    domId(stopId: string): string;
    selectedId: string | undefined;
    onOpenHit(hit: GlobalHit): void;
  }>,
) {
  const { search, uid, t } = props;
  return (
    <section className="flex flex-col gap-1">
      <h3 className="px-2 font-medium text-muted-foreground text-xs">{t("searchUi.history")}</h3>
      <output className="flex flex-col wrap-anywhere px-2 text-muted-foreground text-xs">
        {search.waiting.map((id) => (
          <span key={id}>{t("searchUi.searching", { host: props.name(id) })}</span>
        ))}
        {search.silent.map((id) => (
          <span key={id}>
            {t(search.refused?.includes(id) ? "searchUi.refused" : "searchUi.silent", {
              host: props.name(id),
            })}
          </span>
        ))}
      </output>
      {search.hits.length > 0 && (
        <div
          id={`${uid}-hits`}
          role="listbox"
          aria-label={t("searchUi.results")}
          className="flex flex-col"
        >
          {search.hits.map((hit) => {
            // A hit with no readable date has no last part, so the line ends at the folder.
            const when = props.formatDateTime(hit.ts ?? "");
            const where = [hit.hostName, basename(hit.cwd), when].filter(Boolean).join(" · ");
            const whereFull = [hit.hostName, hit.cwd, when].filter(Boolean).join(" · ");
            const stopId = hitStopId(hit);
            return (
              <button
                type="button"
                key={stopId}
                id={props.domId(stopId)}
                role="option"
                tabIndex={-1}
                aria-selected={props.selectedId === stopId}
                className="palette-row flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left"
                onClick={() => props.onOpenHit(hit)}
              >
                {/* A long title or path ends in an ellipsis; the whole text is in the tooltip. */}
                <span
                  title={whereFull}
                  className="truncate text-muted-foreground text-xs tabular-nums"
                >
                  {where}
                </span>
                <span title={hit.snippet.replaceAll(/[«»]/g, "")} className="truncate">
                  <Snippet text={hit.snippet} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * The Ctrl+K palette: live sessions, cards, projects, hosts and actions filtered as you type, then
 * the history search across every host (Enter with nothing chosen), merged by date as each host
 * answers. Arrows choose (a row, a "more" button or a history hit), Enter opens it, Tab shows the
 * chosen entry's actions, or, with nothing chosen, goes on to the scope chips. The focus stays in
 * the text field: the input is a combobox over the lists and names the chosen entry.
 */
export function GlobalSearch(
  props: Readonly<{
    state: AppState;
    store: AppStore;
    /** The app has a Custos screen: "Ir para Custos" for hosts that announce `costs`. */
    costs: boolean;
    onSearch(query: string): void;
    onClose(): void;
    onOpenHit(hit: GlobalHit): void;
    onGo(target: PaletteTarget): void;
  }>,
) {
  const t = props.store.i18n.t;
  const uid = useId();
  const { search, hosts } = props.state;
  const { store } = props;
  const [query, setQuery] = useState(search?.query ?? "");
  /** The chosen entry, by id: a list that updates under the cursor keeps the same item chosen. */
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The entry whose actions are shown (after Tab). */
  const [actionsOf, setActionsOf] = useState<PaletteItem | null>(null);
  /** Where the person is narrows the list; the chips undo it, and closing the palette forgets it. */
  const [scope, setScope] = useState<PaletteScope>(() =>
    paletteScope(props.store.router.current, props.state),
  );
  /** The recent entries as they were when the palette opened: rows do not move under the cursor. */
  const frozen = useRef<string[] | null>(null);
  /** How many rows of each section show. */
  const [limits, setLimits] = useState<Record<string, number>>({});
  const name = (id: string) => hosts.find((h) => h.id === id)?.name ?? id;
  const costs = props.costs && anyHostHas(hosts, "costs");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** What had the focus when the palette opened: Esc and a click outside give it back. */
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  /** Leaves without choosing anything: the focus goes back to where the person was. */
  const dismiss = () => {
    opener?.focus();
    props.onClose();
  };
  const dismissing = useRef(dismiss);
  dismissing.current = dismiss;

  /** The online hosts whose projects or boards the palette's read could not get (#4604); empty until the read is done. */
  const [unread, setUnread] = useState<string[]>([]);
  /** The hosts that cannot be read at all (#5179): the lists below hold only the online ones. */
  const notConnected = hosts.filter((h) => h.status !== "online");
  useEffect(() => {
    let current = true;
    void store.palette.loadAndReport().then((result) => {
      if (current) setUnread(result.unread);
    });
    return () => {
      current = false;
    };
  }, [store]);

  useEffect(() => {
    inputRef.current?.focus();
    return leavesOnOutside(dialogRef, dismissing);
  }, []);

  const sections: PaletteSection[] = actionsOf
    ? [
        {
          title: store.i18n.t("palette.actionsOf", { label: actionsOf.label }),
          items: actionsOf.actions.map((action, i) => ({
            id: `action:${i}`,
            label: action.label,
            detail: "",
            target: action.target,
            actions: [],
          })),
        },
      ]
    : paletteSections(props.state, query, {
        costs,
        t: store.i18n.t,
        globalSnippets: store.snippets.global.list(),
        recents: frozen.current ?? store.palette.recents(),
        keepRecentOrder: frozen.current !== null,
        ...oldestOf(needsYou(props.state, store.i18n.t), store.i18n.t),
        modeSwitch: modeSwitch(store),
        views: store.sessionViews.available(),
        scope,
      });
  if (frozen.current === null && !actionsOf) {
    frozen.current = sections.find((section) => section.recent)?.items.map((i) => i.id) ?? [];
  }
  const capOf = (section: PaletteSection) => capFor(section, limits);
  const shown = (section: PaletteSection) => shownRows(section, limits, actionsOf !== null);
  const hiddenOf = (section: PaletteSection) => hiddenRows(section, limits, actionsOf !== null);
  /** A row's place in the walk: an entry can sit in two sections (Recent and Sessions), so the section is part of it. */
  const itemStop = (section: number, id: string) => `${section}:${id}`;
  const recentItems = sections.find((section) => section.recent)?.items ?? [];
  const stops = walkOf(sections, shown, hiddenOf, actionsOf ? [] : (search?.hits ?? []));
  /** Where the chosen entry is in the walk; -1 is the text field (or an entry that left). */
  const cursor = stops.findIndex((stop) => stop.id === activeId);
  const setCursor = (at: number) => setActiveId(stops[at]?.id ?? null);
  /** The DOM id of a stop, which the input names in `aria-activedescendant`. */
  const domId = (stopId: string) => `${uid}-${stops.findIndex((stop) => stop.id === stopId)}`;
  const activeDomId = cursor >= 0 ? domId(stops[cursor]?.id ?? "") : undefined;
  const listIds = [
    ...sections.map((_, i) => `${uid}-list-${i}`),
    ...(search && search.hits.length > 0 && !actionsOf ? [`${uid}-hits`] : []),
  ];
  useEffect(() => {
    // The window scrolls: a chosen entry further down comes into view.
    if (activeDomId) document.getElementById(activeDomId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeDomId]);
  const back = () => {
    setActionsOf(null);
    setActiveId(null);
  };
  // Every row that matches, not only the ones on screen: a section keeps some behind "more".
  const rowCount = sections.reduce((n, section) => n + section.items.length, 0);
  const { status, shown: statusShown } = statusOf(t, {
    query,
    search,
    inActions: actionsOf !== null,
    count: rowCount,
    answering: hosts.filter((h) => h.status === "online" && !search?.silent.includes(h.id)).length,
  });

  /** Opens an entry and remembers it for the Recent section (an action of the Tab list is not one). */
  const choose = (item: PaletteItem) => {
    if (!actionsOf) store.palette.recordUse(item.id);
    // A choice that opens nothing leaves the focus on the page body once the palette is gone (#4648).
    if (staysOnScreen(item.target)) opener?.focus();
    props.onGo(item.target);
  };

  /** More rows of a section show (a click on its button, or Enter on it). */
  const expand = (section: PaletteSection) =>
    setLimits((before) => ({ ...before, [section.title]: capOf(section) + SECTION_MORE }));

  /** Enter on a stop: opens a row or a hit, or shows more rows and keeps the walk at the first new one. */
  const activate = (stop: Stop) => {
    if (stop.kind === "item") choose(stop.item);
    else if (stop.kind === "hit") props.onOpenHit(stop.hit);
    else {
      const next = stop.section.items[capOf(stop.section)];
      setActiveId(next ? itemStop(sections.indexOf(stop.section), next.id) : null);
      expand(stop.section);
    }
  };

  /** Tab: into the chosen entry's actions, or back from them to the list. */
  const toggleActions = (chosen: PaletteItem | undefined) => {
    if (actionsOf) back();
    else if (chosen && chosen.actions.length > 0) {
      setActionsOf(chosen);
      // The actions are their own list: its first one is chosen.
      setActiveId(itemStop(0, "action:0"));
    }
  };

  const chips = chipsOf(scope, props.state, t, name);
  /** The pressed chip leaves the page with its scope: the focus goes to the search box, where the person goes on typing (#4952). */
  const changeScope = (next: (before: PaletteScope) => PaletteScope) => {
    inputRef.current?.focus();
    setScope(next);
  };
  const removeChip = (key: string) =>
    changeScope((before) =>
      key === "host" ? { hostId: null, projectId: null } : { ...before, projectId: null },
    );
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) =>
    handleKey(e, {
      chosen: stops[cursor],
      cursor,
      stopCount: stops.length,
      emptyQuery: query.trim() === "",
      inActions: actionsOf !== null,
      recent: recentItems,
      hasChips: chips.length > 0,
      choose,
      activate,
      toggleActions,
      back,
      setCursor,
    });

  return (
    <dialog
      open
      ref={dialogRef}
      className="fixed top-20 left-1/2 z-50 m-0 flex max-h-[70vh] w-[min(40rem,92vw)] -translate-x-1/2 flex-col gap-3 overflow-y-auto overflow-x-hidden rounded-xl border bg-popover p-3 text-popover-foreground shadow-lg"
      aria-label={t("searchUi.label")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !composing(e.nativeEvent)) dismiss();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          props.onSearch(query);
        }}
      >
        <Input
          ref={inputRef}
          role="combobox"
          aria-expanded={stops.length > 0}
          aria-autocomplete="list"
          aria-controls={listIds.length > 0 ? listIds.join(" ") : undefined}
          aria-activedescendant={activeDomId}
          aria-label={t("searchUi.input")}
          aria-describedby={`${uid}-hint`}
          placeholder={t("searchUi.placeholder")}
          value={query}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setQuery(e.target.value);
            back();
          }}
        />
        <small id={`${uid}-hint`} className="text-muted-foreground text-xs">
          {t("searchUi.hint")}
        </small>
      </form>
      <output
        data-slot="palette-status"
        className={statusShown ? "wrap-anywhere text-muted-foreground text-sm" : "sr-only"}
      >
        {status}
      </output>
      {/* Always in the page, even when empty (sr-only: out of sight, no room, still in the tree): a line that appears already filled is often not announced (#5341). */}
      <HostLine
        text={
          unread.length > 0 && query.trim() !== "" && actionsOf === null
            ? t("searchUi.unread", {
                hosts: hosts
                  .filter((h) => unread.includes(h.id))
                  .map((h) => h.name)
                  .join(", "),
              })
            : ""
        }
      />
      <HostLine
        text={
          notConnected.length > 0 && query.trim() !== "" && actionsOf === null
            ? t("searchUi.notConnected", { hosts: notConnected.map((h) => h.name).join(", ") })
            : ""
        }
      />
      <PaletteScopeChips
        chips={chips}
        t={t}
        onRemove={removeChip}
        onClear={() => changeScope(() => ({ hostId: null, projectId: null }))}
      />
      {sections.map((section, i) => (
        <PaletteSectionView
          key={section.title}
          section={section}
          listId={`${uid}-list-${i}`}
          rows={shown(section)}
          idOf={(item) => domId(itemStop(i, item.id))}
          selected={(item) => stops[cursor]?.id === itemStop(i, item.id)}
          hidden={hiddenOf(section)}
          moreId={domId(`more:${section.title}`)}
          moreSelected={stops[cursor]?.id === `more:${section.title}`}
          t={t}
          onChoose={choose}
          onMore={() => {
            // A click takes the focus to the button, where typing and the arrows do nothing (#5248).
            inputRef.current?.focus();
            expand(section);
          }}
        />
      ))}
      {search && (
        <HistoryHits
          search={search}
          uid={uid}
          t={t}
          name={name}
          formatDateTime={(iso) => props.store.formatDateTime(iso)}
          domId={domId}
          selectedId={stops[cursor]?.id}
          onOpenHit={props.onOpenHit}
        />
      )}
    </dialog>
  );
}

/** A line about the hosts the list leaves out: in sight with its text, and kept in the page, out of sight, without it. */
function HostLine({ text }: Readonly<{ text: string }>) {
  return (
    <output className={text ? "wrap-anywhere text-muted-foreground text-xs" : "sr-only"}>
      {text}
    </output>
  );
}

/** The mode the palette offers to go to, when the host in view allows a change. */
function modeSwitch(store: AppStore): "simple" | "full" | null {
  const hostId = store.uiModes.hostId();
  const now = hostId ? store.uiModes.mode(hostId) : null;
  if (!now?.canSwitch) return null;
  return now.mode === "simple" ? "full" : "simple";
}

/** The palette's line for the oldest waiting request, and whether it must be opened to be seen. */
function oldestOf(
  items: PendingItem[],
  t: T,
): { oldest?: { text: string; opens: boolean; key: string } } {
  const item = items[0];
  if (!item) return {};
  const opens = Boolean(item.gate || item.vault || item.waiting || item.risk === "high");
  return {
    oldest: {
      text: `${pendingWhere(item)}: ${pendingText(item, t)}`,
      opens,
      key: `${item.hostId}/${item.requestId}`,
    },
  };
}
