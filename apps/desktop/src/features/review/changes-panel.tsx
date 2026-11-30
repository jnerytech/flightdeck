import type { ChangesResult, DiffFile, PrComment, ReviewComment } from "@flightdeck/protocol";
import { reviewMessage } from "@flightdeck/protocol";
import { Check, Pencil, RotateCcw } from "lucide-react";
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import { useStoreSlice } from "@/lib/use-store";
import { cn } from "@/lib/utils";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { useBreakpoint, useRetryFocus } from "@/shared/hooks/index.ts";
import { Inline, LoadingState, Stack } from "@/shared/layout/index.ts";
import { composing, formatBytes } from "@/shared/lib/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { DiffView, showFileDiff } from "./diff-view.tsx";
import { prCommentsByPath, type Selection, select } from "./domain/review.ts";
import { FileSessions } from "./file-sessions.tsx";
import { ReviewList } from "./review-list.tsx";

// CodeMirror is ~800 KB of source and only opens with a file: it loads when an editor is opened.
const FileEditor = lazy(() => import("./file-editor.tsx").then((m) => ({ default: m.FileEditor })));

/** What the panel reads of the app's state: the host's status, for the line that says it dropped. */
const PANEL_KEYS = ["hosts"] as const;

/** How long the status line about a comment stays: 6 s, by the store's clock. */
const NOTICE_MS = 6000;

/** What the host offers to take back a revert: the file, when the offer ends and how long it lasts. */
interface Undo {
  path: string;
  until: number;
  seconds: number;
}

/** Where a comment goes, said above its box: the file, the line or lines, and "before" for the old side. */
function composerPlace(selection: Selection, t: ReturnType<typeof useT>): string {
  const lines =
    selection.start === selection.end
      ? t("changes.composerLine", { path: selection.path, line: selection.start })
      : t("changes.composerLines", {
          path: selection.path,
          from: selection.start,
          to: selection.end,
        });
  const side = selection.side === "old" ? t("changes.composerBefore") : "";
  return [lines, side].join(" ").trim();
}

/**
 * The Mudanças tab of a session or a card (phase 11): the files that changed with their diff,
 * comments on its lines kept as drafts until the review goes to the agent, revert with undo, a
 * plain editor and the sessions that wrote each file. It follows the disk through the host's
 * watcher.
 */
export function ChangesPanel(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    /** The review target: "session:" plus the Claude Code id, or "card:" plus the card id. */
    target: string;
    /**
     * Something above the files (a card's position against its base, its PR); gets the answer, and
     * `goToDrafts`, which puts the focus on the reviewer's first draft in the list below (#1496).
     */
    extra?: (
      changes: ChangesResult,
      refresh: () => Promise<void>,
      goToDrafts: () => void,
    ) => ReactNode;
    /** Where the collected review can be put to be edited and sent (a session's message box). */
    onCompose?: (text: string) => void;
    /** The PR's comments (a card's): the files that have some show how many, and lead to the first (#4228). */
    prComments?: readonly PrComment[];
  }>,
) {
  const t = useT();
  const { store, hostId, target } = props;
  const { hosts } = useStoreSlice(store, PANEL_KEYS);
  /** The host while it is offline: the diff on screen is the last one read (#4771). */
  const offlineHost = hosts.find((h) => h.id === hostId && h.status === "offline");
  const [changes, setChanges] = useState<ChangesResult | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [chosen, setChosen] = useState<"unified" | "split">("unified");
  // Two half-width columns do not fit a compact window: the diff stays in one column there, and
  // the choice comes back with the width.
  const compact = useBreakpoint() === "compact";
  const mode = compact ? "unified" : chosen;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [body, setBody] = useState("");
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const splitOffId = useId();
  const diffAnchor = useId();
  const panel = useRef<HTMLElement>(null);
  // Focus brings the draft into view: it sits after the whole diff (#1496). Once the drafts were
  // sent, the reviewer's first comment in the history is where they went.
  const goToDrafts = useCallback(() => {
    const list = panel.current;
    const target =
      list?.querySelector<HTMLElement>('[data-reviewer="draft"]') ??
      list?.querySelector<HTMLElement>("[data-reviewer]");
    target?.focus();
  }, []);
  /** The line button that started the comment, to give the focus back when the box closes. */
  const picker = useRef<HTMLElement | null>(null);
  const closeComposer = () => {
    setSelection(null);
    setBody("");
    const back = picker.current;
    picker.current = null;
    if (back?.isConnected) back.focus();
  };
  // Picking a line is the start of a comment: the box takes the focus, so the keys go on from there.
  useEffect(() => {
    if (selection) commentBox.current?.focus();
  }, [selection]);
  // What the last add, save or remove did, said in a polite status line; it fades after a while.
  // A new object for each, so the same words said twice are heard twice and the 6 s start over.
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const say = (text: string) => setNotice({ text });
  useEffect(() => {
    if (notice === null) return;
    return store.later(() => setNotice(null), NOTICE_MS);
  }, [store, notice]);
  // After a remove the pressed button is gone: the list (or the panel, when it is empty) takes the focus.
  const refocus = useRef(false);
  const [reverting, setReverting] = useState<string | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  /** The Revert button that opened the dialog, to give the focus back when it is cancelled or refused. */
  const opener = useRef<HTMLElement | null>(null);
  const undoRegion = useRef<HTMLDivElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  /** The offer goes: a focus inside it moves to the panel, so it is not lost to the page. */
  const dropUndo = useCallback(() => {
    if (undoRegion.current?.contains(document.activeElement)) panel.current?.focus();
    setUndo(null);
  }, []);
  const [editing, setEditing] = useState<string | null>(null);
  /** Try again on a refused first read: the diff replaces its button, so the focus goes into the tab (#5083). */
  const retryFocus = useRetryFocus();

  const loadComments = useCallback(async () => {
    const result = await store.hostCommand(hostId, "review.list", { target });
    if (result) setComments(result.comments);
    return result !== null;
  }, [store, hostId, target]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `comments` is the trigger
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const list = panel.current?.querySelector<HTMLElement>("[data-review-list]");
    (list ?? panel.current)?.focus();
  }, [comments]);

  // Counts the answers the screen took, so a read that was slow does not undo a newer one.
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    const result = await store.hostRequest(hostId, "changes.get", { target });
    if (mine !== latest.current) return;
    if (result.ok) {
      setChanges(result.data);
      setUnavailable(null);
    } else {
      setUnavailable(refusalText(result.code, result.message, t, result));
    }
    await loadComments();
  }, [store, hostId, target, loadComments, t]);

  // The first read, then every change the host sees on disk.
  useEffect(() => {
    void refresh();
    return store.watchChanges(hostId, target, (update) => {
      latest.current++;
      setChanges(update);
      setUnavailable(null);
      void loadComments();
    });
  }, [store, hostId, target, refresh, loadComments]);

  // The offer to undo a revert ends 30 s after it, by the store's clock.
  const until = undo?.until ?? null;
  useEffect(() => {
    if (until === null) return;
    return store.later(dropUndo, Math.max(0, until - store.now()));
  }, [store, until, dropUndo]);
  // The confirmation leaves the focus where the reverted file's row is going away: the offer takes it.
  useEffect(() => {
    if (until === null) return;
    const now = document.activeElement;
    // A dialog still on its way out holds the focus too: the offer takes it from there.
    if (
      !now ||
      now === document.body ||
      now === panel.current ||
      now === opener.current ||
      now.closest("[role=alertdialog]")
    ) {
      undoButton.current?.focus();
    }
    opener.current = null;
  }, [until]);

  const onPick = (path: string, side: ReviewComment["side"], line: number, extend: boolean) => {
    if (!selection && document.activeElement instanceof HTMLElement) {
      picker.current = document.activeElement;
    }
    setSelection((current) => select(current, path, side, line, extend));
  };

  // A ref too: Ctrl+Enter twice in one event sees the first before React renders it (#4770).
  const adding = useRef(false);
  const [addPending, setAddPending] = useState(false);
  const addComment = async () => {
    if (!selection || !body.trim() || adding.current) return;
    adding.current = true;
    setAddPending(true);
    let added: unknown;
    try {
      added = await store.hostCommand(hostId, "review.add", {
        target,
        path: selection.path,
        side: selection.side,
        lineStart: selection.start,
        lineEnd: selection.end,
        body: body.trim(),
      });
    } finally {
      // Free before the list reloads: the next comment must not wait for a slow list.
      adding.current = false;
      setAddPending(false);
    }
    if (!added) return;
    closeComposer();
    say(t("changes.commentAdded"));
    await loadComments();
  };

  /** Whether the host took the new text: a refused save leaves the edit box open for the person. */
  const updateComment = async (id: string, text: string) => {
    const saved = await store.hostCommand(hostId, "review.update", { id, body: text });
    if (saved) say(t("changes.commentSaved"));
    await loadComments();
    return saved !== null;
  };

  const removeComment = async (id: string) => {
    const removed = await store.hostCommand(hostId, "review.remove", { id });
    if (removed) {
      say(t("changes.commentRemoved"));
      refocus.current = true;
    }
    // No new list, no render to focus after: the flag must not wait for a later one.
    if (!(await loadComments())) refocus.current = false;
  };

  const send = async () => {
    const sent = await store.hostCommand(hostId, "review.send", {
      target,
      language: t.lang,
    });
    if (!sent) return;
    store.success(t(`changes.sentVia.${sent.via}`));
    if (sent.via === "copy") await store.system.copyText(sent.text);
    await loadComments();
  };

  const revert = async (path: string) => {
    setReverting(null);
    const done = await store.hostCommand(hostId, "changes.revert", { target, path, confirm: true });
    if (!done) return;
    const until = Date.parse(done.undoUntil);
    setUndo({ path, until, seconds: Math.max(1, Math.round((until - store.now()) / 1000)) });
    await refresh();
  };

  const undoRevert = async (path: string) => {
    const done = await store.hostCommand(hostId, "changes.undoRevert", {
      target,
      path,
      confirm: true,
    });
    dropUndo();
    if (!done) return;
    store.success(t("changes.undone", { path }));
    await refresh();
  };

  const where = selection ? composerPlace(selection, t) : "";

  const blank = body.trim() === "";
  const composer = selection && (
    <form aria-label={t("changes.composer")} className="flex flex-col gap-2 rounded-md border p-3">
      <p className="min-w-0 wrap-anywhere font-mono text-xs">{where}</p>
      <Textarea
        ref={commentBox}
        aria-label={t("changes.commentLabel")}
        value={body}
        className="min-h-16"
        onChange={(e) => setBody(e.target.value)}
        aria-describedby={hintId}
        onKeyDown={(e) => {
          if (composing(e.nativeEvent)) return;
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void addComment();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closeComposer();
          }
        }}
      />
      <p id={hintId} className="text-muted-foreground text-xs">
        {blank ? t("changes.commentBlank") : t("changes.commentShortcut")}
      </p>
      <div className="flex gap-2">
        <ActionButton
          type="button"
          size="sm"
          disabled={blank}
          pending={addPending}
          aria-describedby={hintId}
          onClick={() => void addComment()}
        >
          {t("changes.addComment")}
        </ActionButton>
        <Button type="button" variant="outline" size="sm" onClick={closeComposer}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );

  const fileRow = (file: DiffFile, root: string, index: number) => (
    <li key={`${file.path}:${file.uncommitted}`}>
      <Inline>
        <Button
          variant="link"
          size="xs"
          className="h-auto min-w-0 whitespace-normal break-all text-start font-mono"
          aria-label={t(file.uncommitted ? "changes.showDiffUncommitted" : "changes.showDiff", {
            path: file.path,
          })}
          onClick={() => showFileDiff(diffAnchor, index)}
        >
          {file.path}
        </Button>
        {!file.secret && (
          <span className="text-muted-foreground text-xs tabular-nums">
            {file.tooLarge && file.additions + file.deletions === 0 && file.bytes !== undefined
              ? formatBytes(file.bytes)
              : `+${file.additions} −${file.deletions}`}
          </span>
        )}
        <Badge variant="outline">{t(`changes.status.${file.status}`)}</Badge>
        {file.secret && <Badge variant="outline">{t("changes.secret")}</Badge>}
        {file.binary && <Badge variant="outline">{t("changes.binary")}</Badge>}
        {file.tooLarge && <Badge variant="outline">{t("changes.tooLarge")}</Badge>}
        {file.uncommitted && (
          <Badge variant="outline" className="text-status-needs-you">
            {t("diff.uncommitted")}
          </Badge>
        )}
        <span className="ml-auto flex shrink-0">
          {!file.binary && !file.secret && file.status !== "deleted" && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t("changes.edit", { path: file.path })}
              onClick={() => setEditing(file.path)}
            >
              <Pencil aria-hidden="true" className="size-4" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            aria-label={t("changes.revert", { path: file.path })}
            onClick={(event) => {
              opener.current = event.currentTarget;
              setReverting(file.path);
            }}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
          </Button>
          <FileSessions store={store} hostId={hostId} root={root} path={file.path} />
        </span>
      </Inline>
    </li>
  );

  if (unavailable !== null && changes === null) {
    return (
      <div
        ref={retryFocus.holder}
        tabIndex={-1}
        className="focus-visible:outline-2 focus-visible:outline-ring"
      >
        <section aria-label={t("changes.region")}>
          <Stack gap={2}>
            <InlineNotice tone="error">
              {t("changes.unavailable", { reason: unavailable })}
            </InlineNotice>
            <div>
              <ActionButton variant="outline" size="sm" onClick={() => retryFocus.retry(refresh)}>
                {t("changes.retry")}
              </ActionButton>
            </div>
          </Stack>
        </section>
      </div>
    );
  }
  if (changes === null) {
    return <LoadingState label={t("changes.loading")} />;
  }
  // A file can be shown in the folder only where the host's paths are the machine's own.
  const folder = store.system.canOpenPaths(hostId)
    ? {
        onShowInFolder: (file: DiffFile) =>
          void store.system.revealPath(hostId, `${changes.root}/${file.path}`),
      }
    : {};
  return (
    <div
      ref={retryFocus.holder}
      tabIndex={-1}
      className="focus-visible:outline-2 focus-visible:outline-ring"
    >
      <section
        ref={panel}
        aria-label={t("changes.region")}
        tabIndex={-1}
        className="relative flex flex-col gap-4 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {unavailable !== null && (
          <InlineNotice tone="error">
            {t("changes.refreshFailed", { reason: unavailable })} {t("changes.staleHint")}
          </InlineNotice>
        )}
        {offlineHost && (
          <InlineNotice>{t("changes.hostOffline", { host: offlineHost.name })}</InlineNotice>
        )}
        {props.extra?.(changes, refresh, goToDrafts)}
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton variant="outline" size="sm" onClick={() => refresh()}>
            {t("changes.refresh")}
          </ActionButton>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={mode === "unified"}
            className="aria-pressed:bg-accent aria-pressed:font-semibold"
            onClick={() => setChosen("unified")}
          >
            {mode === "unified" && <Check aria-hidden="true" className="size-4" />}
            {t("diff.unified")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={mode === "split"}
            aria-describedby={compact ? splitOffId : undefined}
            className="aria-pressed:bg-accent aria-pressed:font-semibold"
            disabled={compact}
            onClick={() => setChosen("split")}
          >
            {mode === "split" && <Check aria-hidden="true" className="size-4" />}
            {t("diff.split")}
          </Button>
          {/* In the flow, not hung under the button: at 390 px a hanging line has no room to the right. */}
          {compact && (
            <p id={splitOffId} className="w-full text-muted-foreground text-xs">
              {t("diff.splitOff")}
            </p>
          )}
        </div>
        {/* The words sit in a status line that is in the page before they arrive; the button stays out of it. */}
        <div
          ref={undoRegion}
          className={cn("flex items-center gap-2 text-sm", undo === null && "sr-only")}
        >
          <output className="min-w-0 wrap-anywhere">
            {undo &&
              `${t("changes.reverted", { path: undo.path })} ${t("changes.undoFor", { n: undo.seconds })}`}
          </output>
          {undo && (
            <ActionButton
              ref={undoButton}
              variant="outline"
              size="sm"
              onClick={() => undoRevert(undo.path)}
            >
              {t("changes.undo")}
            </ActionButton>
          )}
        </div>
        {changes.files.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("changes.empty")}</p>
        ) : (
          <>
            <ul aria-label={t("diff.changedFiles")} className="flex flex-col gap-1 text-sm">
              {changes.files.map((file, index) => fileRow(file, changes.root, index))}
            </ul>
            <DiffView
              files={changes.files}
              mode={mode}
              selection={selection}
              onPick={onPick}
              composer={composer}
              anchor={diffAnchor}
              prComments={prCommentsByPath(props.prComments ?? [])}
              {...folder}
            />
          </>
        )}
        {/* Always in the page, so a screen reader is already listening when the words arrive. */}
        <output className={cn("text-muted-foreground text-sm", notice === null && "sr-only")}>
          {notice?.text}
        </output>
        {comments.length > 0 && (
          <ReviewList
            comments={comments}
            onUpdate={updateComment}
            onRemove={removeComment}
            onSend={send}
            {...(props.onCompose
              ? {
                  onCompose: () =>
                    props.onCompose?.(
                      reviewMessage(
                        comments.filter((c) => c.state === "draft"),
                        t.lang,
                      ),
                    ),
                }
              : {})}
          />
        )}
        {reverting && (
          <ConfirmDialog
            message={`${t("changes.revertTitle", { path: reverting })} ${
              changes.base
                ? t("changes.revertMessageBase", { base: changes.base })
                : t("changes.revertMessageHead")
            }`}
            confirmLabel={t("changes.revertConfirm")}
            destructive
            // The row that opened the dialog goes with a revert: keep the focus where it is until the
            // offer to undo takes it; a cancel or a refusal puts it back on the button.
            onRestoreFocus={() => {
              // The offer to undo may hold the focus already: the row this came from is going away.
              if (undoRegion.current?.contains(document.activeElement)) return;
              (opener.current?.isConnected ? opener.current : panel.current)?.focus();
            }}
            onConfirm={() => void revert(reverting)}
            onCancel={() => setReverting(null)}
          />
        )}
        {editing && (
          <Suspense fallback={null}>
            <FileEditor
              store={store}
              hostId={hostId}
              target={target}
              path={editing}
              onSaved={() => void refresh()}
              onClose={() => setEditing(null)}
            />
          </Suspense>
        )}
      </section>
    </div>
  );
}
