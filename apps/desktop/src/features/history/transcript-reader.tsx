import type { HistoryMessage, HistorySessionSummary } from "@flightdeck/protocol";
import { Copy, History } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { awaitingApproval, toolLoader } from "@/features/sessions/index.ts";
import { Message, SessionHeader, SessionPane, Timeline, ToolRow } from "@/features/sessions/ui.ts";
import { useStoreState } from "@/lib/use-store";
import { cn } from "@/lib/utils";
import { ConfirmDialog, IconActionButton } from "@/shared/feedback/index.ts";
import { useBusy, useRetryFocus } from "@/shared/hooks/index.ts";
import { EmptyState, ErrorState, LoadingState, Note } from "@/shared/layout/index.ts";
import { basename, isInside } from "@/shared/lib/index.ts";
import { Markdown } from "@/shared/markdown/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { messageParts } from "../sessions/index.ts";
import { useLiveElsewhereGuard } from "../sessions/ui.ts";
import type { ReaderTarget } from "./store.ts";

/** Scrolling closer than this to the end loads the next page. */
const NEAR_END_PX = 80;
/** Within this of the bottom, the reader counts as at the end. */
const END_SLACK_PX = 24;

/** Adds `page` before or after `list`, skipping messages already there (pages may overlap). */
function merge(list: HistoryMessage[], page: HistoryMessage[], where: "before" | "after") {
  const seen = new Set(list.map((m) => m.uuid));
  const fresh = page.filter((m) => !seen.has(m.uuid));
  return where === "before" ? [...fresh, ...list] : [...list, ...fresh];
}

/** Read-only transcript from a host's history, in pages, with the chat's look. */
export function TranscriptReader(
  props: Readonly<{
    store: AppStore;
    target: ReaderTarget;
    hostName: string;
    /** The transcript became a managed session (already selected in the store). */
    onResumed(): void;
  }>,
) {
  const t = props.store.i18n.t;
  const { store, target } = props;
  const [session, setSession] = useState<HistorySessionSummary | null>(null);
  const [messages, setMessages] = useState<HistoryMessage[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [prev, setPrev] = useState<string | null>(null);
  const loading = useRef(false);
  /** Cursor of the latest page read forward: new lines are fetched from there and merged. */
  const lastAfter = useRef(target.cursor ?? "0");
  const atEnd = useRef(false);
  const focused = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  // At the end of what is loaded: the view stays there while messages arrive and the layout settles.
  const following = useRef(target.focusUuid === undefined && target.cursor === undefined);
  const lastHeight = useRef(0);
  const lastFirst = useRef<string | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);
  /** One resume at a time: a second press while the host answers would start a second session on the transcript (#5428). */
  const resuming = useBusy();
  const refocusContinue = useRef(false);
  // Continue is off while the host answers: a refused start gives it the focus once it is on, unless the person moved on.
  useEffect(() => {
    if (resuming.busy || !refocusContinue.current) return;
    refocusContinue.current = false;
    if (document.activeElement === document.body || document.activeElement === null) {
      continueButton.current?.focus();
    }
  }, [resuming.busy]);
  const continueButton = useRef<HTMLButtonElement>(null);
  const loadEarlier = useRef<HTMLButtonElement>(null);
  // A second `claude` on a conversation another terminal holds only after asking (#1705).
  const live = useLiveElsewhereGuard(store, target.hostId, target.claudeSessionId);
  /** The session's folder is on the host; `null` until it answers. */
  const [cwdExists, setCwdExists] = useState<boolean | null>(null);
  const [allowing, setAllowing] = useState(false);
  const host = useStoreState(store).hosts.find((h) => h.id === target.hostId);
  // Issue #606: a host that answers history.tool opens a stored tool call to its input and result.
  const toolLoad = toolLoader(
    // No arrow of its own here: what runs on a click is the lib's, covered there.
    store.hostRequest.bind(store),
    host?.hostInfo?.features,
    target.hostId,
    target.claudeSessionId,
  );
  const roots = host?.info?.allowedRoots ?? [];
  const [copied, setCopied] = useState(false);

  // Issue #227: the first page says what happened: loading, a session the host does not have, or a
  // request that failed (with Try again). The screen only opens on an online host.
  const [load, setLoad] = useState<"loading" | "missing" | "failed" | "ready">("loading");
  const [attempt, setAttempt] = useState(0);
  const retryFocus = useRetryFocus();
  /** Ends the wait of a Try again when the read it started answers. */
  const answered = useRef<(() => void) | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt reads the page again
  useEffect(() => {
    let live = true;
    setLoad("loading");
    // Opened on a hit or a cursor it starts there; opened plainly it starts on the latest messages.
    const latest = target.cursor === undefined && target.focusUuid === undefined;
    let reason: string | undefined;
    void store.history
      .get(target.hostId, target.claudeSessionId, target.cursor, latest, (why) => {
        reason = why;
      })
      .then((page) => {
        if (!live) return;
        // A Try again waits for this answer before it moves the focus.
        const done = answered.current;
        answered.current = null;
        if (!page) {
          setLoad(reason === "transcript_not_indexed" ? "missing" : "failed");
          done?.();
          return;
        }
        setLoad("ready");
        if (page.cursor !== undefined) lastAfter.current = page.cursor;
        // Asked for the latest messages and got a page with no cursor: the daemon predates `tail` and sent page one.
        if (latest && page.cursor === undefined) following.current = false;
        setSession(page.session);
        setCwdExists(page.cwdExists ?? null);
        setMessages(page.messages);
        setNext(page.nextCursor);
        atEnd.current = page.nextCursor === null;
        setPrev(page.prevCursor);
        done?.();
      });
    return () => {
      live = false;
    };
  }, [store, target, attempt]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the end moves when messages come in
  useLayoutEffect(() => {
    const box = log.current;
    if (!box) return;
    const first = messages[0]?.uuid;
    // Only at the real end of the transcript: a page that is not the last one must not drag the reader past it.
    if (following.current && atEnd.current) box.scrollTop = box.scrollHeight;
    else if (lastFirst.current !== undefined && first !== lastFirst.current) {
      // Older messages came in above what is being read: the view stays on the same message.
      box.scrollTop += box.scrollHeight - lastHeight.current;
    }
    lastFirst.current = first;
    lastHeight.current = box.scrollHeight;
  }, [messages]);
  // Images and code settle after the first paint and push the end down.
  // biome-ignore lint/correctness/useExhaustiveDependencies: new messages add elements to observe
  useLayoutEffect(() => {
    const box = log.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current && atEnd.current) box.scrollTop = box.scrollHeight;
      lastHeight.current = box.scrollHeight;
    });
    observer.observe(box);
    for (const child of Array.from(box.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [messages]);

  // Opens at the hit once its page is on screen.
  useEffect(() => {
    if (focused.current || !target.focusUuid || messages.length === 0) return;
    focused.current = true;
    const items = [...(log.current?.querySelectorAll<HTMLElement>("[data-uuid]") ?? [])];
    items.find((el) => el.dataset.uuid === target.focusUuid)?.scrollIntoView?.({ block: "center" });
  }, [target, messages]);

  const loadPage = async (cursor: string, where: "before" | "after") => {
    if (loading.current) return;
    loading.current = true;
    // The button that asked for older messages goes away with the last page: the focus must not go with it.
    const held = where === "before" && document.activeElement === loadEarlier.current;
    const page = await store.history.get(target.hostId, target.claudeSessionId, cursor);
    loading.current = false;
    if (!page) return;
    if (held && page.prevCursor === null) log.current?.focus();
    setMessages((list) => merge(list, page.messages, where));
    if (where === "after") {
      lastAfter.current = cursor;
      atEnd.current = page.nextCursor === null;
      setNext(page.nextCursor);
    } else setPrev(page.prevCursor);
  };

  const loadLatest = useRef(loadPage);
  loadLatest.current = loadPage;
  // Live: a session still being written grows at the end; read it again from the last forward
  // page and merge, without reloading what is on screen.
  useEffect(
    () =>
      store.onHistoryChanged((hostId, change) => {
        if (hostId !== target.hostId || change.claudeSessionId !== target.claudeSessionId) return;
        if (atEnd.current) void loadLatest.current(lastAfter.current, "after");
      }),
    [store, target],
  );

  const resume = async (force: boolean) => {
    setConfirming(false);
    const sessionId = await store.history.resume(target.hostId, target.claudeSessionId, force);
    if (sessionId) return props.onResumed();
    // The question that held the focus is gone: back to the button that opened it, once it is on again.
    refocusContinue.current = true;
  };
  /** Cancel closes the question and gives the focus back to Continue, which asked it. */
  const cancelConfirm = () => {
    setConfirming(false);
    continueButton.current?.focus();
  };

  // Continuing starts a session in the folder: one the host does not allow, or no longer has, cannot.
  const gone = session !== null && cwdExists === false;
  const outside = session !== null && !roots.some((root) => isInside(session.cwd, root));
  const blocked = gone || outside;
  // A call the person has not answered, in a conversation another terminal holds: nothing else says
  // it needs them (#1705). The end of the transcript only, and only while that `claude` is alive.
  const awaiting = live.held && next === null ? awaitingApproval(messages) : null;
  const whyKey = gone ? "reader.gone" : "reader.outside";
  const why = session ? t(whyKey, { folder: session.cwd }) : null;
  const title = session?.title ?? t("external.untitled");
  return (
    <SessionPane>
      {/* The holder adds no box (`contents`): every state of the reader sits in it, so the focus can move once Try again has been answered. */}
      <div ref={retryFocus.holder} className="contents">
        <SessionHeader
          title={title}
          // The header cuts a long title: its tooltip carries the whole of it (#5429).
          titleText={title}
          {...(session ? { subtitle: `${props.hostName} · ${basename(session.cwd)}` } : {})}
          {...(session
            ? {
                controls: (
                  <>
                    {session.maybeActive && (
                      <span className="text-status-needs-you text-xs">
                        {t("reader.maybeActive")}
                      </span>
                    )}
                    <Button
                      ref={continueButton}
                      size="sm"
                      disabled={blocked || resuming.busy}
                      // Two processes writing the same conversation corrupt it: ask first.
                      onClick={() =>
                        session.maybeActive || live.held
                          ? setConfirming(true)
                          : resuming.run(() => resume(false))
                      }
                    >
                      {t("reader.continue")}
                    </Button>
                    <IconActionButton
                      label={t("reader.copyCommand")}
                      onClick={() =>
                        void store.system
                          .copyText(`claude --resume ${target.claudeSessionId}`)
                          .then((ok) => setCopied(ok))
                      }
                    >
                      <Copy aria-hidden="true" />
                    </IconActionButton>
                    {/* Always in the page, so a screen reader announces what lands in it (#5200). */}
                    <output className="text-muted-foreground text-xs empty:sr-only">
                      {copied && t("reader.copied")}
                    </output>
                    {store.terminals.embedded(target.hostId) && (
                      <Button
                        variant="outline"
                        size="sm"
                        // Not while a start is pending: two writers on one conversation corrupt it.
                        disabled={blocked || resuming.busy}
                        onClick={() =>
                          live.guarded(() =>
                            store.terminals.openClaude(target.hostId, {
                              cwd: session.cwd,
                              claudeSessionId: target.claudeSessionId,
                            }),
                          )
                        }
                      >
                        {t("claudeHere.resume")}
                      </Button>
                    )}
                  </>
                ),
              }
            : {})}
        />
        {awaiting && (
          <Note>
            <output className="block text-status-needs-you">
              {t(awaiting === "plan" ? "reader.awaitingPlan" : "reader.awaitingQuestion")}
            </output>
          </Note>
        )}
        {session && blocked && (
          <Note>
            <p className="wrap-anywhere text-status-needs-you">{why}</p>
            {!gone && (
              <Button size="sm" variant="outline" onClick={() => setAllowing(true)}>
                {t("toast.allowRoot")}
              </Button>
            )}
          </Note>
        )}
        {allowing && session && (
          <ConfirmDialog
            message={t("toast.allowRootMessage", { host: props.hostName, folder: session.cwd })}
            confirmLabel={t("toast.allowRoot")}
            onCancel={() => setAllowing(false)}
            onConfirm={() => {
              setAllowing(false);
              void store.roster.allowRoot(target.hostId, session.cwd);
            }}
          />
        )}
        {live.dialog}
        {confirming && (
          <div className="m-3 flex flex-col gap-3 rounded-lg border border-status-needs-you/40 p-4 text-sm">
            <p>{t("reader.confirm")}</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => resuming.run(() => resume(true))}>
                {t("reader.continueAnyway")}
              </Button>
              <Button variant="outline" size="sm" onClick={cancelConfirm}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
        {load === "loading" && <LoadingState label={t("reader.loading")} />}
        {load === "missing" && (
          <EmptyState
            icon={History}
            title={t("reader.missing", { host: props.hostName })}
            action={
              <Button variant="outline" onClick={() => store.router.push({ name: "hub" })}>
                {t("reader.back")}
              </Button>
            }
          />
        )}
        {load === "failed" && (
          <ErrorState
            message={t("reader.failed", { host: props.hostName })}
            retryLabel={t("reader.retry")}
            onRetry={() =>
              void retryFocus.retry(
                () =>
                  new Promise<void>((done) => {
                    answered.current = done;
                    setAttempt((n) => n + 1);
                  }),
              )
            }
          />
        )}
        <Timeline
          role="log"
          aria-label={t("reader.transcript")}
          ref={log}
          onScroll={(e) => {
            const el = e.currentTarget;
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= END_SLACK_PX;
            lastHeight.current = el.scrollHeight;
            if (next && el.scrollTop + el.clientHeight >= el.scrollHeight - NEAR_END_PX) {
              void loadPage(next, "after");
            }
          }}
        >
          {prev && (
            <Button
              ref={loadEarlier}
              variant="outline"
              size="sm"
              className="self-center"
              onClick={() => void loadPage(prev, "before")}
            >
              {t("reader.loadPrevious")}
            </Button>
          )}
          {messages.map((m) => {
            const focused = m.uuid === target.focusUuid;
            if (m.kind !== "message") {
              return (
                <p
                  key={m.uuid}
                  data-uuid={m.uuid}
                  className="text-center text-muted-foreground text-xs"
                  aria-current={focused ? "true" : undefined}
                >
                  {m.text}
                </p>
              );
            }
            return (
              <Message
                key={m.uuid}
                from={m.role === "user" ? "user" : "assistant"}
                data-uuid={m.uuid}
                {...(focused ? { "aria-current": "true" as const } : {})}
                className={cn(focused && "ring-2 ring-ring")}
              >
                {m.role === "assistant"
                  ? messageParts(m.text).map((part, index, parts) =>
                      part.kind === "tool" ? (
                        <ToolRow
                          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a stored message do not move
                          key={index} // NOSONAR: the parts of a stored message do not move
                          name={part.name}
                          input={part.input}
                          label={t("reader.tool", { name: part.name })}
                          load={toolLoad(
                            m.uuid,
                            parts.slice(0, index).filter((p) => p.kind === "tool").length,
                          )}
                        />
                      ) : (
                        <Markdown
                          // biome-ignore lint/suspicious/noArrayIndexKey: same
                          key={index} // NOSONAR: the parts of a stored message do not move
                          text={part.text}
                        />
                      ),
                    )
                  : m.text}
              </Message>
            );
          })}
        </Timeline>
      </div>
    </SessionPane>
  );
}
