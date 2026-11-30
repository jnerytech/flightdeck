import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import { Field, Form, FormActions } from "@/shared/layout/index.ts";
import { composing } from "@/shared/lib/index.ts";

/** Puts the focus in the open rename form's field, its current name selected. */
export function focusRenameField() {
  const field = document.querySelector<HTMLInputElement>('[data-slot="rename-form"] input');
  field?.focus();
  field?.select();
}

/** Puts the focus back on the actions button of a row (it carries `data-row-actions`). */
export function focusRowActions(claudeSessionId: string | null) {
  document
    .querySelector<HTMLElement>(`[data-row-actions="${CSS.escape(claudeSessionId ?? "")}"]`)
    ?.focus();
}

/**
 * Renames one session of the hub (#2673): a field named after the session with its current name
 * selected, Save and Cancel. Enter saves and Escape cancels. The caller returns the focus to the
 * row's actions button once it closes.
 */
export function RenameForm(
  props: Readonly<{
    title: string;
    onSave(name: string): void | Promise<void>;
    onCancel(): void;
  }>,
) {
  const t = useT();
  const [name, setName] = useState(props.title);
  // One Save at a time: a second press while the host still answers would send the same write twice.
  const saving = useRef(false);
  // Focus on opening, current name selected: typing replaces it, an arrow key edits it.
  useEffect(focusRenameField, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the form from any of its controls
    <div // NOSONAR: Escape closes the form from any of its controls
      data-slot="rename-form"
      onKeyDown={(event) => {
        // Escape inside an IME composition cancels the composition, not the form.
        if (event.key !== "Escape" || composing(event.nativeEvent)) return;
        event.stopPropagation();
        props.onCancel();
      }}
    >
      <Form
        variant="panel"
        onSubmit={() => {
          if (saving.current) return;
          saving.current = true;
          void Promise.resolve(props.onSave(name.trim())).finally(() => {
            saving.current = false;
          });
        }}
      >
        <Field label={t("hub.renameField", { title: props.title })}>
          {(control) => (
            <Input {...control} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <FormActions
          submit={t("hub.saveName")}
          cancel={t("hub.cancelRename")}
          onCancel={props.onCancel}
        />
      </Form>
    </div>
  );
}
