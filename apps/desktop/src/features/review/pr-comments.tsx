import type { PrComment } from "@flightdeck/protocol";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/context";
import { ActionButton } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, LoadingState } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { isExternalAuthor } from "./domain/review.ts";

/** `path:line` of a comment, or just `path` when it has no line. */
function location(comment: PrComment): string {
  const line = comment.line ? `:${comment.line}` : "";
  return `${comment.path}${line}`;
}

/**
 * The review comments of a card's PR (GitHub or Azure DevOps), read by the host: file and line,
 * author (marked when from outside the team), resolved or not. The open ones come selected;
 * "Enviar ao agente" hands the chosen ones to the card's session. Nothing is posted back.
 */
export function PrComments(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    cardId: string;
    /** Changes whenever the card did (its PR is polled): the comments are read again. */
    moment: string;
    /** Told the comments each time they are read, so the diff can mark the files that have some. */
    onRead?: (comments: PrComment[]) => void;
  }>,
) {
  const t = useT();
  const { store, hostId, cardId } = props;
  const [comments, setComments] = useState<PrComment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const { holder, retry } = useRetryFocus();
  /** Counts the reads: an answer that comes after a newer read started (a retry, a new moment) is dropped. */
  const reads = useRef(0);

  const read = async () => {
    reads.current += 1;
    const mine = reads.current;
    const result = await store.hostCommand(hostId, "pr.comments", { cardId });
    if (mine !== reads.current) return;
    // A refusal is `null`: it is a failed read, not a PR with no comments.
    setFailed(result === null);
    if (result) setComments(result.comments);
    // A failed read leaves no marks: the diff must not count comments the list no longer shows.
    props.onRead?.(result ? result.comments : []);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: `moment` is the trigger, and `read` is made anew each render
  useEffect(() => {
    void read();
    return () => {
      reads.current += 1;
    };
  }, [store, hostId, cardId, props.moment]);

  // Gone from the screen (another tab): the diff marks nothing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on unmount
  useEffect(() => () => props.onRead?.([]), []);

  // One holder for every state, so the focus has a place to go when Try again removes its own button (#4807).
  const held = (body: ReactNode) => (
    <div ref={holder} tabIndex={-1} className="focus-visible:outline-2 focus-visible:outline-ring">
      {body}
    </div>
  );
  if (failed) {
    return held(
      <ErrorState
        message={t("cardReview.prFailed")}
        retryLabel={t("cardReview.prRetry")}
        onRetry={() => {
          // Back to reading: the error goes while the host answers, so a second press is not needed.
          setFailed(false);
          setPicked(null);
          void retry(read);
        }}
      />,
    );
  }
  if (comments === null) return held(<LoadingState label={t("cardReview.prLoading")} />);
  // Until the user picks by hand, the open comments are the chosen ones.
  const chosen = picked ?? new Set(comments.filter((c) => !c.resolved).map((c) => c.id));
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const send = async () => {
    const ids = comments.filter((c) => chosen.has(c.id)).map((c) => c.id);
    const result = await store.hostCommand(hostId, "pr.comments.send", { cardId, ids });
    if (result) store.success(t("cardReview.sentToAgent", { n: result.sent }));
  };

  return held(
    <section className="flex flex-col gap-2">
      <h3 className="font-semibold text-sm">{t("cardReview.prComments")}</h3>
      {comments.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("cardReview.prEmpty")}</p>
      ) : (
        <>
          <ul aria-label={t("cardReview.prComments")} className="flex flex-col gap-2">
            {comments.map((comment) => {
              const where = comment.path ? location(comment) : t("cardReview.review");
              return (
                <li
                  key={comment.id}
                  // The diff's count on a file leads here (#4228).
                  id={`prc:${comment.id}`}
                  tabIndex={-1}
                  className="flex items-start gap-2 rounded-md border p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <input
                    type="checkbox"
                    aria-label={t("cardReview.select", { author: comment.author, where })}
                    checked={chosen.has(comment.id)}
                    onChange={() => toggle(comment.id)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 wrap-anywhere font-mono text-xs">{where}</span>
                      <span className="font-medium">{comment.author}</span>
                      {comment.authorIdentity && (
                        <span className="text-muted-foreground text-xs">{`(${comment.authorIdentity})`}</span>
                      )}
                      {comment.resolved && (
                        <Badge variant="outline">{t("cardReview.resolved")}</Badge>
                      )}
                      {isExternalAuthor(comment) && (
                        <Badge
                          variant="outline"
                          title={t("cardReview.externalHint")}
                          className="text-status-needs-you"
                        >
                          {t("cardReview.external")}
                        </Badge>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap">{comment.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex items-center gap-3">
            <ActionButton disabled={chosen.size === 0} onClick={() => send()}>
              {t("cardReview.sendToAgent", { n: chosen.size })}
            </ActionButton>
            <span className="text-muted-foreground text-xs">{t("cardReview.prNote")}</span>
          </div>
        </>
      )}
    </section>,
  );
}
