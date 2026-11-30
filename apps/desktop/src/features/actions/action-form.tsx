import type { ActionInfo } from "@flightdeck/protocol";
import { Plus, X } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SecretPicker } from "@/features/vault/ui.ts";
import { actionIssueText, refusalText } from "@/i18n/errors";
import { focusLost, useBusy } from "@/shared/hooks/index.ts";
import { Field, Form, FormActions, NativeSelect } from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { AppDialogContent, InlineNotice } from "../../shared/feedback/index.ts";
import type { ActionSeed } from "../snippets/index.ts";
import { APPROVALS, type Draft, definitionOf, draftOf } from "./domain/action-draft.ts";

type Group = "env" | "param";

/**
 * Creates an action (or edits one made in the app): its command as a list of arguments, the
 * environment variables fed by vault secrets, and the parameters with their pattern. The daemon
 * validates it, and what it refuses shows here.
 */
export function ActionForm(
  props: Readonly<{
    store: AppStore;
    hostId: string;
    projectId: string;
    initial: ActionInfo | null;
    /** A new action's first values, from a snippet with a secret (phase 18). */
    seed?: ActionSeed;
    onClose(): void;
    onSaved(action: ActionInfo): void;
  }>,
) {
  const { store, initial } = props;
  const { t } = store.i18n;
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial, props.seed));
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const errorId = useId();
  // The notice sits at the bottom of a long dialog: bring it into view when it appears (#2610).
  useEffect(() => {
    if (error) document.getElementById(errorId)?.scrollIntoView?.({ block: "nearest" });
  }, [error, errorId]);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  // Removing a row takes the pressed button away with it (#5195): the press names the button that takes the
  // focus once the rows are drawn, the Remove of the row now in its place or the group's Add button.
  const fields = useRef<HTMLDivElement>(null);
  const handoff = useRef<{ group: Group; row: number | null } | null>(null);
  const removeRow = (
    event: { currentTarget: HTMLElement },
    group: Group,
    at: number,
    left: number,
  ) => {
    if (document.activeElement === event.currentTarget || focusLost()) {
      handoff.current = { group, row: left === 0 ? null : Math.min(at, left - 1) };
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per change of the draft
  useEffect(() => {
    const next = handoff.current;
    handoff.current = null;
    if (!next) return;
    const group = `[data-group=${next.group}]`;
    const target =
      next.row === null
        ? fields.current?.querySelector<HTMLElement>(`${group} [data-act=add]`)
        : fields.current?.querySelector<HTMLElement>(
            `${group} [data-row="${next.row}"] [data-act=remove]`,
          );
    target?.focus();
  }, [draft]);
  const secrets = store.getState().secrets;
  const saving = useBusy();

  const save = async () => {
    // The old error goes while the new request is out, so a repeated one shows (and scrolls) again.
    setError(null);
    setProblems([]);
    const result = await store.hostRequest(props.hostId, "actions.save", {
      projectId: props.projectId,
      definition: definitionOf(draft, initial),
      secretIds: secrets.map((s) => s.id),
    });
    if (result.ok) props.onSaved(result.data);
    else {
      setError(refusalText(result.code, result.message, t, result));
      setProblems((result.items ?? []).map((issue) => actionIssueText(issue, t)));
    }
  };

  const field = (key: Key, value: string, onChange: (value: string) => void, disabled = false) => (
    <Field label={t(key)}>
      {(control) => (
        <Input
          {...control}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <AppDialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            {t(initial ? "actionsUi.form.editTitle" : "actionsUi.form.newTitle")}
          </DialogTitle>
        </DialogHeader>
        <Form variant="dialog" onSubmit={() => saving.run(save)}>
          <div ref={fields} className="dialog-fields">
            {field("actionsUi.form.name", draft.name, (name) => set({ name }), initial !== null)}
            {field("actionsUi.form.description", draft.description, (description) =>
              set({ description }),
            )}
            <Field label={t("actionsUi.form.run")}>
              {(control) => (
                <Textarea
                  {...control}
                  value={draft.run}
                  onChange={(e) => set({ run: e.target.value })}
                  className="font-mono"
                />
              )}
            </Field>
            {field("actionsUi.form.ssh", draft.ssh, (ssh) => set({ ssh }))}
            {field("actionsUi.form.cwd", draft.cwd, (cwd) => set({ cwd }))}
            {field("actionsUi.form.timeout", draft.timeoutS, (timeoutS) => set({ timeoutS }))}
            <Field label={t("actionsUi.form.approval")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={draft.approval}
                  onChange={(e) => set({ approval: e.target.value as Draft["approval"] })}
                >
                  <option value="">{t("actionsUi.form.approvalDefault")}</option>
                  {APPROVALS.map((a) => (
                    <option key={a} value={a}>
                      {t(`actionsUi.approval.${a}`)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>

            <fieldset data-group="env" className="flex flex-col gap-2">
              <legend className="text-sm">{t("actionsUi.form.envTitle")}</legend>
              {draft.env.map((row, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity besides their place
                  key={i} // NOSONAR: rows have no identity besides their place
                  data-row={i}
                  className="action-form-row"
                >
                  <Input
                    aria-label={t("actionsUi.form.envName", { n: i + 1 })}
                    value={row.name}
                    onChange={(e) =>
                      set({
                        env: draft.env.map((r, j) =>
                          j === i ? { ...r, name: e.target.value } : r,
                        ),
                      })
                    }
                  />
                  <SecretPicker
                    secrets={secrets}
                    value={row.secretId}
                    label={t("actionsUi.form.envSecret", { n: i + 1 })}
                    onChange={(secretId) =>
                      set({ env: draft.env.map((r, j) => (j === i ? { ...r, secretId } : r)) })
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("actionsUi.form.envRemove", { n: i + 1 })}
                    data-act="remove"
                    onClick={(event) => {
                      removeRow(event, "env", i, draft.env.length - 1);
                      set({ env: draft.env.filter((_, j) => j !== i) });
                    }}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                data-act="add"
                onClick={() => set({ env: [...draft.env, { name: "", secretId: "" }] })}
              >
                <Plus aria-hidden="true" />
                {t("actionsUi.form.envAdd")}
              </Button>
            </fieldset>

            <fieldset data-group="param" className="flex flex-col gap-2">
              <legend className="text-sm">{t("actionsUi.form.paramsTitle")}</legend>
              {draft.params.map((row, i) => {
                const edit = (patch: Partial<typeof row>) =>
                  set({ params: draft.params.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
                return (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity besides their place
                    key={i} // NOSONAR: rows have no identity besides their place
                    data-row={i}
                    className="action-form-row"
                  >
                    <Input
                      aria-label={t("actionsUi.form.paramName", { n: i + 1 })}
                      value={row.name}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                    <Input
                      aria-label={t("actionsUi.form.paramPattern", { n: i + 1 })}
                      value={row.pattern}
                      onChange={(e) => edit({ pattern: e.target.value })}
                    />
                    <Input
                      aria-label={t("actionsUi.form.paramDefault", { n: i + 1 })}
                      value={row.default}
                      onChange={(e) => edit({ default: e.target.value })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("actionsUi.form.paramRemove", { n: i + 1 })}
                      data-act="remove"
                      onClick={(event) => {
                        removeRow(event, "param", i, draft.params.length - 1);
                        set({ params: draft.params.filter((_, j) => j !== i) });
                      }}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                );
              })}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                data-act="add"
                onClick={() =>
                  set({ params: [...draft.params, { name: "", pattern: "", default: "" }] })
                }
              >
                <Plus aria-hidden="true" />
                {t("actionsUi.form.paramAdd")}
              </Button>
            </fieldset>
            {error && (
              <InlineNotice tone="error" id={errorId}>
                {[error, ...problems].map((line, i) => (
                  <Fragment key={line}>
                    {i > 0 && <br />}
                    {line}
                  </Fragment>
                ))}
              </InlineNotice>
            )}
          </div>
          <FormActions
            submit={t("actionsUi.form.save")}
            busy={saving.busy}
            cancel={t("actionsUi.form.cancel")}
            onCancel={props.onClose}
          />
        </Form>
      </AppDialogContent>
    </Dialog>
  );
}
