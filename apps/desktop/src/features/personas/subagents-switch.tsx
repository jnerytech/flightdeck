import type { PersonaSubagentsMode } from "@flightdeck/protocol";
import { useCallback, useEffect, useId, useState } from "react";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { cn } from "@/lib/utils";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState } from "@/shared/layout/index.ts";

const SELECT =
  "h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const MODES: PersonaSubagentsMode[] = ["all", "project", "none"];

/** Phase 20: which personas a project's sessions get as `persona-<id>` subagents. */
export function SubagentsSwitch(
  props: Readonly<{ store: AppStore; hostId: string; projectId: string }>,
) {
  const t = useT();
  const id = useId();
  const { store, hostId, projectId } = props;
  const [mode, setMode] = useState<PersonaSubagentsMode | null>(null);
  /** The host refused the read of the project: the switch has no value to show (#4712). */
  const [failed, setFailed] = useState(false);
  const retryFocus = useRetryFocus();
  const read = useCallback(async () => {
    const projects = await store.projectList.load(hostId);
    setFailed(projects === null);
    const project = projects?.find((p) => p.id === projectId);
    if (project) setMode(project.personaSubagents);
  }, [store, hostId, projectId]);
  useEffect(() => {
    void read();
  }, [read]);
  const change = async (next: PersonaSubagentsMode) => {
    const saved = await store.hostCommand(hostId, "project.update", {
      projectId,
      personaSubagents: next,
    });
    if (saved) setMode(saved.personaSubagents);
  };
  if (failed) {
    return (
      <div ref={retryFocus.holder} tabIndex={-1}>
        <ErrorState
          message={t("personas.subagents.loadFailed")}
          retryLabel={t("personas.subagents.retry")}
          onRetry={() => void retryFocus.retry(read)}
        />
      </div>
    );
  }
  return (
    <div ref={retryFocus.holder} tabIndex={-1} className="flex flex-col gap-1 text-sm">
      <label htmlFor={`${id}-subagents`}>{t("personas.subagents.label")}</label>
      <select
        id={`${id}-subagents`}
        className={cn(SELECT, "self-start")}
        aria-describedby={`${id}-hint`}
        value={mode ?? "all"}
        disabled={mode === null}
        onChange={(e) => void change(e.target.value as PersonaSubagentsMode)}
      >
        {MODES.map((m) => (
          <option key={m} value={m}>
            {t(`personas.subagents.${m}`)}
          </option>
        ))}
      </select>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        {t("personas.subagents.hint")}
      </p>
    </div>
  );
}
