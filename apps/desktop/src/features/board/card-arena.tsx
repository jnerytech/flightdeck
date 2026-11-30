import type { Arena, ArenaVariant, Card } from "@flightdeck/protocol";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PersonaPicker } from "@/features/personas/ui.ts";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ConfirmDialog } from "@/shared/feedback/index.ts";
import { ArenaStartForm, type ArenaVariantInput } from "./arena-start-form.tsx";
import { ArenaView, variantBusy } from "./arena-view.tsx";

/**
 * Phase 13: a card's arena. It owns the comparison, the start form and the variant being chosen,
 * and hands its two parts to the screen: `start`, the button that sits among the card's actions,
 * and `view`, the form, the choose dialog and the comparison further down.
 */
export function CardArena(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    card: Card;
    /** The host runs arenas. */
    enabled: boolean;
    personas: boolean;
    /** Changes whenever the card or its run moves on: the comparison is read again. */
    moment: string;
    personaName(id: string): string;
    children(parts: { start: ReactNode; view: ReactNode }): ReactNode;
  }>,
) {
  const t = useT();
  const { store, hostId, card } = props;
  const cardId = card.id;
  const [arena, setArena] = useState<Arena | null>(null);
  const [form, setForm] = useState(false);
  const [choosing, setChoosing] = useState<ArenaVariant | null>(null);
  // The variant whose choice the host has not answered: no other choice is sent until it does (#5355).
  const [pending, setPending] = useState<string | null>(null);
  const sent = useRef(false);
  // The press that started or settled the arena removes the button that held the focus: the comparison
  // (after Start) or the line naming the choice (after Choose) takes it, if nothing else has it (#5168).
  const [chosen, setChosen] = useState<string | null>(null);
  const landing = useRef<"comparison" | "chosen" | null>(null);
  const comparison = useRef<HTMLElement>(null);
  const chosenLine = useRef<HTMLDivElement>(null);
  // The comparison follows the card: again whenever it moves on while it has variants.
  const variants = card.arenaVariants ?? 0;
  // The variants run on their own and the card does not change with them: read the comparison
  // again every so often until none of them is still working.
  const busy = arena === null || arena.variants.some(variantBusy);
  const { enabled, moment } = props;
  useEffect(() => {
    if (!enabled || variants === 0 || !moment || !busy) return;
    // A refused read keeps the comparison that is on screen: the next one answers (#4561).
    const load = () =>
      void store.hostCommand(hostId, "card.arena", { cardId }).then((next) => {
        if (next) setArena(next);
      });
    load();
    const timer = setInterval(load, 1000);
    return () => clearInterval(timer);
  }, [store, hostId, cardId, enabled, variants, moment, busy]);

  // The form stays open while the host starts the variants: a refusal keeps what was typed (#5435).
  const start = async (list: ArenaVariantInput[]) => {
    const picked = list.map(({ persona, ...rest }) => {
      const ref = persona ? store.personas.ref(persona) : null;
      return { ...rest, ...(ref ? { persona: ref } : {}) };
    });
    const made = await store.hostCommand(hostId, "card.startArena", { cardId, variants: picked });
    if (made) {
      landing.current = "comparison";
      setForm(false);
    }
    setArena(made);
  };

  const choose = async () => {
    const variant = choosing;
    setChoosing(null);
    if (!variant || sent.current) return;
    sent.current = true;
    setPending(variant.id);
    try {
      const done = await store.hostCommand(hostId, "card.chooseVariant", {
        cardId,
        variantId: variant.id,
        confirm: true,
      });
      if (!done) return;
      landing.current = "chosen";
      setChosen(variant.label);
      setArena(null);
    } finally {
      sent.current = false;
      setPending(null);
    }
  };
  useLayoutEffect(() => {
    const target = landing.current;
    if (!target) return;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (target === "comparison" ? arena : chosen !== null) {
      landing.current = null;
      if (lost) (target === "comparison" ? comparison : chosenLine).current?.focus();
    }
  }, [arena, chosen]);

  const startable =
    enabled && variants === 0 && !card.arenaOf && !card.worktreePath && !card.queued && !arena;
  return props.children({
    start: startable && (
      <Button
        variant="outline"
        onClick={() => {
          setChosen(null);
          setForm(true);
        }}
      >
        {t("arenaUi.start")}
      </Button>
    ),
    view: (
      <>
        {form && (
          <ArenaStartForm
            onStart={start}
            onClose={() => setForm(false)}
            {...(props.personas && {
              persona: (n: number, value: string, onChange: (value: string) => void) => (
                <PersonaPicker
                  store={store}
                  hostId={hostId}
                  label={t("arenaUi.persona", { n })}
                  value={value}
                  onChange={onChange}
                />
              ),
            })}
          />
        )}
        {choosing && (
          <ConfirmDialog
            message={t("arenaUi.chooseMessage", { name: choosing.label })}
            confirmLabel={t("arenaUi.chooseConfirm")}
            destructive
            onConfirm={() => void choose()}
            onCancel={() => setChoosing(null)}
          />
        )}
        {chosen !== null && !arena && (
          <div
            role="status"
            ref={chosenLine}
            tabIndex={-1}
            className="rounded-sm text-sm focus-visible:outline-2 focus-visible:outline-ring"
          >
            {t("arenaUi.chosen", { name: chosen })}
          </div>
        )}
        {arena && (
          <ArenaView
            arena={arena}
            holder={comparison}
            loadDiff={(variantId) => store.hostCommand(hostId, "card.diff", { cardId: variantId })}
            onChoose={setChoosing}
            pending={pending}
            personaName={props.personaName}
          />
        )}
      </>
    ),
  });
}
