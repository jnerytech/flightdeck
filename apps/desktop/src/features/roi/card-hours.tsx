import type { Card } from "@flightdeck/protocol";
import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { useDraft } from "@/features/sessions/index.ts";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Field } from "@/shared/layout/index.ts";

/** Phase 36: the hours this card is worth, an estimate typed by the person; empty clears it. */
export function CardHours(props: Readonly<{ store: AppStore; hostId: string; card: Card }>) {
  const { store, hostId, card } = props;
  const t = useT();
  /** The hours field: Save goes off once it has saved, so the field takes the keyboard back (#5088). */
  const fieldRef = useRef<HTMLInputElement>(null);
  const [text, setText, saved] = useDraft(
    card.estimateHours === null ? "" : String(card.estimateHours),
  );
  const parsed = text.trim() === "" ? null : Number(text);
  // What the host takes: empty (no estimate) or a number of hours from 0 to 1000.
  const valid = parsed === null || (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1000);
  const current = card.estimateHours === null ? "" : String(card.estimateHours);
  return (
    <Field label={t("roiUi.cardHours")}>
      {(control) => (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            {...control}
            inputMode="decimal"
            className="w-28"
            ref={fieldRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <ActionButton
            variant="outline"
            disabled={!valid || text === current}
            {...(valid ? {} : { disabledReason: t("roiUi.cardHoursInvalid") })}
            // #1106: an empty field on a card with no hours says what Save waits for.
            {...(text.trim() === "" && current === ""
              ? { disabledReason: t("roiUi.cardHoursEmpty") }
              : {})}
            onClick={async (event) => {
              const sent = text;
              const button = event.currentTarget;
              const done = await store.hostCommand(hostId, "card.update", {
                cardId: card.id,
                estimateHours: parsed,
              });
              if (done) saved(sent);
              // A disabled button holds no focus: the field takes it, unless the person moved on (#5088).
              if (done && (document.activeElement === button || focusLost())) {
                fieldRef.current?.focus();
              }
            }}
          >
            {t("roiUi.cardHoursSave")}
          </ActionButton>
        </div>
      )}
    </Field>
  );
}
