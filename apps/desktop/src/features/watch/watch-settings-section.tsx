import type { Project, WatchSettings } from "@flightdeck/protocol";
import { useCallback, useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton, InlineNotice } from "@/shared/feedback/index.ts";
import { Field, FieldRow, Grid, Inline, Panel, Stack } from "@/shared/layout/index.ts";
import {
  loopProblemsOf,
  validateWatchDraft,
  watchDraftChanged,
  watchDraftOf,
  watchPatchOf,
} from "./domain/watch-settings.ts";

const TEXTAREA =
  "rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** One project's watch settings: loaded from the host, edited as text, saved as one patch. */
function ProjectWatchSettings(
  props: Readonly<{ store: AppStore; hostId: string; project: Project; far: boolean }>,
) {
  const t = useT();
  const { store, hostId, project, far } = props;
  const headingId = useId();
  const [saved, setSaved] = useState<WatchSettings | null>(null);
  const [draft, setDraft] = useState(watchDraftOf(null));
  const keep = useCallback((settings: WatchSettings | null) => {
    if (!settings) return;
    setSaved(settings);
    setDraft(watchDraftOf(settings));
  }, []);
  // The read of the settings: a refusal (null) is told apart from a read still out, and can be asked again (#5302).
  const [failed, setFailed] = useState(false);
  const read = useCallback(async () => {
    setFailed(false);
    const settings = await store.prWatch.settings(hostId, project.id);
    keep(settings);
    if (!settings) setFailed(true);
  }, [store, hostId, project.id, keep]);
  useEffect(() => {
    void read();
  }, [read]);
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch });
  const problem = validateWatchDraft(draft, t);
  const loopProblems = loopProblemsOf(draft, t);
  const save = async () => {
    if (!saved) return;
    const settings = await store.prWatch.settings(hostId, project.id, watchPatchOf(draft, saved));
    keep(settings);
    if (settings) store.success(t("watchSettingsUi.saved"));
  };
  if (saved === null) {
    return (
      <Stack gap={2}>
        <h4 className="font-medium text-sm">{project.name}</h4>
        {failed ? (
          <>
            <InlineNotice tone="error">{t("watchSettingsUi.loadFailed")}</InlineNotice>
            <Inline>
              <ActionButton variant="outline" size="sm" onClick={read}>
                {t("watchSettingsUi.retry")}
              </ActionButton>
            </Inline>
          </>
        ) : (
          <output className="text-muted-foreground text-sm">{t("watchSettingsUi.loading")}</output>
        )}
      </Stack>
    );
  }
  const changed = watchDraftChanged(draft, saved);
  return (
    // A group named by the project, so every control is read inside it (#3864).
    <fieldset aria-labelledby={headingId} className="setting-group">
      <Stack gap={3}>
        <h4 id={headingId} className="font-medium text-sm">
          {project.name}
        </h4>
        <Inline gap={2}>
          <label className="text-sm">
            <input
              type="checkbox"
              className="hit-control"
              checked={draft.enabled}
              onChange={(e) => set({ enabled: e.target.checked })}
            />{" "}
            {t("watchSettingsUi.enabled")}
          </label>
        </Inline>
        <Grid cols={{ base: 1, sm: 3 }} gap={3}>
          <Field label={t("watchSettingsUi.maxRounds")} help={t("watchSettingsUi.maxRoundsHelp")}>
            {(control) => (
              <Input
                {...control}
                type="number"
                value={draft.maxRounds}
                onChange={(e) => set({ maxRounds: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("watchSettingsUi.budget")}>
            {(control) => (
              <Input
                {...control}
                type="number"
                placeholder={t("watchSettingsUi.noLimit")}
                value={draft.budgetUsd}
                onChange={(e) => set({ budgetUsd: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("watchSettingsUi.daily")}>
            {(control) => (
              <Input
                {...control}
                type="number"
                placeholder={t("watchSettingsUi.noLimit")}
                value={draft.dailyUsd}
                onChange={(e) => set({ dailyUsd: e.target.value })}
              />
            )}
          </Field>
        </Grid>
        <Field label={t("watchSettingsUi.timeout")}>
          {(control) => (
            <Input
              {...control}
              type="number"
              disabled={far}
              value={draft.checkTimeoutMin}
              onChange={(e) => set({ checkTimeoutMin: e.target.value })}
            />
          )}
        </Field>
        <Field label={t("watchSettingsUi.checks")}>
          {(control) => (
            <textarea
              {...control}
              className={TEXTAREA}
              rows={3}
              disabled={far}
              value={draft.checks}
              onChange={(e) => set({ checks: e.target.value })}
            />
          )}
        </Field>
        {draft.loop && (
          <Stack gap={3}>
            <h5 className="font-medium text-sm">{t("watchSettingsUi.loopTitle")}</h5>
            <p className="text-muted-foreground text-sm">{t("watchSettingsUi.loopIntro")}</p>
            <Inline gap={2}>
              <label className="text-sm">
                <input
                  type="checkbox"
                  className="hit-control"
                  disabled={far}
                  checked={draft.loop.checkLoopDefault}
                  onChange={(e) =>
                    set({
                      loop: {
                        ...(draft.loop as NonNullable<typeof draft.loop>),
                        checkLoopDefault: e.target.checked,
                      },
                    })
                  }
                />{" "}
                {t("watchSettingsUi.checkLoopDefault")}
              </label>
            </Inline>
            <Field
              label={t("watchSettingsUi.checkRounds")}
              error={loopProblems.checkRounds ?? undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  type="number"
                  disabled={far}
                  value={draft.loop?.checkRounds ?? ""}
                  onChange={(e) =>
                    set({
                      loop: {
                        ...(draft.loop as NonNullable<typeof draft.loop>),
                        checkRounds: e.target.value,
                      },
                    })
                  }
                />
              )}
            </Field>
            <Field
              label={t("watchSettingsUi.checkEnv")}
              help={t("watchSettingsUi.checkEnvHelp")}
              error={loopProblems.checkEnv ?? undefined}
            >
              {(control) => (
                <textarea
                  {...control}
                  className={TEXTAREA}
                  rows={2}
                  disabled={far}
                  value={draft.loop?.checkEnv ?? ""}
                  onChange={(e) =>
                    set({
                      loop: {
                        ...(draft.loop as NonNullable<typeof draft.loop>),
                        checkEnv: e.target.value,
                      },
                    })
                  }
                />
              )}
            </Field>
          </Stack>
        )}
        <FieldRow>
          <ActionButton
            size="sm"
            disabled={problem !== null || !changed}
            disabledReason={problem ?? t("watchSettingsUi.unchanged")}
            onClick={save}
          >
            {t("watchSettingsUi.save")}
          </ActionButton>
        </FieldRow>
      </Stack>
    </fieldset>
  );
}

/**
 * Phase 22: the PR watch settings of a host's projects (the default for a new PR, the limits of
 * the fixing rounds and the checks that must pass before a push), one block per project.
 */
export function WatchSettingsSection(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    hostName: string;
    projects: Project[];
    /** What `host.info` says of the app's connection (#1361); absent from an older host. */
    near?: boolean;
  }>,
) {
  const t = useT();
  const { store, hostId } = props;
  useEffect(() => {
    void store.projectList.load(hostId);
  }, [store, hostId]);
  const title = t("watchSettingsUi.title", { host: props.hostName });
  // Only a near connection may change what runs unattended: the host refuses it otherwise.
  const far = props.near === false;
  return (
    <section aria-label={title}>
      <Panel title={title}>
        <Stack gap={4}>
          {far && (
            <p className="text-muted-foreground text-sm">{t("watchSettingsUi.farReadOnly")}</p>
          )}
          {props.projects.length === 0 && (
            <p className="text-muted-foreground text-sm">{t("watchSettingsUi.noProjects")}</p>
          )}
          {props.projects.map((project) => (
            <ProjectWatchSettings
              key={project.id}
              store={store}
              hostId={hostId}
              project={project}
              far={far}
            />
          ))}
        </Stack>
      </Panel>
    </section>
  );
}
