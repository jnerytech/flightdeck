import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AgentMemory } from "@/features/memory/ui.ts";
import { SubagentsSwitch } from "@/features/personas/ui.ts";
import { Page, Stack } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { AgentContext } from "./agent-context.tsx";
import { AgentFiles } from "./agent-files.tsx";
import { AgentMcp } from "./agent-mcp.tsx";

/** A project's agent (phase 12): its MCP servers, CLAUDE.md files, agents and skills. */
export function AgentPage(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    projectId: string;
    projectName: string;
  }>,
) {
  const { store, hostId, projectId } = props;
  const { t } = store.i18n;
  const host = store.getState().hosts.find((h) => h.id === hostId);
  const withMemory = hasFeature(host?.hostInfo?.features, "memory", false);
  const withPersonas = hasFeature(host?.hostInfo?.features, "personas", false);
  const [tab, setTab] = useState("mcp");
  /** The file and memory tabs the person has opened: they stay mounted (hidden), so an open file and its unsaved edits survive a visit to another tab. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const choose = (value: string) => {
    setTab(value);
    setOpened((before) => (before.has(value) ? before : new Set(before).add(value)));
  };
  return (
    <Page
      title={t("agent.title", { project: props.projectName })}
      subtitle={t(withMemory ? "agent.subtitleMemory" : "agent.subtitle")}
    >
      <Tabs value={tab} onValueChange={choose}>
        <TabsList aria-label={t("agent.tabs")} className="tabs-wrap">
          <TabsTrigger value="mcp">{t("agent.tabMcp")}</TabsTrigger>
          <TabsTrigger value="claudemd">{t("agent.tabClaudeMd")}</TabsTrigger>
          <TabsTrigger value="agent">{t("agent.tabAgents")}</TabsTrigger>
          <TabsTrigger value="skill">{t("agent.tabSkills")}</TabsTrigger>
          {withMemory && <TabsTrigger value="memory">{t("agent.tabMemory")}</TabsTrigger>}
          {withMemory && <TabsTrigger value="context">{t("agent.tabContext")}</TabsTrigger>}
        </TabsList>
        <TabsContent value="mcp">
          <AgentMcp store={store} hostId={hostId} projectId={projectId} />
        </TabsContent>
        {withMemory && (
          <TabsContent value="context">
            <AgentContext store={store} hostId={hostId} projectId={projectId} />
          </TabsContent>
        )}
        {withMemory && (
          <TabsContent
            value="memory"
            forceMount={opened.has("memory") || undefined}
            hidden={tab !== "memory"}
          >
            <AgentMemory
              store={store}
              hostId={hostId}
              projectId={projectId}
              active={tab === "memory"}
            />
          </TabsContent>
        )}
        {(["claudemd", "agent", "skill"] as const).map((kind) => (
          // A force-mounted panel is not hidden by Radix when it is not the chosen one.
          <TabsContent
            key={kind}
            value={kind}
            forceMount={opened.has(kind) || undefined}
            hidden={tab !== kind}
          >
            <Stack gap={4}>
              {kind === "agent" && withPersonas && (
                <SubagentsSwitch store={store} hostId={hostId} projectId={projectId} />
              )}
              <AgentFiles store={store} hostId={hostId} projectId={projectId} kind={kind} />
            </Stack>
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}
