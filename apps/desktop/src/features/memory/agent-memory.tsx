import type { MemoryFile, MemorySuggestion } from "@flightdeck/protocol";
import { ChevronRight, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import {
  EmptyState,
  ErrorState,
  Field,
  FieldRow,
  Form,
  FormActions,
  Inline,
  ListRow,
  LoadingState,
  Panel,
  Stack,
  TwoPane,
} from "@/shared/layout/index.ts";
import { composing } from "@/shared/lib/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { nameProblem, newBaseName } from "./domain/memory-name.ts";

/** The types Claude Code gives a memory file; any other type is shown as the file says it. */
const TYPES = ["user", "feedback", "project", "reference"] as const;

/** The file being edited; `hash` is `null` for one that does not exist yet. */
interface Opened {
  name: string;
  hash: string | null;
  /** The text as last read or saved, to tell what changed. */
  saved: string;
}

/**
 * Phase 26: the auto memory Claude Code keeps for the project. Read and edited only on an explicit
 * action, each write behind a confirmation and the hash of what was opened; the cleanup
 * suggestions only point, they never change a file.
 */
export function AgentMemory(
  props: Readonly<{ store: AppStore; hostId: string; projectId: string; active?: boolean }>,
) {
  const { store, hostId, projectId, active = true } = props;
  const { t } = store.i18n;
  const [files, setFiles] = useState<MemoryFile[] | null>(null);
  const [exists, setExists] = useState(true);
  const [suggestions, setSuggestions] = useState<MemorySuggestion[] | null>(null);
  /** The suggestions could not be read: that is not the same as a memory with none. */
  const [suggestFailed, setSuggestFailed] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [text, setText] = useState("");
  const [stale, setStale] = useState<{ content: string; hash: string } | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  /** A write is out: a second one would carry the hash the first one is about to use up. The ref answers two presses in one tick. */
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const [creating, setCreating] = useState(false);
  const [typed, setTyped] = useState("");
  const [confirming, setConfirming] = useState<"save" | { remove: MemoryFile } | null>(null);
  /** What is waiting for the person to say the edits of the open file may go (#3708). */
  const [discarding, setDiscarding] = useState<(() => void) | null>(null);
  /** The list could not be read: that is not the same as a project with no memory. */
  const [failed, setFailed] = useState(false);
  /** Counts the files shown: each one moves the focus to the editor, a save does not. */
  const [shown, setShown] = useState(0);
  const editor = useRef<HTMLTextAreaElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  /** Try again removes the button that was pressed: the focus goes to the first button of the list pane (#4797). */
  const retryFocus = useRetryFocus();

  const load = useCallback(async () => {
    // The list pane has its own Try again: a toast retry would ask again and drop the answer (#5211).
    const listed = await store.hostCommand(hostId, "memory.list", { projectId }, { retry: false });
    if (listed) {
      setFiles(listed.files);
      setExists(listed.exists);
    } else setFiles((kept) => kept ?? []);
    setFailed(listed === null);
    const suggested = await store.hostCommand(hostId, "memory.suggest", { projectId });
    setSuggestions(suggested ? suggested.suggestions : null);
    setSuggestFailed(suggested === null);
  }, [store, hostId, projectId]);

  // A panel kept mounted while another tab shows lists again when its tab comes back: a Claude session may have written a file meanwhile (#4981).
  useEffect(() => {
    if (active) void load();
  }, [load, active]);

  // A file that opens takes the focus: on a narrow window it shows below the list (#4230).
  useEffect(() => {
    if (shown > 0) editor.current?.focus();
  }, [shown]);
  useEffect(() => {
    if (creating) nameField.current?.focus();
  }, [creating]);

  /** Something that replaces the open file asks first when the person typed into it and has not saved. */
  const replacing = (action: () => void) => {
    if (opened && text !== opened.saved) setDiscarding(() => action);
    else action();
  };

  const show = (file: Opened, content: string) => {
    setOpened(file);
    setText(content);
    setStale(null);
    setJustSaved(false);
    setShown((n) => n + 1);
  };

  const cancelCreate = () => {
    setCreating(false);
    setTyped("");
    newButton.current?.focus();
  };

  const open = (name: string) =>
    replacing(() => {
      void (async () => {
        const read = await store.hostCommand(hostId, "memory.read", { projectId, name });
        if (read) show({ name, hash: read.hash, saved: read.content }, read.content);
      })();
    });

  const problem = nameProblem(typed, files?.map((file) => file.name) ?? []);
  const canCreate = typed.trim() !== "" && problem === null;

  const create = () => {
    if (!canCreate) return;
    replacing(() => {
      show({ name: `${newBaseName(typed)}.md`, hash: null, saved: "" }, "");
      setCreating(false);
      setTyped("");
    });
  };

  const save = async () => {
    setConfirming(null);
    if (!opened || writing.current) return;
    writing.current = true;
    setSaving(true);
    try {
      await write(opened);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const write = async (opened: Opened) => {
    const written = await store.hostCommand(hostId, "memory.write", {
      projectId,
      name: opened.name,
      content: text,
      expectedHash: opened.hash,
      confirm: true,
    });
    if (written) {
      setOpened({ ...opened, hash: written.hash, saved: text });
      setJustSaved(true);
      await load();
      return;
    }
    // Refused: when the file changed on disk, say so and keep what the user wrote.
    const now = await store.hostCommand(hostId, "memory.read", { projectId, name: opened.name });
    if (now && now.hash !== opened.hash) setStale({ content: now.content, hash: now.hash });
  };

  const remove = async (file: MemoryFile) => {
    setConfirming(null);
    const done = await store.hostCommand(hostId, "memory.delete", {
      projectId,
      name: file.name,
      expectedHash: file.hash,
      confirm: true,
    });
    if (done) {
      if (opened?.name === file.name) setOpened(null);
      await load();
    }
  };

  if (files === null) return <LoadingState label={t("agent.loading")} />;
  const dirty = opened ? opened.hash === null || text !== opened.saved : false;
  const edited = opened ? text !== opened.saved : false;
  // What sits beside Save: the text has changes the file does not, or the last save went through.
  let note: string | null = null;
  if (edited) note = t("memoryUi.unsaved");
  else if (justSaved && !dirty) note = t("memoryUi.saved");
  const typeWord = (type: string | undefined) =>
    type !== undefined && (TYPES as readonly string[]).includes(type)
      ? t(`memoryUi.type.${type as (typeof TYPES)[number]}`)
      : type;
  const label = (suggestion: MemorySuggestion) => t(`memoryUi.suggestion.${suggestion.kind}`);

  const side = (
    <div ref={retryFocus.holder}>
      <Stack gap={3}>
        {failed && (
          <ErrorState
            message={t("memoryUi.loadFailed")}
            retryLabel={t("agent.retry")}
            onRetry={() => void retryFocus.retry(load)}
          />
        )}
        <Inline>
          <Button ref={newButton} variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {t("memoryUi.new")}
          </Button>
        </Inline>
        {creating && (
          <Panel size="sm">
            <Form variant="inline" onSubmit={create}>
              <Field
                label={t("memoryUi.fileName")}
                help={problem === null ? t("memoryUi.nameRule") : undefined}
                error={problem === null ? undefined : t(`memoryUi.name.${problem}`)}
              >
                {(control) => (
                  <Input
                    {...control}
                    ref={nameField}
                    onKeyDown={(event) => {
                      if (event.key !== "Escape" || composing(event.nativeEvent)) return;
                      // The form closes alone: a screen around it must not also close on this key.
                      event.stopPropagation();
                      cancelCreate();
                    }}
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                  />
                )}
              </Field>
              <FormActions
                submit={t("memoryUi.create")}
                disabled={!canCreate}
                cancel={t("common.cancel")}
                onCancel={cancelCreate}
              />
            </Form>
          </Panel>
        )}
        {!failed && (!exists || files.length === 0) && <EmptyState title={t("memoryUi.empty")} />}
        <Stack as="ul" gap={1} label={t("memoryUi.list")}>
          {files.map((file) => (
            <li key={file.name}>
              <ListRow
                boxed
                selected={opened?.name === file.name}
                leading={
                  opened?.name === file.name ? (
                    <ChevronRight aria-hidden="true" className="size-4" />
                  ) : undefined
                }
                title={
                  <button
                    type="button"
                    aria-label={t("memoryUi.open", { name: file.name })}
                    aria-current={opened?.name === file.name ? "true" : undefined}
                    onClick={() => open(file.name)}
                    className="hit-inline text-left"
                  >
                    <span data-name className="font-medium">
                      {file.name}
                    </span>
                  </button>
                }
                meta={[typeWord(file.type), file.inIndex ? null : t("memoryUi.outOfIndex")]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  file.name !== "MEMORY.md" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("memoryUi.delete", { name: file.name })}
                      onClick={() => setConfirming({ remove: file })}
                    >
                      {t("memoryUi.deleteShort")}
                    </Button>
                  )
                }
              />
            </li>
          ))}
        </Stack>
      </Stack>
    </div>
  );

  return (
    <>
      <TwoPane side={side}>
        <Stack>
          {!opened && <p className="text-muted-foreground text-sm">{t("memoryUi.pick")}</p>}
          {opened && (
            <Stack gap={3}>
              <code className="break-all text-sm">{opened.name}</code>
              {opened.hash === null && (
                <p className="text-muted-foreground text-sm">{t("memoryUi.newFile")}</p>
              )}
              {stale && (
                <InlineNotice>
                  {t("memoryUi.stale")}{" "}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      replacing(() =>
                        show({ ...opened, hash: stale.hash, saved: stale.content }, stale.content),
                      )
                    }
                  >
                    {t("memoryUi.reload")}
                  </Button>
                </InlineNotice>
              )}
              <Textarea
                ref={editor}
                aria-label={t("memoryUi.content", { name: opened.name })}
                rows={14}
                className="font-mono text-sm"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <FieldRow>
                <ActionButton
                  disabled={!dirty}
                  pending={saving}
                  disabledReason={t("memoryUi.nothingChanged")}
                  onClick={() => setConfirming("save")}
                >
                  {t("memoryUi.save")}
                </ActionButton>
                {/* Mounted before its text comes: a live region inserted with its text is often not read. */}
                <output data-slot="memory-saved" className="text-muted-foreground text-sm">
                  {note}
                </output>
              </FieldRow>
            </Stack>
          )}
          <section aria-label={t("memoryUi.suggestions")}>
            <Panel size="sm" title={t("memoryUi.suggestions")}>
              {suggestFailed && (
                <p className="text-muted-foreground text-sm">{t("memoryUi.suggestionsFailed")}</p>
              )}
              {suggestions?.length === 0 && (
                <p className="text-muted-foreground text-sm">{t("memoryUi.noSuggestions")}</p>
              )}
              <Stack as="ul" gap={1} className="text-sm">
                {(suggestions ?? []).map((suggestion) => (
                  <li key={`${suggestion.kind}/${suggestion.files.join(",")}`}>
                    {label(suggestion)}:{" "}
                    {suggestion.files.map((name, i) => (
                      <span key={name}>
                        {i > 0 && ", "}
                        <button
                          type="button"
                          aria-label={t("memoryUi.view", { name })}
                          className="hit-inline underline"
                          onClick={() => open(name)}
                        >
                          {name}
                        </button>
                      </span>
                    ))}
                  </li>
                ))}
              </Stack>
              <p className="text-muted-foreground text-xs">{t("memoryUi.neverAlone")}</p>
            </Panel>
          </section>
        </Stack>
      </TwoPane>

      {discarding && opened && (
        <ConfirmDialog
          message={t("memoryUi.discardMessage", { name: opened.name })}
          confirmLabel={t("memoryUi.discardConfirm")}
          destructive
          onConfirm={() => {
            const action = discarding;
            setDiscarding(null);
            action();
          }}
          onCancel={() => setDiscarding(null)}
        />
      )}
      {confirming === "save" && opened && (
        <ConfirmDialog
          message={t("memoryUi.saveMessage", { name: opened.name })}
          confirmLabel={t("memoryUi.saveConfirm")}
          onConfirm={() => void save()}
          onCancel={() => setConfirming(null)}
        />
      )}
      {confirming && confirming !== "save" && (
        <ConfirmDialog
          message={t("memoryUi.deleteMessage", { name: confirming.remove.name })}
          confirmLabel={t("memoryUi.deleteConfirm")}
          destructive
          onConfirm={() => void remove(confirming.remove)}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
