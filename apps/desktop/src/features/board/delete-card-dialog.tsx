import type { Card } from "@flightdeck/protocol";
import { useRef } from "react";
import { ConfirmDialog } from "@/shared/feedback/index.ts";
import type { T } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { discardCommand, hasStartedWork } from "./bulk-discard-dialog.tsx";

/**
 * The confirmation behind a card's Delete…. A card that has a worktree, a branch or a session has work
 * to clean up, so it is discarded, not deleted: the dialog says so and the confirm goes through the
 * existing discard.
 */
export function DeleteCardDialog(
  props: Readonly<{
    t: T;
    store: AppStore;
    hostId: string;
    card: Card;
    onClose(): void;
    /**
     * The dialog closed. A confirmed Delete takes the card away, so there is no card (null) and the focus goes
     * to the board (#3827); a cancel leaves it, and the focus goes back to it (#4950).
     */
    onRestoreFocus(cardId: string | null): void;
  }>,
) {
  const { t, card } = props;
  const started = hasStartedWork(card);
  const confirmed = useRef(false);
  return (
    <ConfirmDialog
      message={
        started
          ? t("board.deleteStarted", { title: card.title })
          : t("board.deleteMessage", { title: card.title })
      }
      confirmLabel={started ? t("board.discardInstead") : t("board.deleteConfirm")}
      destructive
      onCancel={props.onClose}
      onRestoreFocus={() => props.onRestoreFocus(confirmed.current ? null : card.id)}
      onConfirm={() => {
        confirmed.current = true;
        props.onClose();
        void props.store.hostCommand(props.hostId, discardCommand(card), {
          cardId: card.id,
          confirm: true,
        });
      }}
    />
  );
}
