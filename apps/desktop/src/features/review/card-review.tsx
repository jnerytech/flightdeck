import type { Card, ChangesResult } from "@flightdeck/protocol";
import { useId, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { AssistField } from "@/features/assistant/ui.ts";
import { useT } from "@/i18n/context";
import { translateError } from "@/i18n/errors";
import { ActionButton, useFocusReturn } from "@/shared/feedback/index.ts";
import { Field } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";

type Mode = "merge" | "squash";

/**
 * A card's place against its base (phase 11): how far ahead and behind it is, "Atualizar com a
 * base" and, for a card without a PR, "Merge e arquivar". A refusal (a conflict, a busy card)
 * stays on screen with the host's words, because it lists the files.
 */
export function CardReview(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    card: Card;
    changes: ChangesResult;
    refresh(): Promise<void>;
  }>,
) {
  const t = useT();
  const { store, hostId, card, changes } = props;
  const [refusal, setRefusal] = useState<string | null>(null);
  const upToDateId = useId();
  const nothingId = useId();
  const [merging, setMerging] = useState(false);
  // The dialog is opened from state, so it has no Trigger to give the focus back to (#4983).
  const focus = useFocusReturn();
  const [mode, setMode] = useState<Mode>("merge");
  /** The commit message the person confirmed (issue #162); empty keeps the host's default. */
  const [message, setMessage] = useState("");
  const base = changes.base ?? "";
  const ahead = changes.position?.ahead ?? 0;
  const behind = changes.position?.behind ?? 0;

  const refused = (result: {
    code: string;
    message: string;
    reason?: string;
    params?: Record<string, string | number>;
  }) => {
    const { title, detail } = translateError(result.code, result.message, t, result);
    setRefusal(detail ? `${title} ${detail}` : title);
  };

  /**
   * A merge or an update is out: both buttons are busy and off until the host answers and the
   * view is read again (#5252). The ref is for the dialog's confirm button, which a second click
   * can reach before React renders `working`.
   */
  const [working, setWorking] = useState(false);
  const started = useRef(false);
  const whileWorking = async (work: () => Promise<void>) => {
    if (started.current) return;
    started.current = true;
    setWorking(true);
    try {
      await work();
    } finally {
      started.current = false;
      setWorking(false);
    }
  };

  const update = () =>
    whileWorking(async () => {
      setRefusal(null);
      const result = await store.hostRequest(hostId, "card.updateFromBase", { cardId: card.id });
      if (!result.ok) return refused(result);
      store.success(t("cardReview.updated"));
      await props.refresh();
    });

  const merge = () => {
    setMerging(false);
    return whileWorking(async () => {
      setRefusal(null);
      const result = await store.hostRequest(hostId, "card.mergeLocal", {
        cardId: card.id,
        mode,
        confirm: true,
        ...(message.trim() ? { message: message.trim() } : {}),
      });
      if (!result.ok) return refused(result);
      store.success(t("cardReview.merged", { base }));
      await props.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <output aria-label={t("cardReview.positionLabel")} className="text-sm tabular-nums">
          {t("cardReview.position", { ahead, behind, base })}
        </output>
        <ActionButton
          variant="outline"
          size="sm"
          pending={working}
          disabled={behind === 0}
          aria-describedby={behind === 0 ? upToDateId : undefined}
          onClick={() => update()}
        >
          {t("cardReview.updateFromBase")}
        </ActionButton>
        {!card.prUrl && (
          <ActionButton
            variant="outline"
            size="sm"
            pending={working}
            disabled={ahead === 0}
            aria-describedby={ahead === 0 ? nothingId : undefined}
            onClick={() => setMerging(true)}
          >
            {t("cardReview.merge")}
          </ActionButton>
        )}
      </div>
      {/* Why a button is off, as lines of their own: two side by side would overlap. */}
      {behind === 0 && (
        <p id={upToDateId} className="text-muted-foreground text-xs">
          {t("cardReview.upToDate", { base })}
        </p>
      )}
      {ahead === 0 && !card.prUrl && (
        <p id={nothingId} className="text-muted-foreground text-xs">
          {t("cardReview.nothingToMerge", { base })}
        </p>
      )}
      {refusal && (
        <div
          role="alert"
          className="min-w-0 wrap-anywhere rounded-md border border-status-error/40 px-3 py-2 text-sm text-status-error"
        >
          {refusal}
        </div>
      )}
      <AlertDialog
        open={merging}
        onOpenChange={(open) => {
          if (open) return;
          // A message written for this diff is not kept for the next merge.
          setMerging(false);
          setMessage("");
        }}
      >
        <AlertDialogContent onOpenAutoFocus={focus.remember} onCloseAutoFocus={focus.restore}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cardReview.merge")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("cardReview.mergeMessage", { base })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="font-medium">{t("cardReview.modeLabel")}</legend>
            {(["merge", "squash"] as const).map((value) => (
              <label key={value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="merge-mode"
                  checked={mode === value}
                  onChange={() => setMode(value)}
                />
                {t(value === "merge" ? "cardReview.modeMerge" : "cardReview.modeSquash")}
              </label>
            ))}
          </fieldset>
          <Field label={t("cardReview.commitMessage")}>
            {(control) => (
              <AssistField
                binding={{
                  controller: store.assistant,
                  kind: "commit.message",
                  fieldHostId: hostId,
                  source: { kind: "card", cardId: card.id },
                  openSettings: store.openAssistantSettings,
                }}
                value={message}
                onChange={setMessage}
                t={t}
              >
                {(assist) => (
                  <Textarea
                    {...control}
                    {...assist}
                    className="w-full"
                    placeholder={t("cardReview.commitMessageHint")}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                )}
              </AssistField>
            )}
          </Field>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void merge()}>
              {t("cardReview.merge")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
