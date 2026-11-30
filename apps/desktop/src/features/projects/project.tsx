import { type LucideIcon, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { KnowledgePanel } from "@/features/knowledge/ui.ts";
import type { HubRowState } from "@/features/sessions/index.ts";
import { NAV_ICONS } from "@/features/shell/index.ts";
import { TrustPanel } from "@/features/trust/ui.ts";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { EmptyState, Inline, LoadingState, Page } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppState, AppStore } from "../../lib/app-store.ts";
import type { Route } from "../../lib/router.ts";
import { hasFeature } from "../../lib/version.ts";
import { ReadFailed } from "./read-failed.tsx";
import { SessionTiles } from "./session-tiles.tsx";

interface Destination {
  key: string;
  labelKey: Key;
  hint: Key;
  icon: LucideIcon;
  route: Route;
}

/** One project: where Board, Sessions, Workflows, Costs and its settings open from (issue #9). */
export function ProjectPage(
  props: Readonly<{
    store: AppStore;
    state: Pick<AppState, "projects" | "projectsFailed" | "hosts"> & Omit<HubRowState, "hosts">;
    hostId: string;
    projectId: string;
    go(route: Route): void;
  }>,
) {
  const { store, state, hostId, projectId } = props;
  const { t } = store.i18n;
  const host = state.hosts.find((h) => h.id === hostId);
  const project = state.projects[hostId]?.find((p) => p.id === projectId);

  useEffect(() => {
    if (!state.projects[hostId]) void store.projectList.load(hostId);
  }, [store, hostId, state.projects]);
  // The tiles are made of the hub's lists, which the Sessions screen used to be the only one to ask for.
  useEffect(() => {
    void store.sessionLists.refresh();
  }, [store]);

  // #1547: a project with no cards points at the first one. Unknown (not asked yet, or the board
  // was not readable) says nothing: it must not send a project that has cards to a new one.
  const [noCards, setNoCards] = useState(false);
  useEffect(() => {
    let current = true;
    setNoCards(false);
    void store.hostCommand(hostId, "board.get", { projectId }).then((board) => {
      const columns = board?.columns;
      if (current && columns) setNoCards(columns.every((column) => column.cards.length === 0));
    });
    return () => {
      current = false;
    };
  }, [store, hostId, projectId]);

  if (!project) {
    // Only a list that was read and lacks the project says it is not here: an unread or refused list says nothing about it.
    const unread = state.projects[hostId] === undefined;
    return (
      <Page title={projectId}>
        {unread && state.projectsFailed[hostId] === true && (
          <ReadFailed store={store} onRetry={() => store.projectList.load(hostId)} />
        )}
        {unread && state.projectsFailed[hostId] !== true && (
          <LoadingState label={t("states.loadingProjects")} />
        )}
        {!unread && <EmptyState title={t("projectPage.notHere")} />}
      </Page>
    );
  }

  const destinations: Destination[] = [
    {
      key: "board",
      labelKey: "sidebar.board",
      hint: "projectPage.boardHint",
      icon: NAV_ICONS.board,
      route: { name: "board", host: hostId, projectId },
    },
    {
      key: "sessions",
      labelKey: "sidebar.sessions",
      hint: "projectPage.sessionsHint",
      icon: NAV_ICONS.sessions,
      route: {
        name: "hub",
        project: {
          hostId,
          projectKey: store.projectList.keyOf(hostId, project),
          name: project.name,
        },
      },
    },
    {
      key: "workflows",
      labelKey: "sidebar.workflows",
      hint: "projectPage.workflowsHint",
      icon: NAV_ICONS.workflows,
      route: { name: "workflows", host: hostId, projectId, projectName: project.name },
    },
    ...(hasFeature(host?.hostInfo?.features, "costs", false)
      ? [
          {
            key: "costs",
            labelKey: "sidebar.costs" as const,
            hint: "projectPage.costsHint" as const,
            icon: NAV_ICONS.costs,
            route: {
              name: "costs",
              host: hostId,
              projectKey: store.projectList.keyOf(hostId, project),
            } as Route,
          },
        ]
      : []),
    {
      key: "settings",
      labelKey: "sidebar.settings",
      hint: "projectPage.settingsHint",
      icon: Settings,
      route: { name: "projects", host: hostId },
    },
  ];

  return (
    <Page
      title={project.name}
      subtitle={`${host?.name ?? hostId} · ${project.baseBranch} · ${project.path}`}
    >
      {project.baseBranchInvalid && (
        <InlineNotice tone="warn">
          {t("projectPage.baseInvalid", { name: project.baseBranch })}
        </InlineNotice>
      )}
      {noCards && (
        <Inline gap={3}>
          <p className="font-medium text-sm">{t("projectPage.nextCard")}</p>
          <Button
            size="sm"
            onClick={() => props.go({ name: "board", host: hostId, projectId, newCard: true })}
          >
            {t("kanban.newCard")}
          </Button>
        </Inline>
      )}
      <ul aria-label={project.name} className="card-grid" data-slot="project-destinations">
        {destinations.map(({ key, labelKey, hint, icon: Icon, route }) => (
          <li key={key}>
            <button
              type="button"
              aria-label={t(labelKey)}
              className="card-link rounded-lg border bg-card text-left hover:bg-accent/40 focus-visible:ring-2"
              onClick={() => props.go(route)}
            >
              <Icon
                aria-hidden="true"
                className="icon-nudge size-5 shrink-0 text-muted-foreground"
              />
              <span className="stack-hair">
                <span className="font-medium">{t(labelKey)}</span>
                <span className="text-muted-foreground text-sm">{t(hint)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {hasFeature(host?.hostInfo?.features, "projectTrust", false) && (
        <TrustPanel
          store={store}
          hostId={hostId}
          hostName={host?.name ?? hostId}
          projectName={project.name}
          path={project.path}
          canSetUp={
            hasFeature(host?.hostInfo?.features, "harnessPreview", false) &&
            hasFeature(host?.hostInfo?.features, "harnessApply", false)
          }
          canCommit={hasFeature(host?.hostInfo?.features, "harnessCommit", false)}
          canDraft={hasFeature(host?.hostInfo?.features, "harnessDraft", false)}
          canShare={hasFeature(host?.hostInfo?.features, "harnessTemplates", false)}
        />
      )}
      {hasFeature(host?.hostInfo?.features, "knowledge", false) && (
        <KnowledgePanel
          store={store}
          hostId={hostId}
          path={project.path}
          feed={hasFeature(host?.hostInfo?.features, "knowledgeFeed", false)}
          status={hasFeature(host?.hostInfo?.features, "knowledgeStatus", false)}
          create={hasFeature(host?.hostInfo?.features, "knowledgeCreate", false)}
          projectId={project.id}
          onOpenCard={(cardId) =>
            props.go({ name: "card", host: hostId, projectId: project.id, cardId })
          }
        />
      )}
      <SessionTiles
        store={store}
        state={state}
        hostId={hostId}
        projectKey={store.projectList.keyOf(hostId, project)}
        path={project.path}
        onOpen={(row) => props.go({ name: "session", host: hostId, id: row.sessionId as string })}
      />
    </Page>
  );
}
