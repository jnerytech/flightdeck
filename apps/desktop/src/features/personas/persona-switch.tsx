import type { PersonaSwitchResult, SessionPersona } from "@flightdeck/protocol";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import type { AppStore } from "@/lib/app-store";
import { ActionButton } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
import { PersonaPicker } from "./persona-picker.tsx";

/**
 * Phase 20: "Aplicar persona" and "Voltar ao normal" on a session that is already open. The
 * persona goes as a message of the conversation, not as the system prompt, and the app says so.
 */
export function PersonaSwitch(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    target: { sessionId: string } | { claudeSessionId: string };
    /** The persona the session is in, when known. */
    current: SessionPersona | null;
  }>,
) {
  const t = useT();
  const { store, hostId, target } = props;
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  // One command at a time: Apply and Back to normal would send opposite instructions if both ran.
  const command = useBusy();
  /** The command that waits: only its button shows the wait, the other is off (#5112). */
  const [running, setRunning] = useState<"apply" | "clear" | null>(null);
  const go = (which: "apply" | "clear", work: () => Promise<void>) =>
    command.run(async () => {
      setRunning(which);
      try {
        await work();
      } finally {
        setRunning(null);
      }
    });
  // What an apply or a clear answered (a terminal session has no events to follow); else the
  // persona the session is known to be in.
  const [answered, setAnswered] = useState<{
    persona: SessionPersona | null;
    delivery?: PersonaSwitchResult["delivery"];
  } | null>(null);
  const current = answered ? answered.persona : props.current;
  const apply = async () => {
    const persona = store.personas.ref(value);
    if (!persona) return;
    const done = await store.hostCommand(hostId, "session.applyPersona", { ...target, persona });
    if (done) setAnswered({ persona: done.persona, delivery: done.delivery });
  };
  const clear = async () => {
    const done = await store.hostCommand(hostId, "session.clearPersona", {
      ...target,
      language: store.i18n.lang,
    });
    if (!done) return;
    setAnswered({ persona: null, delivery: done.delivery });
    // Back to normal leaves the screen with the answer: the focus goes to the picker for the next persona (#5108).
    // Only when the focus is still on the button that went (or on nothing): a person who moved on keeps it.
    const at = document.activeElement;
    if (at === null || at === document.body || picker.current?.contains(at))
      picker.current?.querySelector("select")?.focus();
  };
  return (
    <div className="flex flex-col gap-1 text-sm">
      <Button
        size="sm"
        variant="outline"
        className="toggle-start toggle-wrap"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        {`${t("personas.apply.trigger")}: ${current ? current.name : t("personas.apply.none")}`}
      </Button>
      {open && (
        <>
          <div ref={picker} className="flex flex-wrap items-end gap-2">
            <PersonaPicker
              store={store}
              hostId={hostId}
              label={t("personas.apply.label")}
              value={value}
              onChange={setValue}
            />
            <ActionButton
              size="sm"
              variant="outline"
              disabled={!value || command.busy}
              pending={running === "apply"}
              onClick={() => go("apply", apply)}
            >
              {t("personas.apply.apply")}
            </ActionButton>
            {current && (
              <ActionButton
                size="sm"
                variant="outline"
                disabled={command.busy}
                pending={running === "clear"}
                onClick={() => go("clear", clear)}
              >
                {t("personas.apply.clear")}
              </ActionButton>
            )}
          </div>
          <p className="text-muted-foreground text-xs">{t("personas.apply.note")}</p>
        </>
      )}
      {answered?.delivery && (
        <output className="block text-xs">
          {t(`personas.apply.delivery.${answered.delivery}`)}
        </output>
      )}
    </div>
  );
}
