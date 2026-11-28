import type { Card, ChangesResult, PrComment, StepRun } from "@flightdeck/protocol";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton } from "@/shared/feedback/index.ts";
import type { Key } from "../../i18n/index.ts";
import { issueLabel, issueUrl } from "../issues/index.ts";
import { ExternalSeal } from "../issues/ui.ts";
import { CardReview, ChangesPanel, PrComments } from "../review/ui.ts";
import { stepStatusLabel } from "../runenv/index.ts";
import type { SessionState } from "../sessions/index.ts";
import { SessionView, StatusBadge } from "../sessions/ui.ts";
import { TerminalButton } from "../terminal/ui.ts";
import { CardSecondOpinion } from "./card-second-opinion.tsx";

/** The card's header actions: back, its state, its issue and synced item, its PR and checks, the terminal. */
export function CardHeaderActions(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    card: Card;
    session: SessionState | null;
    withSync: boolean;
    onBack(): void;
  }>,
) {
  const t = useT();
  const { store, card, session } = props;
  return (
    <>
      <Button variant="outline" size="sm" onClick={props.onBack}>
        {t("cardUi.back")}
      </Button>
      {card.sessionStatus && <StatusBadge status={card.sessionStatus} />}
      {card.queued && <Badge variant="outline">{t("kanban.queued")}</Badge>}
      {card.issueRef && (
        <ActionButton
          variant="outline"
          size="sm"
          disabled={!issueUrl(card.issueRef)}
          disabledReason={t("cardUi.noIssueLink")}
          aria-label={t("issuesUi.openIssue", { issue: issueLabel(card.issueRef) })}
          onClick={() => store.openLink(issueUrl(card.issueRef as string) ?? "")}
        >
          {issueLabel(card.issueRef)}
        </ActionButton>
      )}
      {card.issueExternal && <ExternalSeal t={t} />}
      {props.withSync && card.externalUrl && (
        <ActionButton
          variant="outline"
          size="sm"
          onClick={() => store.openLink(card.externalUrl ?? "")}
        >
          {t("boardSyncUi.openItem")}
        </ActionButton>
      )}
      {props.withSync && card.externalGone && (
        <Badge variant="outline">{t("boardSyncUi.gone")}</Badge>
      )}
      {card.prState && <Badge variant="outline">{t(`pr.${card.prState}` as Key)}</Badge>}
      {card.checksState && (
        <Badge variant="outline">{t(`checks.${card.checksState}` as Key)}</Badge>
      )}
      {/* The worktree, resuming the card's session once Claude Code named it. */}
      {card.worktreePath && (!session || session.claudeSessionId) && (
        <TerminalButton
          store={store}
          hostId={props.hostId}
          target={{ cwd: card.worktreePath, claudeSessionId: session?.claudeSessionId ?? null }}
        />
      )}
    </>
  );
}

export type CardTab = "conversation" | "diff";

/** What goes above a card's files: its review, given the changes it shows. */
const reviewPanel =
  (store: AppStore, hostId: string, card: Card, secondOpinion: boolean) =>
  (changes: ChangesResult, refresh: () => Promise<void>, goToDrafts: () => void) => (
    <>
      <CardReview store={store} hostId={hostId} card={card} changes={changes} refresh={refresh} />
      {secondOpinion && (
        <CardSecondOpinion
          store={store}
          hostId={hostId}
          card={card}
          changes={changes}
          onReviewed={refresh}
          onGoToDrafts={goToDrafts}
        />
      )}
    </>
  );

/**
 * What the card did: Conversation or Diff, and under it the diff and the PR's comments, a check's
 * output, a step's conversation or the card's own. It always renders, so the conversation keeps
 * its place in the tree (a draft in its composer survives).
 */
export function CardWork(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    card: Card;
    tab: CardTab;
    onTab(tab: CardTab): void;
    /** The step opened from the timeline, and its session when it has one. */
    openedStep: StepRun | undefined;
    stepSession: SessionState | null;
    /** The card's own session. */
    session: SessionState | null;
    alwaysAllow: boolean;
    withReview: boolean;
    /** The host offers the second-opinion review (#1446). */
    withSecondOpinion: boolean;
  }>,
) {
  const t = useT();
  const { store, hostId, card, tab, openedStep, stepSession, session } = props;
  const cardId = card.id;
  // The PR's comments, read by their own list: the diff marks the files that have some (#4228).
  const [prComments, setPrComments] = useState<PrComment[]>([]);
  const tabButton = (name: CardTab, label: string) => (
    <Button
      variant="outline"
      size="sm"
      aria-pressed={tab === name}
      className="aria-pressed:bg-accent"
      onClick={() => props.onTab(name)}
    >
      {label}
    </Button>
  );
  /** What shows under the tabs: one element in one place, so the conversation keeps its place in the tree. */
  const view = () => {
    if (tab === "diff") {
      return (
        <div className="flex flex-col gap-5">
          {card.prUrl && props.withReview && (
            <PrComments
              store={store}
              hostId={hostId}
              cardId={cardId}
              moment={`${card.updatedAt}/${card.prState}`}
              onRead={setPrComments}
            />
          )}
          <ChangesPanel
            store={store}
            hostId={hostId}
            target={`card:${cardId}`}
            prComments={prComments}
            extra={reviewPanel(store, hostId, card, props.withSecondOpinion)}
          />
        </div>
      );
    }
    if (openedStep?.type === "check") {
      return (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground text-xs">
            {openedStep.exitCode === null
              ? stepStatusLabel(openedStep.status, t)
              : t("cardUi.exitCode", { code: openedStep.exitCode })}
          </p>
          <section aria-label={t("cardUi.checkOutput", { step: openedStep.stepId })}>
            {openedStep.output ? (
              <pre
                // biome-ignore lint/a11y/noNoninteractiveTabindex: long lines scroll sideways; focus lets the keyboard do it
                tabIndex={0} // NOSONAR: a region that scrolls must take focus, or the keyboard cannot scroll it (axe scrollable-region-focusable)
                className="overflow-x-auto rounded-md border bg-muted p-3 font-mono text-xs focus-visible:outline-2 focus-visible:outline-ring"
              >
                {openedStep.output}
              </pre>
            ) : (
              // `null` is a check that has not finished: nothing to say yet; "" is one that printed nothing.
              openedStep.output === "" && (
                <p className="text-muted-foreground text-sm">{t("cardUi.checkNoOutput")}</p>
              )
            )}
          </section>
        </div>
      );
    }
    const shown = openedStep && stepSession ? { step: openedStep, session: stepSession } : null;
    const conversation = shown?.session ?? session;
    if (!conversation)
      return <p className="text-muted-foreground text-sm">{t("cardUi.noSession")}</p>;
    return (
      <section
        // A named region, not a log: the conversation inside is the log, and logs do not nest (#2674).
        aria-label={
          shown
            ? t("cardUi.stepConversation", { step: shown.step.stepId })
            : t("cardUi.cardConversation")
        }
        className="card-chat"
      >
        <SessionView
          title={shown ? `${card.title} · ${shown.step.stepId}` : card.title}
          session={conversation}
          actions={store.sessionActions}
          t={store.i18n.t}
          nowMs={store.now()}
          focusRequestId={null}
          alwaysAllow={props.alwaysAllow}
        />
      </section>
    );
  };
  return (
    <>
      <div className="flex gap-2">
        {tabButton("conversation", t("cardUi.conversation"))}
        {tabButton("diff", t("cardUi.diff"))}
      </div>
      {view()}
    </>
  );
}
