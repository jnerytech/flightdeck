import type { Card } from "@flightdeck/protocol";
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
    /** The host refused the delete: the card is still there, and the board may owe it the focus (#4962). */
    onRefused(cardId: string): void;
  }>,
) {
  const { t, card } = props;
  const started = hasStartedWork(card);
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
      onRestoreFocus={(confirmed) => props.onRestoreFocus(confirmed ? null : card.id)}
      onConfirm={() => {
        props.onClose();
        void props.store
          .hostCommand(props.hostId, discardCommand(card), { cardId: card.id, confirm: true })
          .then((answer) => {
            if (answer === null) props.onRefused(card.id);
          });
      }}
    />
  );
}
