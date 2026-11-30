import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { T } from "@/i18n/index.ts";
import { InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost } from "@/shared/hooks/index.ts";
import { Field, Form, FormActions, Panel } from "@/shared/layout/index.ts";
import { validateShortcut } from "../shortcuts/index.ts";
import type { Settings as SettingsState } from "./index.ts";

/**
 * The Shortcut block: the global key that opens the search, with its problem, its error and Save.
 * The page holds the draft, so a search that hides the block does not lose an unsaved edit.
 */
export function ShortcutSection(
  props: Readonly<{
    settings: SettingsState;
    t: T;
    draft: string;
    onDraft(text: string): void;
    onGlobalShortcut(text: string): void;
    /** Opens the keyboard shortcut list: the same sheet the `?` key opens. */
    onShortcuts(): void;
  }>,
) {
  const { settings, t, draft: shortcut } = props;
  const shortcutOff = !settings.globalShortcutSupported;
  // Another spelling of the saved key (`ctrl+alt+f`) is no change: saving it would say nothing (#4917).
  const spelled = validateShortcut(shortcut, t);
  const unchanged =
    shortcut === settings.globalShortcut ||
    (spelled.ok && spelled.value === settings.globalShortcut);
  // A save is a change of the saved key while the block is open: said once, and a first render says nothing (#4512).
  const [saved, setSaved] = useState("");
  const seen = useRef(settings.globalShortcut);
  const box = useRef<HTMLInputElement>(null);
  /** Save was pressed in this form: only a change of the saved key that follows it moves the focus. */
  const pressedSave = useRef(false);
  useEffect(() => {
    if (seen.current === settings.globalShortcut) return;
    seen.current = settings.globalShortcut;
    // The field shows the key as it was saved, not as it was typed (#4917).
    const typed = validateShortcut(shortcut, t);
    if (typed.ok && typed.value === settings.globalShortcut) props.onDraft(settings.globalShortcut);
    setSaved(t("prefs.shortcutSaved", { accelerator: settings.globalShortcut }));
    // The save turns Save off (the field matches the saved key) while it holds the focus: the key field takes it (#5162).
    const active = document.activeElement;
    const mine = pressedSave.current;
    pressedSave.current = false;
    if (mine && (focusLost() || (active instanceof HTMLButtonElement && active.disabled)))
      box.current?.focus();
  }, [settings.globalShortcut, shortcut, t, props.onDraft]);
  return (
    <Panel title={t("prefs.shortcut")}>
      {settings.shortcutProblem && (
        <InlineNotice tone="error">{settings.shortcutProblem}</InlineNotice>
      )}
      <Form
        variant="inline"
        onSubmit={() => {
          pressedSave.current = true;
          props.onGlobalShortcut(shortcut);
        }}
      >
        <Field
          label={t("prefs.shortcutKeys")}
          help={t("prefs.shortcutNote")}
          error={settings.shortcutError}
        >
          {(control) => (
            <Input
              {...control}
              ref={box}
              className="w-56"
              value={shortcut}
              disabled={shortcutOff}
              onChange={(e) => props.onDraft(e.target.value)}
            />
          )}
        </Field>
        <FormActions
          submit={t("prefs.saveShortcut")}
          disabled={shortcutOff || unchanged}
          disabledReason={
            shortcutOff ? t("prefs.shortcutUnavailable") : t("prefs.shortcutUnchanged")
          }
        />
      </Form>
      <output className="sr-only">{saved}</output>
      <div>
        <Button variant="outline" onClick={props.onShortcuts}>
          {t("prefs.showShortcuts")}
        </Button>
      </div>
    </Panel>
  );
}
