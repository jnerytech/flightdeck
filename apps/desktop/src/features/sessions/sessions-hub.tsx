import { MessagesSquare, SearchX, Server, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { HostsBanner } from "@/features/hosts/ui.ts";
import { WorktreeChip } from "@/features/projects/ui.ts";
import type { Density } from "@/features/shell/index.ts";
import { TeleportMove } from "@/features/teleport/ui.ts";
import { focusLost, focusPageTitle } from "@/shared/hooks/index.ts";
import { EmptyState, ErrorState, Inline, LoadingState, Page } from "@/shared/layout/index.ts";
import type { AppState, AppStore } from "../../lib/app-store.ts";
import { InlineNotice } from "../../shared/feedback/index.ts";
import { ALL_SCOPE, awayKey } from "../costs/index.ts";
import type { HubFilter, HubRow, HubView } from "./domain/hub.ts";
import { DEFAULT_HUB_FILTER } from "./domain/hub.ts";
import { filterCount, hostlessHub } from "./domain/hub-derive.ts";
import { projectName } from "./domain/hub-scope.ts";
import { HUB_ROW_CAP } from "./domain/hub-view.ts";
import { newSessionHost } from "./domain/new-session-host.ts";
import { hasNoScreen } from "./domain/row-route.ts";
import { FoldAll } from "./group-header";
import { ProjectGroup } from "./hub-project-group.tsx";
import { type RowActionsContext, setRowMeta } from "./hub-row-actions.tsx";
import { HubToolbar } from "./hub-toolbar.tsx";
import { focusRowActions, RenameForm } from "./rename-form";
import { useHubCosts } from "./use-hub-costs.ts";
import { useHubCursor } from "./use-hub-cursor.ts";
import { useHubList } from "./use-hub-list.ts";
import { useHubRefresh } from "./use-hub-refresh.ts";
import { type HubProject, useHubScope } from "./use-hub-scope.ts";
import { useRowGoneFocus } from "./use-row-gone-focus.ts";

/** Native selects: the filters stay light, and keyboard and screen readers work as they are. */

/**
 * The main screen: every session of every online host (managed, opened in the terminal, or from
 * the history), grouped by project; the ones that need you first, then pinned, then the latest
 * activity. Filters are kept in the app; each row has its actions in a menu.
 */
export function SessionsHub(
  props: Readonly<{
    store: AppStore;
    state: AppState;
    onOpen(row: HubRow): void;
    /** Whether the row is the session open on the right. */
    isOpen(row: HubRow): boolean;
    density: Density;
    /** Only this project's sessions, with a chip that clears it (from the project page). */
    project?: HubProject;
    /** Only this host's sessions (its name), set by the route: it applies the host filter once. */
    host?: string;
  }>,
) {
  const { store, state } = props;
  const { t } = store.i18n;
  const [filter, setFilter] = useState<HubFilter>(() => store.viewPrefs.hubFilter());
  const [view, setView] = useState<HubView>(() => store.viewPrefs.hubView());
  const { only, clearOnly, hostScope, scoped, scopedProject, away, showAllHosts } = useHubScope(
    store,
    state,
    props.project,
    props.host,
  );
  const [renaming, setRenaming] = useState<HubRow | null>(null);
  const renamingRef = useRef(renaming);
  renamingRef.current = renaming;
  /** Issue #100: the session being moved to another host (the preview's dialog). */
  const [moving, setMoving] = useState<HubRow | null>(null);
  useHubRefresh(store, state.hosts);

  const {
    picked,
    applied,
    personas,
    projects,
    projectNames,
    rows,
    allGroups,
    groups,
    hidden,
    viewOf,
    searching,
    openState,
    setOpen,
    earlierOpen,
    setEarlierOpen,
    showMore,
  } = useHubList(store, state, filter, { scoped, scopedProject, only });
  /** The rows as listed, top to bottom: what J and K walk. */
  const listed = groups.flatMap((g) => g.rows);
  /** A background session the host did not tie to a Claude session has no screen: say so, open nothing. */
  const open = (row: HubRow) => {
    if (hasNoScreen(row)) store.reportError(t("bg.noScreen", { name: row.title }));
    else props.onOpen(row);
  };
  const { activeKey, mark } = useHubCursor(listed, open);
  const expectGone = useRowGoneFocus();
  const costs = useHubCosts(store, state.hosts, rows);
  const set = (patch: Partial<HubFilter>) => {
    const next = { ...filter, ...patch };
    setFilter(next);
    store.viewPrefs.saveHubFilter(next);
  };

  // rowActions reads the mutes: a change of them draws the menu again.
  useSyncExternalStore(store.notifyPrefs.subscribe, () => store.notifyPrefs.value);
  /** Closes the rename form and puts the focus back on the row's actions button. */
  const closeRename = (row: HubRow) => {
    focusRowActions(row.claudeSessionId);
    setRenaming(null);
  };
  const rowCtx: RowActionsContext = {
    store,
    hosts: state.hosts,
    teleportPreview: state.settings.teleportPreview,
    renaming,
    onOpen: open,
    onRename: setRenaming,
    onMove: setMoving,
    onArchive: (row) => {
      // With archived sessions shown the row stays: nothing to hand the focus on from.
      if (applied.showArchived) return;
      const at = listed.findIndex((r) => r.claudeSessionId === row.claudeSessionId);
      const next = listed[at + 1] ?? listed[at - 1];
      expectGone(row.claudeSessionId as string, next?.claudeSessionId ?? null);
    },
  };
  const active = filterCount(applied);
  const starter = newSessionHost(state.hosts, state.selected);
  const hostless = hostlessHub(state.hosts, rows.length);
  /** Nothing is listed, though the host is there: no session yet, or the filters left none. */
  const nothingListed = !hostless && groups.length === 0;
  /** A host whose list has not arrived yet has not said it has no session. */
  const listsArrived = state.hosts.every(
    (h) => h.status !== "online" || state.hub[h.id] || state.hubFailed[h.id],
  );
  /** Online hosts that refused their lists with none held: said, not shown as empty (#5062). */
  const unread = state.hosts.filter((h) => h.status === "online" && state.hubFailed[h.id]);
  /** The page title, kept from the press of Try again: the notice leaves with its button when the lists arrive. */
  const titleAtRetry = useRef<HTMLElement | null>(null);
  const hadUnread = useRef(false);
  useEffect(() => {
    if (unread.length > 0) {
      hadUnread.current = true;
      return;
    }
    if (!hadUnread.current) return;
    hadUnread.current = false;
    const title = titleAtRetry.current;
    if (title?.isConnected && focusLost()) title.focus();
  }, [unread.length]);
  const narrowed = Boolean(scoped) || Boolean(only) || Boolean(picked);
  /** The empty state goes with its button once the list fills: the focus moves to the page title, not to the body (#5038). */
  const leaveEmpty = (fill: () => void) => {
    focusPageTitle();
    fill();
  };
  const showAll = () => {
    clearOnly();
    store.setWorktreeFilter(null);
    if (scoped) showAllHosts();
  };
  const newSession = () => {
    if (!starter) return;
    store.subscriptions.select(starter.id, null);
    store.router.push({ name: "new-session", host: starter.id });
  };
  const toolbar = (
    <HubToolbar
      store={store}
      hosts={state.hosts}
      hostsLoaded={state.hostsLoaded}
      projects={projects}
      scope={hostScope}
      scopedProject={scopedProject}
      view={view}
      onView={(next) => {
        setView(next);
        store.viewPrefs.saveHubView(next);
      }}
      filter={applied}
      active={active}
      personas={personas}
      set={set}
    />
  );

  return (
    <Page
      title={t("sidebar.sessions")}
      toolbar={toolbar}
      actions={
        starter && (
          <Button size="sm" onClick={newSession}>
            {t("sidebar.newSession")}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <HostsBanner hosts={state.hosts} t={store.i18n.t} />
        {away && (
          <InlineNotice tone="info">
            <span>{t(awayKey(away.status, "sessions"), { host: away.name })} </span>
            <Button variant="outline" size="sm" onClick={showAllHosts}>
              {t("scope.showAll")}
            </Button>
          </InlineNotice>
        )}
        {/* A project picked on Home or Costs can have no session here: the list says so (#126). */}
        {!hostless && scopedProject && rows.length === 0 && (
          <InlineNotice tone="info">
            <span>
              {t("scope.projectNoSessions", {
                project: projectName(scopedProject, projectNames),
              })}{" "}
            </span>
            <Button variant="outline" size="sm" onClick={() => store.dataScope.set(ALL_SCOPE)}>
              {t("scope.showAll")}
            </Button>
          </InlineNotice>
        )}
        {hostless ? (
          <EmptyState
            icon={Server}
            title={state.hosts.length === 0 ? t("hub.noHost") : t("hub.noOnlineHost")}
            {...(state.hosts.length > 0 && { detail: t("hub.noOnlineHostHint") })}
            action={
              <Inline gap={2}>
                {/* #4651: hosts that are paired but down are opened, not paired a second time. */}
                {state.hosts.map((host) => (
                  <Button
                    key={host.id}
                    variant="outline"
                    aria-label={t("hub.openHost", { name: host.name })}
                    onClick={() => store.router.push({ name: "host", host: host.id })}
                  >
                    {host.name}
                  </Button>
                ))}
                <Button
                  variant={state.hosts.length === 0 ? "default" : "ghost"}
                  onClick={() => store.router.push({ name: "add-host" })}
                >
                  {t("hub.addHost")}
                </Button>
              </Inline>
            }
          />
        ) : (
          groups.length > 0 && (
            <FoldAll
              expandLabel={t("hub.expandAll")}
              collapseLabel={t("hub.collapseAll")}
              onExpand={() => setOpen(Object.fromEntries(allGroups.map((g) => [g.foldKey, true])))}
              onCollapse={() =>
                setOpen(Object.fromEntries(allGroups.map((g) => [g.foldKey, false])))
              }
            />
          )
        )}
        {/* Always in the page, so a screen reader hears the state when the filters leave nothing (#4573). */}
        <div // NOSONAR: holds the empty state, flow content, which <output> may not
          role="status"
          className="empty:hidden"
        >
          {nothingListed && rows.length > 0 && (
            <EmptyState
              icon={SearchX}
              title={t("hub.noMatch")}
              action={
                active > 0 || applied.text.trim() !== "" ? (
                  <Button
                    variant="outline"
                    onClick={() => leaveEmpty(() => set(DEFAULT_HUB_FILTER))}
                  >
                    {t("hub.clearFilters")}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    onClick={() => leaveEmpty(() => set({ showArchived: true }))}
                  >
                    {t("hub.showArchived")}
                  </Button>
                )
              }
            />
          )}
        </div>
        {unread.length > 0 && (
          <ErrorState
            message={t("hub.unread", { hosts: unread.map((h) => h.name).join(", ") })}
            retryLabel={t("hub.retry")}
            onRetry={() => {
              titleAtRetry.current =
                document.activeElement
                  ?.closest("[data-slot=page]")
                  ?.querySelector<HTMLElement>("[data-slot=page-title]") ?? null;
              void store.sessionLists.refresh();
            }}
          />
        )}
        {nothingListed &&
          rows.length === 0 &&
          listsArrived &&
          unread.length === 0 &&
          !scopedProject && (
            <EmptyState
              icon={narrowed ? SearchX : MessagesSquare}
              title={narrowed ? t("hub.noneHere") : t("hub.noSessions")}
              action={
                narrowed ? (
                  <Button variant="outline" onClick={showAll}>
                    {t("scope.showAll")}
                  </Button>
                ) : (
                  starter && <Button onClick={newSession}>{t("sidebar.newSession")}</Button>
                )
              }
            />
          )}
        {nothingListed && rows.length === 0 && !listsArrived && !scopedProject && (
          <LoadingState label={t("hub.loading")} />
        )}
        {only && (
          <div className="filter-chip self-start rounded-full border bg-muted/40 text-xs">
            <span>{t("hub.projectFilter", { name: only.name })}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-5"
              aria-label={t("hub.clearProjectFilter")}
              onClick={() => {
                // The chip goes with its button: the focus moves to the page title, not to the body (#4935).
                focusPageTitle();
                clearOnly();
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        )}
        {picked && (
          <WorktreeChip filter={picked} t={t} onClear={() => store.setWorktreeFilter(null)} />
        )}
        {moving?.sessionId && (
          <TeleportMove
            store={store}
            hostId={moving.hostId}
            sessionId={moving.sessionId}
            onClose={() => setMoving(null)}
          />
        )}
        {renaming && (
          <RenameForm
            key={renaming.claudeSessionId}
            title={renaming.title}
            // The form stays while the host may still refuse the name: the refusal reaches the banner and the typed name is kept (#5045).
            onSave={async (name) => {
              const accepted = await setRowMeta(store, renaming, { name: name || null });
              // The form may be gone, or another row's open, by the time the host answers.
              if (accepted && renamingRef.current === renaming) closeRename(renaming);
            }}
            onCancel={() => closeRename(renaming)}
          />
        )}
        {groups.map((group) => {
          const groupView = viewOf(group.key);
          return (
            <ProjectGroup
              key={group.key}
              store={store}
              state={state}
              group={group}
              groupView={groupView}
              layout={view}
              density={props.density}
              searching={searching}
              costs={costs}
              rowCtx={rowCtx}
              activeKey={activeKey}
              mark={mark}
              isOpen={props.isOpen}
              onOpen={open}
              onToggle={() =>
                setOpen({ ...openState, [group.foldKey]: !(groupView?.expanded ?? false) })
              }
              onToggleEarlier={() =>
                setEarlierOpen({ ...earlierOpen, [group.foldKey]: !groupView?.earlierShown })
              }
            />
          );
        })}
        {hidden > 0 && (
          <Button
            variant="outline"
            className="self-center"
            onClick={() => {
              // The last batch takes the button away: the focus goes to the page title, not to the body (#5039).
              if (hidden <= HUB_ROW_CAP) focusPageTitle();
              showMore();
            }}
          >
            {t("hub.showMore", { n: Math.min(hidden, HUB_ROW_CAP) })}
          </Button>
        )}
      </div>
    </Page>
  );
}
