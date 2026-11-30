import type { CommandPayload, EffortLevel, PermissionMode } from "@flightdeck/protocol";
import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AssistField } from "@/features/assistant/ui.ts";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/shared/feedback/index.ts";
import { Field, Form, FormActions, NativeSelect, Page, Stack } from "@/shared/layout/index.ts";
import { composing } from "@/shared/lib/index.ts";
import type { Key, T } from "../../i18n/index.ts";
import type { AppStore, HostView } from "../../lib/app-store.ts";
import { FolderPicker } from "../hosts/ui.ts";
import {
  choicesToKeep,
  createPayload,
  opensMoreOptions,
  promptMissing,
  sessionModes,
  startChoices,
} from "./domain/new-session.ts";
import { CLAUDE_MODELS } from "./domain/new-session-choices.ts";
import { ModelOptions } from "./model-options.tsx";
import { useFolderChoice } from "./use-folder-choice.ts";

const EFFORTS: EffortLevel[] = ["low", "medium", "high", "xhigh", "max"];
type Runtime = "claude" | "opencode";

/** `onCreate` may answer with a promise: the button stays busy until it settles. */
const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  typeof (value as PromiseLike<unknown> | undefined)?.then === "function";

type ModelRead = "loading" | "failed" | { models: string[] };

/** What the Model field says about the OpenCode list: waiting, refused, or really empty. */
function modelsStatus(
  read: ModelRead,
  t: T,
): { kind: "loading" | "failed" | "empty"; text: string } | null {
  if (read === "loading") return { kind: "loading", text: t("newSession.modelsLoading") };
  if (read === "failed") return { kind: "failed", text: t("newSession.modelsFailed") };
  if (read.models.length === 0) return { kind: "empty", text: t("newSession.modelsNone") };
  return null;
}

/** New session on a host: folder inside one of its allowedRoots, name, permission mode, prompt. */
export function NewSessionForm(
  props: Readonly<{
    host: HostView;
    /** Lets the folder be browsed on the host; without it the folder is typed. */
    store?: AppStore;
    onCreate(payload: CommandPayload<"session.create">): void | Promise<unknown>;
    /** The first prompt, filled in (a snippet, phase 18). */
    prompt?: string;
    /** The session cannot start without a first prompt (a background session, #940). */
    promptRequired?: boolean;
    /** More fields above Criar sessão: the persona picker (phase 20). */
    extra?: React.ReactNode;
    /** Something in `extra` is set (a persona, background), so More options opens (issue #1135). */
    extraSet?: boolean;
    /** Told the folder as it is chosen, so what depends on it (a client's persona) can follow. */
    onFolder?(cwd: string): void;
    /** The hosts a session can start on (online); the form offers a choice when there are two or more. */
    hosts?: Array<{ id: string; name: string }>;
    onHost?(hostId: string): void;
    /** Opens the host's page, where its folders are added. */
    onAddFolder?(): void;
  }>,
) {
  const t = useT();
  // The folder the last session here started in (issue #1135), while the host still allows it.
  const prefs = props.store?.newSessionPrefs;
  const {
    root,
    sub,
    cwd,
    folders,
    canBrowse,
    browsing,
    setBrowsing,
    setPicked,
    setTypedSub,
    pick,
  } = useFolderChoice({
    host: props.host,
    kept: prefs?.folderOf(props.host.id),
    canAsk: props.store !== undefined,
    onFolder: props.onFolder,
  });
  // The person's own click on More options; until then it follows `wanted` (below).
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  const [latched, setLatched] = useState(false);
  const optionsId = useId();
  const [name, setName] = useState("");
  const allowBypass = props.host.hostInfo?.allowBypassPermissions === true;
  const start = startChoices(prefs?.value, allowBypass ? "bypassPermissions" : "default");
  /** The mode the person picked; until then the form follows what the host starts its sessions in. */
  const [pickedMode, setPickedMode] = useState<PermissionMode | null>(null);
  const [model, setModel] = useState(start.model);
  /** Phase 39: the agent, offered when the host has OpenCode on; its models come from the host. */
  const [runtime, setRuntime] = useState<Runtime>("claude");
  const opencode = runtime === "opencode";
  const mode = pickedMode ?? (opencode ? "default" : start.mode);
  // More options is folded, except that it opens by itself for what would otherwise act unseen: a
  // subfolder, OpenCode, or a setting of the screen's own. Once open for that it stays open, so
  // the field being edited never disappears from under the cursor.
  const wanted = opensMoreOptions(sub, opencode, props.extraSet === true);
  if (wanted && !latched) setLatched(true);
  const more = moreOpen ?? latched;
  const hasOpenCode =
    props.host.hostInfo?.runtimes?.some((r) => r.kind === "opencode" && r.available) === true;
  /** The OpenCode model list: being read, refused, or answered (an empty answer is not a refusal). */
  const [openCodeModels, setOpenCodeModels] = useState<ModelRead>("loading");
  /** Try again bumps it, and the read below runs again. */
  const [modelReads, setModelReads] = useState(0);
  const modelSelect = useRef<HTMLSelectElement>(null);
  const [effort, setEffort] = useState<EffortLevel | "">("");
  const { store } = props;
  const hostId = props.host.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: modelReads only asks for a new read
  useEffect(() => {
    if (!opencode || !store) return;
    let live = true;
    setOpenCodeModels("loading");
    void store.hostRequest(hostId, "runtime.models", { runtime: "opencode" }).then((result) => {
      if (live) {
        setOpenCodeModels(result.ok ? { models: result.data.models.map((m) => m.id) } : "failed");
      }
    });
    return () => {
      live = false;
    };
  }, [opencode, store, hostId, modelReads]);
  const chooseRuntime = (next: Runtime) => {
    setRuntime(next);
    setModel("");
    setPickedMode(null);
  };
  const [prompt, setPrompt] = useState(props.prompt ?? "");
  /** A required prompt is still empty; OpenCode sessions are not started in the background. */
  const missingPrompt = promptMissing(props.promptRequired === true, opencode, prompt);
  /** The session is being created: the button is busy and a second press does nothing. */
  const [creating, setCreating] = useState(false);
  /** Bypass picked by hand asks again each time the session is created. */
  const [asking, setAsking] = useState(false);
  const modes = sessionModes(opencode, allowBypass);
  const listed = typeof openCodeModels === "object" ? openCodeModels.models : [];
  const models = opencode ? listed : CLAUDE_MODELS;
  /** What the Model field says about the OpenCode list, apart from the list itself. */
  const modelsHelp = opencode && store ? modelsStatus(openCodeModels, t) : null;
  const submit = (confirmed = false) => {
    if (!root || creating || missingPrompt) return;
    if (pickedMode === "bypassPermissions" && !confirmed) {
      setAsking(true);
      return;
    }
    setAsking(false);
    // OpenCode's modes and models are its own: only the folder is kept from such a session.
    if (prefs) {
      prefs.remember(props.host.id, {
        root,
        sub,
        ...choicesToKeep({ opencode, last: prefs.value, mode, model }),
      });
    }
    const done = props.onCreate(
      createPayload({ cwd, prompt, mode, model, name, opencode, effort }),
    );
    if (isThenable(done)) {
      setCreating(true);
      const finished = () => setCreating(false);
      done.then(finished, finished);
    }
  };
  // The dead end of a host with no allowed folder: the reason, shown in the Folder field and under the button; the way out is in the field only, so it is one tab stop.
  const needFolder = <span>{t("newSession.needFolder")}</span>;
  const addFolder = props.onAddFolder && (
    <Button type="button" variant="link" onClick={props.onAddFolder}>
      {t("newSession.addFolder", { host: props.host.name })}
    </Button>
  );
  return (
    <Page title={t("newSession.title", { host: props.host.name })}>
      <Form onSubmit={() => submit()}>
        {props.hosts && props.hosts.length > 1 && props.onHost && (
          <Field label={t("newSession.host")}>
            {(control) => (
              <NativeSelect
                {...control}
                value={props.host.id}
                onChange={(e) => props.onHost?.(e.target.value)}
              >
                {props.hosts?.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        )}
        <Field label={t("newSession.prompt")}>
          {(control) => {
            const area = (assist?: { onKeyDown?(event: React.KeyboardEvent): void }) => (
              <Textarea
                {...control}
                {...assist}
                // The task is what the person came to write: the form opens on it (issue #1135).
                autoFocus
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  assist?.onKeyDown?.(e);
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !composing(e.nativeEvent)) {
                    e.preventDefault();
                    submit();
                  }
                }}
                placeholder={t("newSession.optional")}
                className="min-h-28"
              />
            );
            // The AI wand (phase 40): it improves the prompt and never starts the session.
            return store ? (
              <AssistField
                binding={{
                  controller: store.assistant,
                  kind: "prompt",
                  fieldHostId: hostId,
                  ...(cwd ? { cwd } : {}),
                  openSettings: () => store.router.push({ name: "settings", section: "assistant" }),
                }}
                value={prompt}
                onChange={setPrompt}
                t={t}
              >
                {area}
              </AssistField>
            ) : (
              area()
            );
          }}
        </Field>
        {folders.length > 0 ? (
          <Field label={t("newSession.folder")}>
            {(control) => (
              <NativeSelect {...control} value={root} onChange={(e) => setPicked(e.target.value)}>
                {folders.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
        ) : (
          // No allowed folder: no session can start, so the field says it here, not only under the button (#4388).
          <Stack gap={1}>
            <span className="text-sm">{t("newSession.folder")}</span>
            <p className="text-muted-foreground text-sm">
              {needFolder} {addFolder}
            </p>
          </Stack>
        )}
        {canBrowse && folders.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => setBrowsing(true)}
          >
            {t("folderPicker.browse")}
          </Button>
        )}
        {browsing && props.store && canBrowse && (
          <FolderPicker
            store={props.store}
            host={props.host}
            onPick={pick}
            onClose={() => setBrowsing(false)}
          />
        )}
        <Field label={t("newSession.mode")}>
          {(control) => (
            <>
              <NativeSelect
                {...control}
                value={mode}
                onChange={(e) => setPickedMode(e.target.value as PermissionMode)}
              >
                {modes.map((m) => (
                  <option key={m} value={m}>
                    {t("modes.option", {
                      name: t(`modes.${m}.name` as Key),
                      description: t(`modes.${m}.description` as Key),
                    })}
                  </option>
                ))}
              </NativeSelect>
              {mode === "bypassPermissions" && (
                <p role="alert" className="text-status-error text-xs">
                  {t("modes.bypassWarning")}
                </p>
              )}
            </>
          )}
        </Field>
        <Field label={t("session.modelLabel")}>
          {(control) => (
            <>
              <NativeSelect
                {...control}
                ref={modelSelect}
                value={model}
                onChange={(e) => setModel(e.target.value)}
              >
                <option value="">{t("session.modelDefault")}</option>
                <ModelOptions models={models} />
              </NativeSelect>
              {/* Not the Field's help or error: the default model is still a valid choice, so the
                  select is not marked invalid, and the wait is announced politely. */}
              {modelsHelp?.kind === "failed" && (
                <>
                  <p role="alert" className="text-status-error text-xs">
                    {modelsHelp.text}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      // The button leaves with the failure: keep the focus in the field.
                      modelSelect.current?.focus();
                      setModelReads((n) => n + 1);
                    }}
                  >
                    {t("newSession.modelsRetry")}
                  </Button>
                </>
              )}
              {modelsHelp && modelsHelp.kind !== "failed" && (
                <output className="text-muted-foreground text-xs">{modelsHelp.text}</output>
              )}
            </>
          )}
        </Field>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          aria-expanded={more}
          aria-controls={optionsId}
          onClick={() => setMoreOpen(!more)}
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-4 transition-transform", more && "rotate-90")}
          />
          {t("newSession.moreOptions")}
        </Button>
        <div id={optionsId} hidden={!more}>
          <Stack gap={4}>
            {hasOpenCode && (
              <Field label={t("newSession.agent")}>
                {(control) => (
                  <NativeSelect
                    {...control}
                    value={runtime}
                    onChange={(e) => chooseRuntime(e.target.value as Runtime)}
                  >
                    <option value="claude">{t("newSession.agentClaude")}</option>
                    <option value="opencode">{t("newSession.agentOpenCode")}</option>
                  </NativeSelect>
                )}
              </Field>
            )}
            <Field label={t("newSession.subfolder")}>
              {(control) => (
                <Input
                  {...control}
                  value={sub}
                  onChange={(e) => setTypedSub(e.target.value)}
                  placeholder={t("newSession.optional")}
                />
              )}
            </Field>
            <Field label={t("newSession.name")}>
              {(control) => (
                <Input
                  {...control}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("newSession.optional")}
                />
              )}
            </Field>
            {opencode && (
              <Field label={t("newSession.effort")}>
                {(control) => (
                  <NativeSelect
                    {...control}
                    value={effort}
                    onChange={(e) => setEffort(e.target.value as EffortLevel | "")}
                  >
                    <option value="">{t("newSession.effortDefault")}</option>
                    {EFFORTS.map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            )}
            {!opencode && props.extra}
          </Stack>
        </div>
        {asking && (
          <ConfirmDialog
            destructive
            message={t("newSession.bypassMessage", { host: props.host.name, folder: cwd })}
            confirmLabel={t("newSession.bypassConfirm")}
            onCancel={() => setAsking(false)}
            onConfirm={() => submit(true)}
          />
        )}
        <FormActions
          sticky
          submit={t("newSession.create")}
          busy={creating}
          disabled={!root || missingPrompt}
          disabledReason={root ? t("newSession.needPrompt") : needFolder}
        />
      </Form>
    </Page>
  );
}
