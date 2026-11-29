import type { HTMLAttributes } from "react";
import { Button } from "@/components/ui/button";
import type { T } from "../../i18n/index.ts";
import type { QueuedMessage } from "./use-composer-queue.ts";

/** The messages waiting for the turn to end, each with its edit and remove buttons. */
export function ComposerQueue(
  props: Readonly<{
    t: T;
    queued: QueuedMessage[];
    onEdit(item: QueuedMessage, at: number): void;
    onRemove(at: number): void;
    /** Tells the message box which button holds the focus, so it can take it back when the button goes (#4702). */
    hold?: Pick<HTMLAttributes<HTMLElement>, "onFocus" | "onBlur">;
  }>,
) {
  const { t, queued } = props;
  if (queued.length === 0) return null;
  return (
    <ul aria-label={t("session.queue")} className="composer-images">
      {queued.map((item, at) => {
        // A message of images alone has no text: its images name it (#5061).
        const images = t("session.imagesSent", { count: String(item.images.length) });
        const name = item.text || images;
        return (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: the queue is only ever edited by position
            key={at} // NOSONAR: the queue is only ever edited by position
            className="composer-queued"
          >
            <span className="min-w-0 flex-1 truncate text-sm">{item.text}</span>
            {item.images.length > 0 && (
              <span className="text-muted-foreground text-xs">{images}</span>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("session.queueEdit", { text: name })}
              onClick={() => props.onEdit(item, at)}
            >
              {t("session.edit")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("session.queueRemove", { text: name })}
              onClick={() => props.onRemove(at)}
              {...props.hold}
            >
              {t("session.remove")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
