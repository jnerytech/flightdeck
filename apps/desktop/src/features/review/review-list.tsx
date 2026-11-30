import type { ReviewComment } from "@flightdeck/protocol";
import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/context";
import { ActionButton } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Inline, Stack } from "@/shared/layout/index.ts";
import { FindingSeverity } from "./finding-severity.tsx";

/** The review's comments: drafts to edit or remove, then the ones already sent as history. */
export function ReviewList(
  props: Readonly<{
    comments: ReviewComment[];
    /** `false` (or a promise of it) says the host refused the text: the edit box stays open. */
    onUpdate(id: string, body: string): Promise<boolean> | boolean | undefined;
    /** A returned promise keeps Remove and Dismiss busy until the host answers, so a second press sends nothing (#4806). */
    onRemove(id: string): void | Promise<void>;
    /** A returned promise keeps Send review busy until the host answers, so a second press sends nothing (#4770). */
    onSend(): void | Promise<void>;
    /** Puts the review in the message box instead of sending it; absent where there is none. */
    onCompose?: () => void;
  }>,
) {
  const t = useT();
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const drafts = props.comments.filter((c) => c.state === "draft").length;
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  /** The comment whose edit just ended: its pencil gets the focus back. */
  const back = useRef<string | null>(null);
  const blankId = useId();
  const editingId = editing?.id ?? null;
  const blank = editing !== null && editing.body.trim() === "";
  // The edit box takes the focus when it opens; when it closes, the pencil that opened it does,
  // since the button that was pressed (Save, Cancel) is gone from the page.
  useEffect(() => {
    if (editingId !== null) {
      box.current?.focus();
      return;
    }
    const id = back.current;
    back.current = null;
    if (id === null) return;
    for (const pencil of list.current?.querySelectorAll<HTMLElement>("[data-edit]") ?? []) {
      if (pencil.dataset.edit === id) pencil.focus();
    }
  }, [editingId]);
  // Send review goes with the last draft: once the host answered and took the review, a focus that
  // fell to the page goes to the list, where the sent comments are (#5247). A focus moved on stays.
  // It is checked when the send settles, not when the drafts change, so a refused send, or a later
  // removal of the last draft, does not move the focus.
  const sentFocus = useRef(false);
  const [settled, setSettled] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `settled` is the trigger; `drafts` is read as of that render
  useEffect(() => {
    if (!sentFocus.current) return;
    sentFocus.current = false;
    if (drafts === 0 && focusLost()) list.current?.focus();
  }, [settled]);
  const endEdit = (id: string) => {
    back.current = id;
    setEditing(null);
  };
  return (
    <section className="flex flex-col gap-2">
      <ul
        ref={list}
        aria-label={t("changes.list")}
        data-review-list
        tabIndex={-1}
        className="flex flex-col gap-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        {props.comments.map((comment) => {
          const where =
            comment.lineStart === comment.lineEnd
              ? t("changes.lines", { line: comment.lineStart })
              : t("changes.linesRange", { from: comment.lineStart, to: comment.lineEnd });
          return (
            <li
              key={comment.id}
              // A reviewer comment is where Go to the drafts puts the focus (#1496). The outline is
              // on :focus, not :focus-visible: after a mouse click on that button, Chrome would not
              // mark the draft it went to.
              {...(comment.author === "reviewer"
                ? { "data-reviewer": comment.state, tabIndex: -1 }
                : {})}
              className="flex flex-col gap-1 rounded-md border p-3 text-sm focus:outline-2 focus:outline-ring"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 wrap-anywhere font-mono text-xs">{`${comment.path} · ${where}`}</span>
                <Badge variant="outline">
                  {t(comment.state === "draft" ? "changes.draft" : "changes.sent")}
                </Badge>
                {comment.author === "reviewer" && (
                  <Badge variant="outline">{t("secondOpinion.reviewer")}</Badge>
                )}
                {comment.severity && <FindingSeverity severity={comment.severity} />}
                {comment.outdated && (
                  <Badge
                    variant="outline"
                    title={t("changes.outdatedHint")}
                    className="text-status-needs-you"
                  >
                    {t("changes.outdated")}
                  </Badge>
                )}
              </div>
              {comment.quote.trim() === "" ? (
                // A blank line quoted as code is an empty grey bar that reads as a failed load (#1497).
                <p className="text-muted-foreground text-xs italic">
                  {t(
                    comment.lineStart === comment.lineEnd
                      ? "changes.blankLine"
                      : "changes.blankLines",
                  )}
                </p>
              ) : (
                <pre className="overflow-x-auto rounded bg-muted px-2 py-1 font-mono text-xs">
                  {comment.quote}
                </pre>
              )}
              {editing?.id === comment.id ? (
                <Stack gap={1}>
                  {/* The buttons wrap under the box when the window is too narrow for both beside it. */}
                  <Inline className="items-start">
                    <Textarea
                      ref={box}
                      aria-label={t("changes.commentText")}
                      aria-describedby={blank ? blankId : undefined}
                      value={editing.body}
                      className="min-h-16 flex-1 basis-60"
                      onChange={(e) => setEditing({ id: comment.id, body: e.target.value })}
                    />
                    <ActionButton
                      size="sm"
                      disabled={blank}
                      aria-describedby={blank ? blankId : undefined}
                      onClick={async () => {
                        // A host that refused the text leaves the box open, so nothing typed is lost.
                        const saved = await props.onUpdate(comment.id, editing.body);
                        if (saved !== false) endEdit(comment.id);
                      }}
                    >
                      {t("changes.saveComment")}
                    </ActionButton>
                    <Button variant="outline" size="sm" onClick={() => endEdit(comment.id)}>
                      {t("common.cancel")}
                    </Button>
                  </Inline>
                  {blank && (
                    <p id={blankId} className="text-muted-foreground text-xs">
                      {t("changes.commentBlank")}
                    </p>
                  )}
                </Stack>
              ) : (
                <p className="whitespace-pre-wrap break-words">{comment.body}</p>
              )}
              {comment.state === "draft" && editing?.id !== comment.id && (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t("changes.editComment", { path: comment.path, where })}
                    data-edit={comment.id}
                    onClick={() => setEditing({ id: comment.id, body: comment.body })}
                  >
                    <Pencil aria-hidden="true" className="size-4" />
                  </Button>
                  {comment.author === "reviewer" ? (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("secondOpinion.dismissFinding", { path: comment.path, where })}
                      onClick={() => props.onRemove(comment.id)}
                    >
                      {t("secondOpinion.dismiss")}
                    </ActionButton>
                  ) : (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      aria-label={t("changes.removeComment", { path: comment.path, where })}
                      onClick={() => props.onRemove(comment.id)}
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </ActionButton>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {drafts > 0 && (
        <Inline gap={2}>
          <ActionButton
            onClick={async (event) => {
              // Only when the button holds the focus: there is none to give back otherwise.
              sentFocus.current = document.activeElement === event.currentTarget;
              try {
                await props.onSend();
              } finally {
                setSettled((n) => n + 1);
              }
            }}
          >
            {t("changes.send", { n: drafts })}
          </ActionButton>
          {props.onCompose && (
            <Button variant="outline" onClick={props.onCompose}>
              {t("changes.compose", { n: drafts })}
            </Button>
          )}
        </Inline>
      )}
    </section>
  );
}
