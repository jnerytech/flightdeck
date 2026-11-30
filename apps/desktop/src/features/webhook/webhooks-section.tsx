import { useEffect, useId, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import { useStoreSlice } from "@/lib/use-store";
import { ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
import {
  Field,
  Form,
  FormActions,
  Inline,
  ListRow,
  NativeSelect,
  Panel,
  PasswordField,
  Stack,
} from "@/shared/layout/index.ts";
import type { Key } from "../../i18n/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import type { WebhookKind, WebhookType } from "./domain/webhook-format.ts";
import { type WebhookTarget, WebhookTargetError } from "./webhook-targets.ts";

const HOSTS = ["hosts"] as const;
const KINDS: WebhookKind[] = [
  "needs_you",
  "session_ended",
  "session_failed",
  "budget_alert",
  "pr_watch",
];
const TYPES: WebhookType[] = ["slack", "discord", "generic", "ntfy"];

/** The types that take a second secret: a generic webhook's signing secret, an ntfy access token. */
const takesSecret = (type: WebhookType) => type === "generic" || type === "ntfy";

/** The URL field's help: what an edit keeps, or how an ntfy topic URL looks. */
function urlHelp(editing: boolean, type: WebhookType, t: (key: Key) => string): string | undefined {
  if (editing) return t("webhooks.urlKeep");
  return type === "ntfy" ? t("webhooks.ntfyHelp") : undefined;
}

/** Where the focus goes once the list has re-rendered, as a lookup in the rendered section. */
type FocusPick = (section: HTMLElement) => HTMLElement | null | undefined;

/** One button of a row, by the `data-action` it carries. */
const rowButton = (section: HTMLElement, id: string, action: "edit" | "toggle") =>
  section.querySelector<HTMLElement>(
    `[data-webhook="${CSS.escape(id)}"] [data-action="${action}"]`,
  );

/** The form's first field: where an Edit, a saved Add and a removed last row put the focus. */
const firstField: FocusPick = (section) => section.querySelector("form input");

interface Draft {
  id?: string;
  name: string;
  type: WebhookType;
  url: string;
  signing: string;
  hostScope: string;
  kinds: WebhookKind[];
}

const EMPTY: Draft = { name: "", type: "slack", url: "", signing: "", hostScope: "", kinds: [] };

/** The form an Edit loads: the stored fields, with the address and the secret empty (an empty one keeps the stored). */
const draftOf = (target: WebhookTarget): Draft => ({
  id: target.id,
  name: target.name,
  type: target.type,
  url: "",
  signing: "",
  hostScope: target.hostScope ?? "",
  kinds: target.kinds,
});

const sameKinds = (a: WebhookKind[], b: WebhookKind[]) =>
  a.length === b.length && a.every((kind) => b.includes(kind));

/** Whether the form holds anything a replacement would lose: against the target it edits, or the empty form (#4404). */
function typedIn(draft: Draft, target: WebhookTarget | undefined): boolean {
  const base = target ? draftOf(target) : EMPTY;
  return (
    draft.name !== base.name ||
    draft.type !== base.type ||
    draft.url !== base.url ||
    draft.signing !== base.signing ||
    draft.hostScope !== base.hostScope ||
    !sameKinds(draft.kinds, base.kinds)
  );
}

/**
 * Phase 30: where the app sends a message when something needs you. A target's address is a vault
 * secret: the list shows only the host it sends to, and an empty address field on edit keeps it.
 */
export function WebhooksSection(props: Readonly<{ store: AppStore }>) {
  const t = useT();
  const { store } = props;
  const hosts = useStoreSlice(store, HOSTS).hosts;
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  // The row whose test is out: its button shows it is sending.
  const [testingId, setTestingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WebhookTarget | null>(null);
  // The form an Edit or a Cancel would load while the person decides to discard what they typed (#4404).
  const [replacing, setReplacing] = useState<{ next: Draft; pick: FocusPick } | null>(null);
  // #2677: what a row action did, said politely, and the problem of one that failed.
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const noHostId = useId();
  const focusAfter = useRef<FocusPick | null>(null);
  const saving = useBusy();
  useEffect(() => {
    // The Edit buttons are off while a save is out: the focus waits for the answer to be in (#5306).
    if (saving.busy) return;
    const pick = focusAfter.current;
    focusAfter.current = null;
    if (pick && root.current) pick(root.current)?.focus();
  });
  const testing = useBusy();
  const targets = store.webhooks.targets.list();
  const canPost = hosts.some(
    (h) => h.status === "online" && hasFeature(h.hostInfo?.features, "webhook", false),
  );
  const editing = targets.find((target) => target.id === draft.id);
  const urlLabel = draft.type === "ntfy" ? t("webhooks.ntfyUrl") : t("webhooks.url");
  const secretLabel = draft.type === "ntfy" ? t("webhooks.token") : t("webhooks.signing");
  // A form that is replaced hides its revealed fields again: they are mounted anew (#4402).
  const [epoch, setEpoch] = useState(0);
  const secretKeepKey = draft.type === "ntfy" ? "webhooks.tokenKeep" : "webhooks.signingKeep";
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const latest = useRef(draft);
  latest.current = draft;
  const replaceDraft = (next: Draft) => {
    // The refusal belongs to the form that is left (#5288).
    setError(null);
    setDraft(next);
    setEpoch((n) => n + 1);
  };
  // Edit and Cancel load another form: they ask first when this one holds typed text. `pick` is where
  // the focus goes after: the form's first field for an Edit, the edited row's Edit button for a Cancel (#4698).
  const load = (next: Draft, pick: FocusPick) => {
    if (typedIn(draft, editing)) return setReplacing({ next, pick });
    setProblem(null);
    focusAfter.current = pick;
    replaceDraft(next);
  };
  const complete =
    draft.name.trim() !== "" && draft.kinds.length > 0 && (editing || draft.url.trim() !== "");

  const save = async () => {
    setError(null);
    setSaid("");
    try {
      const scope = draft.hostScope === "" ? null : draft.hostScope;
      if (editing) {
        await store.webhooks.edit(editing.id, {
          name: draft.name,
          type: draft.type,
          hostScope: scope,
          kinds: draft.kinds,
          ...(draft.url.trim() ? { url: draft.url.trim() } : {}),
          ...(draft.signing && takesSecret(draft.type) ? { signingSecret: draft.signing } : {}),
        });
      } else {
        await store.webhooks.targets.add({
          name: draft.name,
          type: draft.type,
          url: draft.url.trim(),
          hostScope: scope,
          kinds: draft.kinds,
          clientId: null,
          ...(draft.signing && takesSecret(draft.type) ? { signingSecret: draft.signing } : {}),
        });
      }
      replaceDraft(EMPTY);
      if (editing) {
        // The last result was for the address before the edit.
        setResults(({ [editing.id]: _stale, ...rest }) => rest);
        focusAfter.current = (section) => rowButton(section, editing.id, "edit");
      } else {
        // The form empties and Save turns off with the focus on it: the next webhook starts in the first field (#4699).
        focusAfter.current = firstField;
      }
      setSaid(t("webhooks.saved", { name: draft.name.trim() }));
      refresh();
    } catch (cause) {
      // Only a refused name, address or token is the person's to fix; another failure (the vault, the storage) is not their typing (#4697).
      setError(
        cause instanceof WebhookTargetError
          ? t(`webhooks.errors.${cause.code}` as Key)
          : t("webhooks.errors.save_failed", { name: draft.name.trim() }),
      );
    }
  };

  const toggle = async (target: WebhookTarget) => {
    setProblem(null);
    setSaid("");
    try {
      await store.webhooks.edit(target.id, { enabled: !target.enabled });
      focusAfter.current = (section) => rowButton(section, target.id, "toggle");
      setSaid(
        t(target.enabled ? "webhooks.nowDisabled" : "webhooks.nowEnabled", { name: target.name }),
      );
      refresh();
    } catch (cause) {
      setProblem(failure(cause, "webhooks.errors.change_failed", target.name));
      // A webhook that is gone leaves the list with the next read.
      refresh();
    }
  };

  const remove = async (target: WebhookTarget) => {
    setProblem(null);
    setSaid("");
    const index = targets.findIndex((item) => item.id === target.id);
    try {
      await store.webhooks.targets.remove(target.id);
    } catch (cause) {
      setProblem(failure(cause, "webhooks.errors.remove_failed", target.name));
      refresh();
      return;
    }
    // A form that was editing this webhook goes back to an empty Add form, without its save error.
    // The latest draft: the person may have started to edit this target while the removal was in flight.
    if (latest.current.id === target.id) replaceDraft(EMPTY);
    setError(null);
    // The next row's first button, the one before it for the last row, else the Add form.
    focusAfter.current = (section) => {
      const rows = section.querySelectorAll<HTMLElement>("[data-webhook]");
      const row = rows[Math.min(index, rows.length - 1)];
      return row?.querySelector("button") ?? firstField(section);
    };
    setSaid(t("webhooks.removed", { name: target.name }));
    refresh();
  };

  const failure = (cause: unknown, fallback: Key, name: string) =>
    cause instanceof WebhookTargetError && cause.code === "not_found"
      ? t("webhooks.errors.not_found")
      : t(fallback, { name });

  const test = async (target: WebhookTarget) => {
    setTestingId(target.id);
    // The last answer is not the state of the webhook while a new test is out (#5347).
    setResults(({ [target.id]: _last, ...rest }) => rest);
    let result: { ok: boolean; httpStatus: number | null; at: string };
    try {
      result = await store.webhooks.test(target.id);
    } catch {
      // A call that never got an answer is shown like a refused one, not swallowed.
      result = { ok: false, httpStatus: null, at: new Date().toISOString() };
    } finally {
      setTestingId(null);
    }
    const time = new Date(result.at).toLocaleTimeString(t.lang);
    const status = result.httpStatus === null ? t("webhooks.noAnswer") : String(result.httpStatus);
    setResults((r) => ({
      ...r,
      [target.id]: t(result.ok ? "webhooks.testOk" : "webhooks.testFailed", { status, time }),
    }));
    refresh();
  };

  return (
    <section ref={root}>
      <Panel title={t("webhooks.title")}>
        <Stack gap={3}>
          <p className="text-muted-foreground text-sm">{t("webhooks.intro")}</p>
          <InlineNotice tone="info">{t("webhooks.appOnly")}</InlineNotice>
          {!canPost && <InlineNotice id={noHostId}>{t("webhooks.noHost")}</InlineNotice>}
          {targets.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("webhooks.empty")}</p>
          ) : (
            <Stack gap={2} as="ul">
              {targets.map((target) => (
                <li key={target.id} data-webhook={target.id}>
                  <Stack gap={1}>
                    <ListRow
                      boxed
                      wrap
                      title={<span className="font-medium">{target.name}</span>}
                      meta={
                        <Inline gap={2} className="text-muted-foreground">
                          {[
                            t(`webhooks.types.${target.type}` as Key),
                            t("webhooks.sendsTo", { host: target.urlHost }),
                            t(`webhooks.status.${target.status}` as Key),
                            target.lastHttpStatus === null
                              ? null
                              : t("webhooks.last", { status: target.lastHttpStatus }),
                            target.enabled ? null : t("webhooks.disabled"),
                          ]
                            .filter((part): part is string => part !== null)
                            .map((part) => (
                              <span key={part} className="min-w-0 break-words">
                                {part}
                              </span>
                            ))}
                        </Inline>
                      }
                      trailing={
                        <Inline gap={1}>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("webhooks.test", { name: target.name })}
                            aria-busy={testing.busy && testingId === target.id ? true : undefined}
                            // With no online host that can post a test could only fail: the notice says why (#4403).
                            // While another row's test is out, a press would be swallowed: the row's own busy label says why (#4743).
                            disabled={!canPost || (testing.busy && testingId !== target.id)}
                            aria-describedby={canPost ? undefined : noHostId}
                            onClick={() => testing.run(() => test(target))}
                          >
                            {testing.busy && testingId === target.id
                              ? t("webhooks.testing")
                              : t("webhooks.test", { name: "" }).trim()}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("webhooks.edit", { name: target.name })}
                            data-action="edit"
                            // While a save is out another form would take its refusal: the form's own busy button says why (#5306).
                            disabled={saving.busy}
                            onClick={() => load(draftOf(target), firstField)}
                          >
                            {t("webhooks.edit", { name: "" }).trim()}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t(target.enabled ? "webhooks.disable" : "webhooks.enable", {
                              name: target.name,
                            })}
                            data-action="toggle"
                            disabled={saving.busy}
                            onClick={() => void toggle(target)}
                          >
                            {t(target.enabled ? "webhooks.disable" : "webhooks.enable", {
                              name: "",
                            }).trim()}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("webhooks.remove", { name: target.name })}
                            disabled={saving.busy}
                            onClick={() => setRemoving(target)}
                          >
                            {t("webhooks.remove", { name: "" }).trim()}
                          </Button>
                        </Inline>
                      }
                    />
                    {/* Mounted empty and filled when a test ends, so a screen reader announces it (#5344). */}
                    <output className="block text-muted-foreground text-xs empty:sr-only">
                      {results[target.id] ?? ""}
                    </output>
                  </Stack>
                </li>
              ))}
            </Stack>
          )}
          <output className="sr-only">{said}</output>
          {problem && <InlineNotice tone="error">{problem}</InlineNotice>}
          <h4 className="min-w-0 break-words font-medium text-sm">
            {editing ? t("webhooks.edit", { name: editing.name }) : t("webhooks.add")}
          </h4>
          <Form
            variant="inline"
            aria-label={editing ? t("webhooks.edit", { name: editing.name }) : t("webhooks.add")}
            onSubmit={() => saving.run(save)}
          >
            <Field label={t("webhooks.name")}>
              {(control) => (
                <Input
                  {...control}
                  value={draft.name}
                  onChange={(e) => set({ name: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("webhooks.type")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={draft.type}
                  onChange={(e) => set({ type: e.target.value as WebhookType })}
                >
                  {TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`webhooks.types.${type}` as Key)}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <PasswordField
              key={`url-${draft.type}-${epoch}`}
              label={urlLabel}
              help={urlHelp(Boolean(editing), draft.type, t)}
              value={draft.url}
              onChange={(url) => set({ url })}
              reveal={{
                show: t("webhooks.showField", { field: urlLabel }),
                hide: t("webhooks.hideField", { field: urlLabel }),
              }}
            />
            {takesSecret(draft.type) && (
              <PasswordField
                key={`secret-${draft.type}-${epoch}`}
                label={secretLabel}
                help={editing ? t(secretKeepKey) : undefined}
                value={draft.signing}
                onChange={(signing) => set({ signing })}
                reveal={{
                  show: t("webhooks.showField", { field: secretLabel }),
                  hide: t("webhooks.hideField", { field: secretLabel }),
                }}
              />
            )}
            <Field label={t("webhooks.scope")}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={draft.hostScope}
                  onChange={(e) => set({ hostScope: e.target.value })}
                >
                  <option value="">{t("webhooks.scopeAll")}</option>
                  {hosts.map((host) => (
                    <option key={host.id} value={host.id}>
                      {host.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <fieldset>
              <legend className="font-medium text-sm">{t("webhooks.kinds")}</legend>
              <Stack gap={1}>
                {KINDS.map((kind) => (
                  <label key={kind} className="hit-inline text-sm">
                    <Inline gap={2}>
                      <input
                        type="checkbox"
                        className="hit-control"
                        checked={draft.kinds.includes(kind)}
                        onChange={(e) =>
                          set({
                            kinds: e.target.checked
                              ? [...draft.kinds, kind]
                              : draft.kinds.filter((k) => k !== kind),
                          })
                        }
                      />
                      {t(`webhooks.kind.${kind}` as Key)}
                    </Inline>
                  </label>
                ))}
              </Stack>
            </fieldset>
            {error && <InlineNotice tone="error">{error}</InlineNotice>}
            <FormActions
              submit={t(editing ? "webhooks.saveChanges" : "webhooks.save")}
              busy={saving.busy}
              disabled={!complete}
              disabledReason={t("webhooks.needs")}
              {...(editing
                ? {
                    cancel: t("webhooks.cancel"),
                    onCancel: () =>
                      load(
                        EMPTY,
                        (section) => rowButton(section, editing.id, "edit") ?? firstField(section),
                      ),
                  }
                : {})}
            />
          </Form>
        </Stack>
      </Panel>
      {replacing && (
        <ConfirmDialog
          message={t("webhooks.discardMessage")}
          confirmLabel={t("webhooks.discardConfirm")}
          destructive
          onConfirm={() => {
            setProblem(null);
            focusAfter.current = replacing.pick;
            replaceDraft(replacing.next);
            setReplacing(null);
          }}
          onCancel={() => setReplacing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          message={t("webhooks.removeMessage", { name: removing.name })}
          confirmLabel={t("webhooks.removeConfirm")}
          destructive
          onConfirm={() => {
            void remove(removing);
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  );
}
