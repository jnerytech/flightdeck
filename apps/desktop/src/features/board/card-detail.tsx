import type { StepRun, WorkflowInfo } from "@flightdeck/protocol";
import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CardSyncLog } from "@/features/board/board-sync";
import { CardAdjustment, CardRuns } from "@/features/board/card-adjustment";
import { CardArena } from "@/features/board/card-arena";
import { CardFields } from "@/features/board/card-fields";
import { CardMergePr } from "@/features/board/card-merge-pr";
import { CardPins } from "@/features/board/card-pins";
import { CardRunForm } from "@/features/board/card-run-form";
import { CardHeaderActions, type CardTab, CardWork } from "@/features/board/card-work";
import { CheckLoopPanel } from "@/features/board/check-loop-panel";
import { PostMortem } from "@/features/board/post-mortem";
import { RunAgain } from "@/features/board/run-again";
import { PrWatchPanel } from "@/features/watch/ui.ts";
import { useT } from "@/i18n/context";
import { reasonText, refusalText } from "@/i18n/errors";
import { useStoreSlice } from "@/lib/use-store";
import { cn } from "@/lib/utils";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { EmptyState, ErrorState, LoadingState, Page, Stack } from "@/shared/layout/index.ts";
import { type AppStore, sessionKey } from "../../lib/app-store.ts";
import type { HostResult } from "../../lib/kernel.ts";
import { useSessionState } from "../../lib/use-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { usd } from "../costs/index.ts";
import { GateCard, RunPanel, RunTimeline } from "../runenv/ui.ts";
import { CardConflicts } from "./card-conflicts.tsx";
import { CardDeps } from "./card-deps.tsx";
import { projectCards } from "./domain/board.ts";
import { conversationShown } from "./domain/card-conversation.ts";
import { canMergeCardPr } from "./domain/card-merge-pr-model.ts";
import { opensOnChanges } from "./domain/card-next-step.ts";
import { useCardCosts } from "./use-card-costs.ts";

const CARDDETAIL_KEYS = ["runs", "personas", "hosts", "cards", "projects"] as const;

/** A refused lookup: its code and text, to say why the card could not be read. */
type Refused = Extract<HostResult<unknown>, { ok: false }>;

/** One card: description, runs, the active run's conversation, its diff and the actions. */
export const CardDetail = memo(function CardDetail(props: {
  store: AppStore;
  hostId: string;
  cardId: string;
  /** Opened from the menu's Edit…: the title field takes focus. */
  edit?: boolean;
  /** Opens Settings, section Assistant (the wand found no provider). */
  onOpenSettings(): void;
  onBack(): void;
  /** Opens another card of the project (the post-mortem that was just started). */
  onOpenCard(cardId: string): void;
  /** Opens the project's Workflows page (issue #1219: a failed run whose file is the problem). */
  onOpenWorkflows(project: { id: string; name: string }): void;
}) {
  const t = useT();
  const { store, hostId, cardId } = props;
  const state = useStoreSlice(store, CARDDETAIL_KEYS);
  const card = state.cards[sessionKey(hostId, cardId)];
  /** A finished run opens on its changes, once (#1197): at the first paint when the card is known. */
  const [tab, setTab] = useState<CardTab>(() =>
    card && opensOnChanges(card) ? "diff" : "conversation",
  );
  /** The card the page chose its first tab for; one that arrives later is chosen for in the effect. */
  const firstTab = useRef<string | null>(card ? cardId : null);
  useEffect(() => {
    if (!card || firstTab.current === cardId) return;
    firstTab.current = cardId;
    if (opensOnChanges(card)) setTab("diff");
  }, [card, cardId]);
  const sessionId = card?.sessionId ?? null;
  const host = state.hosts.find((h) => h.id === hostId);
  const has = (feature: string) => hasFeature(host?.hostInfo?.features, feature, false);
  const alwaysAllow = has("rules");
  const withCosts = has("costs");
  const withReview = has("review");
  const withArena = has("arena");
  const withDeps = has("deps");
  const withSync = has("boardsync");
  const withRoi = has("roi");
  const withPersonas = has("personas");
  const withWatch = has("watch");
  const withMergePr = has("cardPrMerge");
  /** The Merge PR confirm is open (issue #1196). */
  const [mergeOpen, setMergeOpen] = useState(false);
  const runId = card?.workflowRunId ?? null;
  const run = runId ? state.runs[sessionKey(hostId, runId)] : undefined;
  /** Step opened from the timeline: its conversation or its check output. */
  const [opened, setOpened] = useState<{ stepId: string; attempt: number } | null>(null);
  /** Every workflow of the project's base branch, as the host reads it. */
  const [allWorkflows, setAllWorkflows] = useState<WorkflowInfo[]>([]);
  /** The ones the card can start with: trusted and valid. */
  const workflows = allWorkflows.filter((w) => w.trusted && w.errors.length === 0);
  /** The host has answered `workflow.list`: until then an empty list means nothing. */
  const [workflowsKnown, setWorkflowsKnown] = useState(false);
  const projectId = card?.projectId ?? "";
  const openedStep = run?.steps.find(
    (s) => s.stepId === opened?.stepId && s.attempt === opened.attempt,
  );
  const openedSession = useSessionState(store, sessionKey(hostId, openedStep?.sessionId ?? ""));
  const stepSession = openedStep?.sessionId ? openedSession : null;
  const cardSession = useSessionState(store, sessionKey(hostId, sessionId ?? ""));
  const session = sessionId ? cardSession : null;

  // Again whenever the card or its run moves on.
  const cardMoment = `${card?.updatedAt}/${run?.status}/${run?.steps.length}`;
  const { cardCost, runCost } = useCardCosts(store, hostId, cardId, runId, withCosts, cardMoment);

  useEffect(() => {
    // The project is known once the card is (a direct route loads it).
    if (!projectId) return;
    void store.hostCommand(hostId, "workflow.list", { projectId }).then((result) => {
      setAllWorkflows(result?.workflows ?? []);
      setWorkflowsKnown(result !== null);
    });
  }, [store, hostId, projectId]);

  /** The host's refusal to read the card's run, with the run it was for: a run that loads clears it. */
  const [runRefused, setRunRefused] = useState<{ key: string; refused: Refused } | null>(null);
  const [runReads, setRunReads] = useState(0);
  const runKey = runId ? sessionKey(hostId, runId) : null;
  // The run follows run.updated; this fetch covers a run that changed before the app watched. A
  // refusal is told next to the run and raises no banner: the page explains it itself (#4654).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `runReads` only asks again, after Try again
  useEffect(() => {
    if (!runId || !runKey) return;
    let live = true;
    void store.hostRequest(hostId, "run.get", { runId }).then((result) => {
      if (live) setRunRefused(result.ok ? null : { key: runKey, refused: result });
    });
    return () => {
      live = false;
    };
  }, [store, hostId, runId, runKey, runReads]);
  const runUnreadable = !run && runRefused?.key === runKey ? runRefused.refused : null;

  // The conversation is the regular session view: selecting the session subscribes to it.
  useEffect(() => {
    if (sessionId) store.subscriptions.select(hostId, sessionId);
  }, [store, hostId, sessionId]);

  // A route straight to a card (a link, a notification) has not loaded its board: ask the host.
  const missing = card === undefined;
  /**
   * What the host answered the lookup for a card (#2599): until then the page loads. A card the host
   * does not have is gone; any other refusal is a card that could not be read, with its reason (#4478).
   */
  const [lookup, setLookup] = useState<{ key: string; refused: Refused | null } | null>(null);
  /** Counts the lookups: an answer that comes after a newer one was sent is dropped. */
  const lookups = useRef(0);
  const { holder: lookupHolder, retry: retryLookup } = useRetryFocus();
  /** Try again is asking: the failure block stays, so the focus stays on its button. */
  const [retrying, setRetrying] = useState(false);
  const key = sessionKey(hostId, cardId);
  const asked = lookup?.key === key;
  const refused = asked ? lookup.refused : null;
  const askHost = async () => {
    lookups.current += 1;
    const mine = lookups.current;
    const result = await store.hostRequest(hostId, "card.get", { cardId });
    if (mine !== lookups.current) return;
    // A host before v0.37.22 sends the code `not_found` alone, with no reason.
    const gone =
      result.ok ||
      result.reason === "card_not_found" ||
      (result.reason === undefined && result.code === "not_found");
    setLookup({ key, refused: gone ? null : result });
    setRetrying(false);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `askHost` is made anew each render; the lookup restarts with the card
  useEffect(() => {
    if (!missing) return;
    void askHost();
    return () => {
      lookups.current += 1;
    };
  }, [store, hostId, cardId, missing, key]);

  if (!card) {
    // One holder for the three states, so the focus has a place to go when Try again removes its button (#4811).
    const held = (body: ReactNode) => (
      <div
        ref={lookupHolder}
        tabIndex={-1}
        className="focus-visible:outline-2 focus-visible:outline-ring"
      >
        {body}
      </div>
    );
    if (!asked) return held(<LoadingState label={t("cardUi.loadingTitle")} />);
    if (refused !== null) {
      return held(
        <Stack gap={3}>
          <ErrorState
            message={
              retrying
                ? t("cardUi.loadingTitle")
                : `${t("cardUi.readFailed")} ${refusalText(refused.code, refused.message, t, refused)}`
            }
            retryLabel={t("cardUi.retry")}
            onRetry={() => {
              if (retrying) return;
              setRetrying(true);
              void retryLookup(askHost);
            }}
          />
          <Button variant="outline" className="self-start" onClick={props.onBack}>
            {t("cardUi.back")}
          </Button>
        </Stack>,
      );
    }
    return held(
      <EmptyState
        title={t("cardUi.notFound")}
        action={
          <Button variant="outline" onClick={props.onBack}>
            {t("cardUi.back")}
          </Button>
        }
      />,
    );
  }

  /** The steps of the run that wait at a gate for the person (#227). */
  const waiting =
    run?.steps.filter((step) => step.type === "gate" && step.status === "waiting") ?? [];
  const openStep = (step: StepRun) => {
    setTab("conversation");
    setOpened({ stepId: step.stepId, attempt: step.attempt });
    if (step.sessionId) store.subscriptions.select(hostId, step.sessionId);
  };

  /**
   * The conversation is on show: it takes what is left of the pane. The page always fills (#249):
   * a page that switched to fill mounted its body again, and lost what was typed in it.
   */
  const chatShown = conversationShown({ tab, openedStep, stepSession, session, sessionId });
  return (
    <Page
      fill
      title={card.title}
      subtitle={
        cardCost !== null ? (
          <span>
            {t("session.cost")}{" "}
            <output aria-label={t("cardUi.cost")}>{usd(cardCost, t.lang)}</output>
          </span>
        ) : undefined
      }
      actions={
        <CardHeaderActions
          store={store}
          hostId={hostId}
          card={card}
          session={session}
          withSync={withSync}
          onBack={props.onBack}
        />
      }
    >
      <div className={cn("flex flex-col gap-5", chatShown ? "pane-fill" : "max-w-4xl")}>
        {/* Once the conversation shows, everything above it is a pane of its own that scrolls by
            itself, so the page body never scrolls around the conversation's timeline (#641). The
            same element either way: what was typed in it stays (#249). */}
        <section
          data-slot="card-info"
          data-split={chatShown}
          aria-label={chatShown ? t("cardUi.infoPane") : undefined}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a pane that scrolls takes focus, so the keyboard reaches it
          tabIndex={chatShown ? 0 : undefined} // NOSONAR: a region that scrolls must take focus, or the keyboard cannot scroll it (axe scrollable-region-focusable)
          className="card-info"
        >
          {card.notice && (
            <InlineNotice>
              {reasonText(t, card.notice, card.noticeReason, card.noticeParams)}
            </InlineNotice>
          )}
          {/* Issue #227: a gate waiting for the person is the first thing on the card, not under the form. */}
          {run &&
            waiting.map((step) => (
              <GateCard
                key={`${step.stepId}/${step.attempt}`}
                step={step}
                onRespond={(gate, decision, note) =>
                  store.respondGate(hostId, { runId: run.id, ...gate }, decision, note)
                }
              />
            ))}
          <PostMortem
            store={store}
            hostId={hostId}
            card={card}
            run={run ?? null}
            claudeSessionId={session?.claudeSessionId ?? null}
            workflows={workflowsKnown ? workflows : null}
            onOpenCard={props.onOpenCard}
          />
          {/* How it runs, then the details, then what the card waits for: the card's next step
              (Start, Stop, Open PR) is the first thing on it, not under the form (#732). */}
          <CardArena
            store={store}
            hostId={hostId}
            card={card}
            enabled={withArena}
            personas={withPersonas}
            moment={cardMoment}
            personaName={(id) =>
              state.personas[hostId]?.find((p) => p.id === id)?.name ??
              store.personas.global.list().find((p) => p.id === id)?.name ??
              id
            }
          >
            {(arena) => (
              <>
                <CardRunForm
                  store={store}
                  hostId={hostId}
                  card={card}
                  features={{
                    bg: has("bg"),
                    watch: withWatch,
                    secondOpinion: has("cardReview"),
                    prDetect: has("prDetect"),
                  }}
                  tab={tab}
                  arenaStart={arena.start}
                  onDiscarded={props.onBack}
                  canMerge={withMergePr && canMergeCardPr(card)}
                  gateWaiting={waiting.length > 0}
                  onMerge={() => setMergeOpen(true)}
                  onShowDiff={() => setTab("diff")}
                />
                {withMergePr && (
                  <CardMergePr
                    store={store}
                    hostId={hostId}
                    card={card}
                    open={mergeOpen}
                    onOpenChange={setMergeOpen}
                  />
                )}
                {withWatch && card.prUrl && (
                  <PrWatchPanel store={store} hostId={hostId} cardId={cardId} />
                )}
                {card.worktreePath && has("runenv") && (
                  <RunPanel
                    key={`${hostId}:${card.id}`}
                    store={store}
                    hostId={hostId}
                    card={card}
                  />
                )}
                {arena.view}
              </>
            )}
          </CardArena>
          <CardFields
            store={store}
            hostId={hostId}
            card={card}
            {...(props.edit !== undefined ? { edit: props.edit } : {})}
            withRoi={withRoi}
            onOpenSettings={props.onOpenSettings}
          />
          {has("cardPins") && (
            <CardPins
              store={store}
              hostId={hostId}
              card={card}
              path={state.projects[hostId]?.find((p) => p.id === card.projectId)?.path ?? null}
              library={has("knowledge")}
            />
          )}
          <CardConflicts card={card} onOpenCard={props.onOpenCard} />
          {withDeps && (
            <CardDeps
              store={store}
              hostId={hostId}
              card={card}
              cards={projectCards(state, hostId, card.projectId)}
              workflows={workflows}
            />
          )}
          <CardAdjustment
            store={store}
            hostId={hostId}
            cardId={cardId}
            {...(card.worktreePath ? { cwd: card.worktreePath } : {})}
            onOpenSettings={props.onOpenSettings}
          />
          <CardRuns runs={card.runs} formatDateTime={(iso) => store.formatDateTime(iso)} />
          {runUnreadable && (
            <ErrorState
              message={`${t("cardUi.runReadFailed")} ${refusalText(runUnreadable.code, runUnreadable.message, t, runUnreadable)}`}
              retryLabel={t("cardUi.retry")}
              onRetry={() => setRunReads((n) => n + 1)}
            />
          )}
          {run && (
            <RunTimeline
              run={run}
              formatTime={(iso) => store.formatTime(iso)}
              costUsd={runCost}
              onOpenStep={openStep}
              action={
                <RunAgain
                  store={store}
                  hostId={hostId}
                  cardId={cardId}
                  run={run}
                  workflow={allWorkflows.find((w) => w.name === run.workflowName)}
                  known={workflowsKnown}
                  onOpenWorkflows={() =>
                    props.onOpenWorkflows({
                      id: card.projectId,
                      name:
                        state.projects[hostId]?.find((p) => p.id === card.projectId)?.name ?? "",
                    })
                  }
                />
              }
            />
          )}
          {withSync && card.externalUrl && (
            <CardSyncLog store={store} hostId={hostId} cardId={cardId} />
          )}
          {/* Issue #1361: last in the details, so its height moves nothing already on the card
              (a field's reason pushed under the status bar in the 640x800 print). */}
          {withWatch && card.checkLoop && (
            <CheckLoopPanel store={store} hostId={hostId} card={card} near={host?.hostInfo?.near} />
          )}
        </section>
        <CardWork
          store={store}
          hostId={hostId}
          card={card}
          tab={tab}
          onTab={setTab}
          openedStep={openedStep}
          stepSession={stepSession}
          session={session}
          alwaysAllow={alwaysAllow}
          withReview={withReview}
          withSecondOpinion={has("cardReview")}
        />
      </div>
    </Page>
  );
});
