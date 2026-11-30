import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MIN_PASSPHRASE } from "@/features/vault/index.ts";
import { useT } from "@/i18n/context";
import { formatDateTime } from "@/i18n/format";
import type { AppStore } from "@/lib/app-store";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
import { Field, Form, FormActions, Panel, Stack } from "@/shared/layout/index.ts";
import { type Cadence, nextBackup, type ScheduleTarget } from "./domain/backup-schedule.ts";

const CADENCES: readonly Cadence[] = ["off", "daily", "weekly"];
const TARGETS: readonly ScheduleTarget[] = ["folder", "drive"];
/** The number of files to keep that `text` means, or null when it is not a whole number from 1. */
function validKeep(text: string): number | null {
  const keep = Number(text);
  return text.trim() !== "" && Number.isInteger(keep) && keep >= 1 ? keep : null;
}

type Scheduler = AppStore["backupScheduler"];
type Busy = ReturnType<typeof useBusy>;
/** What went wrong on the last press of a target's button, shown next to it until the next press. */
type Trouble = "folder" | "drive" | "driveOut" | null;

/** Where the backup goes when the target is Drive: the sign-in state and its button. */
function DriveTarget(
  props: Readonly<{
    scheduler: Scheduler;
    /** Held by the panel, so a sign-in on its way outlives a switch of the target. */
    signing: Busy;
    refused: boolean;
    setRefused(refused: boolean): void;
    trouble: Trouble;
    setTrouble(trouble: Trouble): void;
  }>,
) {
  const { scheduler, signing, refused, setRefused, trouble, setTrouble } = props;
  const t = useT();
  const toggleSignIn = async () => {
    if (scheduler.driveSignedIn) {
      setRefused(false);
      setTrouble(null);
      try {
        await scheduler.signOutDrive();
      } catch {
        // #5079: a locked vault or a vault error keeps the token and the sign-in: say so, never stay silent.
        setTrouble("driveOut");
      }
      return;
    }
    setTrouble(null);
    try {
      setRefused((await scheduler.signInDrive()) === "refused");
    } catch {
      // #4735: no browser, no local port, no network or a locked vault: say so, never stay silent.
      setRefused(false);
      setTrouble("drive");
    }
  };
  return (
    <Stack gap={1}>
      <p className="text-muted-foreground text-sm">{t("backupSchedule.driveHelp")}</p>
      <p>
        {scheduler.driveSignedIn
          ? t("backupSchedule.driveSignedIn")
          : t("backupSchedule.driveSignedOut")}
      </p>
      {refused && <InlineNotice tone="warn">{t("backupSchedule.driveRefused")}</InlineNotice>}
      {trouble === "drive" && (
        <InlineNotice tone="error">{t("backupSchedule.driveFailed")}</InlineNotice>
      )}
      {trouble === "driveOut" && (
        <InlineNotice tone="error">{t("backupSchedule.driveSignOutFailed")}</InlineNotice>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={signing.busy}
          onClick={() => signing.run(toggleSignIn)}
        >
          {scheduler.driveSignedIn
            ? t("backupSchedule.driveSignOut")
            : t("backupSchedule.driveSignIn")}
        </Button>
      </div>
    </Stack>
  );
}

/** Where the backup goes when the target is a folder: its path and the button that chooses it. */
function FolderTarget(
  props: Readonly<{
    scheduler: Scheduler;
    choosing: Busy;
    trouble: Trouble;
    setTrouble(trouble: Trouble): void;
  }>,
) {
  const { scheduler, choosing, trouble, setTrouble } = props;
  const choose = async () => {
    setTrouble(null);
    try {
      await scheduler.chooseFolder();
    } catch {
      // #4735: the shell refused to open the dialog.
      setTrouble("folder");
    }
  };
  const t = useT();
  return (
    <Stack gap={1}>
      <p className="[overflow-wrap:anywhere]">
        <span className="font-medium">{t("backupSchedule.folder")}: </span>
        {scheduler.folder ?? t("backupSchedule.noFolder")}
      </p>
      {trouble === "folder" && (
        <InlineNotice tone="error">{t("backupSchedule.folderFailed")}</InlineNotice>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={choosing.busy}
          onClick={() => choosing.run(choose)}
        >
          {t("backupSchedule.chooseFolder")}
        </Button>
      </div>
    </Stack>
  );
}

/** The last run, and when the next is due or what it waits for. */
function RunLines(
  props: Readonly<{
    lastRunAt: number | null;
    next: ReturnType<typeof nextBackup>;
    now: number;
  }>,
) {
  const { lastRunAt, next, now } = props;
  const t = useT();
  const dueText = (at: number) =>
    at <= now
      ? t("backupSchedule.nextDueNow")
      : t("backupSchedule.nextDue", { when: formatDateTime(new Date(at).toISOString(), t.lang) });
  return (
    <>
      <output className="block text-muted-foreground text-sm">
        {lastRunAt === null
          ? t("backupSchedule.neverRun")
          : t("backupSchedule.lastRun", {
              when: formatDateTime(new Date(lastRunAt).toISOString(), t.lang),
            })}
      </output>
      {next && (
        <output className="block text-muted-foreground text-sm">
          {"waitingFor" in next
            ? t(`backupSchedule.nextWaiting.${next.waitingFor}`)
            : dueText(next.at)}
        </output>
      )}
    </>
  );
}

/** Issue #1264: Settings > Backup schedule. The desktop app only: a browser cannot write to a folder. */
export function BackupSchedulePanel(props: Readonly<{ store: AppStore }>) {
  const scheduler = props.store.backupScheduler;
  const t = useT();
  const id = useId();
  useSyncExternalStore(scheduler.subscribe, () => scheduler.version);
  const [passphrase, setPassphrase] = useState("");
  const [keepText, setKeepText] = useState(String(scheduler.schedule().keep));
  const using = useBusy();
  const signing = useBusy();
  const choosing = useBusy();
  const [refused, setRefused] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>(null);
  // #2654: the form is waiting for the passphrase, or the passphrase was just set and the form left.
  const cadenceOn = scheduler.supported && scheduler.schedule().cadence !== "off";
  const waitingNow = cadenceOn && !scheduler.hasPassphrase;
  const wasWaiting = useRef(waitingNow);
  const passphraseField = useRef<HTMLInputElement>(null);
  const passphraseLine = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    // Only a change moves the focus: a schedule already waiting when the panel opens does not take it.
    if (waitingNow && !wasWaiting.current) passphraseField.current?.focus();
    else if (!waitingNow && wasWaiting.current && cadenceOn) passphraseLine.current?.focus();
    wasWaiting.current = waitingNow;
  }, [waitingNow, cadenceOn]);
  if (!scheduler.supported) return null;

  const schedule = scheduler.schedule();
  const report = scheduler.report;
  // #1329: what was typed stays, and says why it is not saved, until it is a whole number from 1.
  const keepValid = validKeep(keepText) !== null;
  const waiting = schedule.cadence !== "off" && !scheduler.hasPassphrase;
  // Drive is a choice only where a client id is configured; a saved Drive target means the folder without it.
  const onDrive = scheduler.driveAvailable && schedule.target === "drive";
  // #4000: when the next run is due, or what it waits for, by the rules the run itself follows.
  const now = Date.now();
  const next = nextBackup(
    // The scheduler falls back to the folder when the build has no Google client.
    { ...schedule, target: onDrive ? "drive" : "folder" },
    {
      hasFolder: scheduler.folder !== null,
      hasPassphrase: scheduler.hasPassphrase,
      driveSignedIn: scheduler.driveSignedIn,
    },
    now,
  );

  return (
    <Panel title={t("backupSchedule.title")}>
      <Stack gap={4}>
        <p className="text-muted-foreground text-sm">{t("backupSchedule.intro")}</p>
        <fieldset>
          <legend className="sr-only">{t("backupSchedule.cadenceLegend")}</legend>
          <Stack gap={1}>
            {CADENCES.map((cadence) => (
              <label key={cadence} className="flex items-center gap-2">
                <input
                  type="radio"
                  className="hit-control"
                  name={`${id}-cadence`}
                  checked={schedule.cadence === cadence}
                  onChange={() => void scheduler.setCadence(cadence)}
                />
                {t(`backupSchedule.cadence.${cadence}`)}
              </label>
            ))}
          </Stack>
        </fieldset>
        {scheduler.driveAvailable && (
          <fieldset>
            <legend className="sr-only">{t("backupSchedule.targetLegend")}</legend>
            <Stack gap={1}>
              {TARGETS.map((target) => (
                <label key={target} className="flex items-center gap-2">
                  <input
                    type="radio"
                    className="hit-control"
                    name={`${id}-target`}
                    checked={schedule.target === target}
                    onChange={() => {
                      setTrouble(null);
                      scheduler.setTarget(target);
                    }}
                  />
                  {t(`backupSchedule.target.${target}`)}
                </label>
              ))}
            </Stack>
          </fieldset>
        )}
        {onDrive ? (
          <DriveTarget
            scheduler={scheduler}
            signing={signing}
            refused={refused}
            setRefused={setRefused}
            trouble={trouble}
            setTrouble={setTrouble}
          />
        ) : (
          <FolderTarget
            scheduler={scheduler}
            choosing={choosing}
            trouble={trouble}
            setTrouble={setTrouble}
          />
        )}
        <Form variant="inline" onSubmit={() => {}}>
          <Field
            label={t("backupSchedule.keep")}
            error={
              keepValid
                ? undefined
                : t("backupSchedule.keepInvalid", { count: String(schedule.keep) })
            }
          >
            {(control) => (
              <Input
                {...control}
                type="number"
                min={1}
                value={keepText}
                onChange={(event) => {
                  setKeepText(event.target.value);
                  const keep = validKeep(event.target.value);
                  if (keep !== null) scheduler.setKeep(keep);
                }}
              />
            )}
          </Field>
        </Form>
        {/* Before the passphrase field: the waiting notice says "Type it below". */}
        {report.status === "skipped" && (
          <InlineNotice tone={report.reason === "failed" ? "error" : "warn"}>
            {t(`backupSchedule.skipped.${report.reason}`)}
          </InlineNotice>
        )}
        {waiting && (
          <Form
            variant="inline"
            onSubmit={() =>
              using.run(async () => {
                const given = passphrase;
                setPassphrase("");
                await scheduler.setPassphrase(given);
              })
            }
          >
            <Field label={t("backupSchedule.passphrase")} help={t("backupSchedule.passphraseHelp")}>
              {(control) => (
                <Input
                  {...control}
                  ref={passphraseField}
                  type="password"
                  autoComplete="off"
                  value={passphrase}
                  onChange={(event) => setPassphrase(event.target.value)}
                />
              )}
            </Field>
            <FormActions
              submit={t("backupSchedule.setPassphrase")}
              busy={using.busy}
              disabled={passphrase.length < MIN_PASSPHRASE}
              disabledReason={t("backupSchedule.passphraseNeeds")}
            />
          </Form>
        )}
        {schedule.cadence !== "off" && scheduler.hasPassphrase && (
          <output
            ref={passphraseLine}
            tabIndex={-1}
            className="rounded-sm text-muted-foreground text-sm focus-visible:outline-2 focus-visible:outline-ring"
          >
            {t("backupSchedule.passphraseSet")}
          </output>
        )}
        {report.status === "done" && report.prune === "failed" && (
          <InlineNotice tone="warn">{t("backupSchedule.pruneFailed")}</InlineNotice>
        )}
        <RunLines lastRunAt={schedule.lastRunAt} next={next} now={now} />
      </Stack>
    </Panel>
  );
}
