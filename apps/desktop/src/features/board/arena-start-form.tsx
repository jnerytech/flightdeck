import type { EffortLevel } from "@flightdeck/protocol";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import { Form, FormActions, NativeSelect } from "@/shared/layout/index.ts";
import { AppDialogContent, useBusy } from "../../shared/feedback/index.ts";

const EFFORTS: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
const MIN = 2;
const MAX = 4;

interface Draft {
  model: string;
  effort: string;
  persona: string;
}

export interface ArenaVariantInput {
  model?: string;
  effort?: EffortLevel;
  /** Phase 20: a value of the persona picker (a host: or app: prefix and the id). */
  persona?: string;
}

/** "Iniciar em arena": 2 to 4 variants of the card's request, each with its own model and effort. */
export function ArenaStartForm(
  props: Readonly<{
    /** May return a promise: the form stays open and busy until it settles, and the caller closes it (#5435). */
    onStart(variants: ArenaVariantInput[]): unknown;
    onClose(): void;
    /** Phase 20: the persona picker of variant `n`, when the host keeps personas. */
    persona?(n: number, value: string, onChange: (value: string) => void): ReactNode;
  }>,
) {
  const t = useT();
  const [busy, run] = useBusy();
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    Array.from({ length: MIN }, () => ({ model: "", effort: "", persona: "" })),
  );
  const rows = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  /** What the last press changed: the button that was pressed is gone or no longer what the person wants next (#5016). */
  const changed = useRef<"added" | "removed" | null>(null);
  // Runs after every render and acts only on a press that changed the rows.
  // A new row takes the focus on its model field (the 4th one also takes Add variant away); Remove variant leaves
  // the focus on Add variant, which a removal always brings back.
  useLayoutEffect(() => {
    const what = changed.current;
    changed.current = null;
    if (what === "added") rows.current?.lastElementChild?.querySelector("input")?.focus();
    if (what === "removed") add.current?.focus();
  });
  const edit = (index: number, patch: Partial<Draft>) =>
    setDrafts(drafts.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));

  const start = () =>
    props.onStart(
      drafts.map((draft) => ({
        ...(draft.model.trim() ? { model: draft.model.trim() } : {}),
        ...(draft.effort ? { effort: draft.effort as EffortLevel } : {}),
        ...(draft.persona ? { persona: draft.persona } : {}),
      })),
    );

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && props.onClose()}>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("arenaUi.start")}</DialogTitle>
          <DialogDescription>{t("arenaUi.hint")}</DialogDescription>
        </DialogHeader>
        <Form variant="dialog" onSubmit={() => run(start)}>
          <div ref={rows} className="flex flex-col gap-2">
            {drafts.map((draft, i) => {
              const n = i + 1;
              return (
                // The rows have no identity beyond their position: the last one is what goes.
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: positional rows
                  key={i} // NOSONAR: positional rows, the last one is what goes
                  className="flex items-center gap-2"
                >
                  <Input
                    aria-label={t("arenaUi.model", { n })}
                    placeholder={t("arenaUi.modelPlaceholder")}
                    value={draft.model}
                    onChange={(e) => edit(i, { model: e.target.value })}
                  />
                  <NativeSelect
                    inline
                    aria-label={t("arenaUi.effort", { n })}
                    value={draft.effort}
                    onChange={(e) => edit(i, { effort: e.target.value })}
                  >
                    <option value="">{t("arenaUi.effortDefault")}</option>
                    {EFFORTS.map((effort) => (
                      <option key={effort} value={effort}>
                        {effort}
                      </option>
                    ))}
                  </NativeSelect>
                  {props.persona?.(n, draft.persona, (persona) => edit(i, { persona }))}
                  {n === drafts.length && n > MIN && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        changed.current = "removed";
                        setDrafts(drafts.slice(0, -1));
                      }}
                    >
                      {t("arenaUi.remove", { n })}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          <FormActions
            submit={t("arenaUi.begin")}
            busy={busy}
            cancel={t("common.cancel")}
            onCancel={props.onClose}
            extra={
              drafts.length < MAX && (
                <Button
                  ref={add}
                  type="button"
                  variant="outline"
                  onClick={() => {
                    changed.current = "added";
                    setDrafts([...drafts, { model: "", effort: "", persona: "" }]);
                  }}
                >
                  {t("arenaUi.add")}
                </Button>
              )
            }
          />
        </Form>
      </AppDialogContent>
    </Dialog>
  );
}
