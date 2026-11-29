import type { InterruptedSession } from "@flightdeck/protocol";
import { TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton, AppDialogContent } from "@/shared/feedback/index.ts";
import { Inline } from "@/shared/layout/index.ts";
import { basename } from "@/shared/lib/index.ts";
import { byProject, CONTINUATION } from "./domain/resume-offer.ts";

type Outcome = { ok: true } | { ok: false; reason: string };

/**
 * The sessions a daemon restart interrupted, in one dialog (issue #150): grouped by project, all
 * ticked, with what resume sends. "Not now" keeps the offer on the host page; "Dismiss all" drops it.
 */
export function ResumeOfferDialog(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    hostName: string;
    sessions: InterruptedSession[];
    resumed: string[];
  }>,
) {
  const { store, hostId } = props;
  const t = useT();
  const [off, setOff] = useState<Set<string>>(new Set());
  const [outcome, setOutcome] = useState<Record<string, Outcome>>({});
  const nameOf = (s: InterruptedSession) => s.name ?? basename(s.cwd);
  const resumedAlready = (s: InterruptedSession) =>
    props.resumed.includes(s.sessionId) || outcome[s.sessionId]?.ok === true;
  /**
   * The sessions a run is resuming now. A resume also sends the continuation text, so a session in
   * one run is left out of every other (#4849); the ref answers a second press in the same event,
   * the state is what the screen shows.
   */
  const inFlight = useRef(new Set<string>());
  const [running, setRunning] = useState<ReadonlySet<string>>(new Set());
  const chosen = props.sessions.filter(
    (s) => !off.has(s.sessionId) && !resumedAlready(s) && !running.has(s.sessionId),
  );
  /** What the last run resumed: a screen reader hears the news, not the whole list again. */
  const [announced, setAnnounced] = useState<string[]>([]);
  const run = async (list: InterruptedSession[]) => {
    const fresh = list.filter((s) => !inFlight.current.has(s.sessionId));
    if (fresh.length === 0) return;
    for (const s of fresh) inFlight.current.add(s.sessionId);
    setRunning(new Set(inFlight.current));
    try {
      const done = await store.sessions.resumeInterrupted(hostId, fresh);
      setOutcome((before) => ({ ...before, ...done }));
      setAnnounced(fresh.filter((s) => done[s.sessionId]?.ok).map(nameOf));
    } finally {
      for (const s of fresh) inFlight.current.delete(s.sessionId);
      setRunning(new Set(inFlight.current));
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && store.sessions.snoozeResumeOffer(hostId)}>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("resumeOffer.title")}</DialogTitle>
          <DialogDescription>
            {t("resumeOffer.intro", { host: props.hostName, text: CONTINUATION })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-80 flex-col gap-3 overflow-y-auto">
          {byProject(props.sessions).map((group) => (
            <section key={group.project} aria-label={group.project} className="flex flex-col gap-1">
              <h3 className="font-medium text-muted-foreground text-xs">{group.project}</h3>
              {group.sessions.map((session) => {
                const result = outcome[session.sessionId];
                return (
                  <div key={session.sessionId} className="flex flex-col gap-0.5">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        aria-label={nameOf(session)}
                        checked={!off.has(session.sessionId)}
                        disabled={resumedAlready(session)}
                        onChange={(e) =>
                          setOff((before) => {
                            const next = new Set(before);
                            if (e.target.checked) next.delete(session.sessionId);
                            else next.add(session.sessionId);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 break-words font-medium">{nameOf(session)}</span>
                      {session.persona && (
                        <span className="text-muted-foreground text-xs">{session.persona}</span>
                      )}
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs">
                        {t("resumeOffer.rowRan", {
                          n: Math.max(1, Math.round(session.ranMs / 60000)),
                        })}
                      </span>
                      {resumedAlready(session) && (
                        <span className="shrink-0 whitespace-nowrap text-xs">
                          {t("resumeOffer.resumed")}
                        </span>
                      )}
                    </label>
                    {session.lastRequest && (
                      <span className="ps-6 text-muted-foreground text-xs">
                        {session.lastRequest}
                      </span>
                    )}
                    {result && !result.ok && (
                      <Inline gap={2} className="ps-6 text-status-error text-xs">
                        <div role="alert">
                          <Inline gap={1}>
                            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                            {t("resumeOffer.failed", { reason: result.reason })}
                          </Inline>
                        </div>
                        <ActionButton
                          size="sm"
                          variant="outline"
                          pending={running.has(session.sessionId)}
                          aria-label={t("resumeOffer.retry", { name: nameOf(session) })}
                          onClick={() => run([session])}
                        >
                          {t("resumeOffer.retry", { name: "" }).trim()}
                        </ActionButton>
                      </Inline>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </div>
        {/* Always in the page, so a screen reader hears what lands in it. */}
        <div role="status" className="sr-only">
          {announced.length > 0 &&
            t("resumeOffer.announceResumed", { names: announced.join(", ") })}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => store.sessions.dismissResumeOffer(hostId)}>
            {t("resumeOffer.dismissAll")}
          </Button>
          <Button variant="outline" onClick={() => store.sessions.snoozeResumeOffer(hostId)}>
            {t("resumeOffer.notNow")}
          </Button>
          <ActionButton
            pending={running.size > 0 && chosen.length === 0}
            disabled={chosen.length === 0}
            disabledReason={
              props.sessions.every(resumedAlready)
                ? t("resumeOffer.allResumed")
                : t("resumeOffer.nothingChosen")
            }
            onClick={() => run(chosen)}
          >
            {t("resumeOffer.resumeSelected")}
          </ActionButton>
        </DialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
