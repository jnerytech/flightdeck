import { type SnippetContext, SnippetModelError } from "@flightdeck/protocol";
import { memo, useId, useRef, useState } from "react";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RequestError } from "@/features/hosts/index.ts";
import type { AppSnippet } from "@/features/snippets";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import type { AppState, AppStore } from "@/lib/app-store";
import { useStoreSlice } from "@/lib/use-store";
import { cn } from "@/lib/utils";
import { ActionButton, AppDialogContent } from "@/shared/feedback/index.ts";
import { PROMPT_TEXT } from "./prompt-text.ts";

const SELECT = "h-9 rounded-md border bg-transparent px-2";

/** Which snippet the palette chose: one of a host's (`hostId`), or a global one of the app. */
export interface SnippetChoice {
  hostId: string | null;
  snippetId: string;
  /** The snippet itself, when it comes from a list the store does not keep (a project's). */
  snippet?: AppSnippet;
}

/** The snippet a choice names, from the host's list the palette read or from the app's globals. */
function chosenSnippet(
  store: AppStore,
  state: Pick<AppState, "snippets" | "externals" | "hosts">,
  choice: SnippetChoice,
): AppSnippet | undefined {
  if (choice.snippet) return choice.snippet;
  return choice.hostId
    ? state.snippets[choice.hostId]?.find((s) => s.id === choice.snippetId)
    : store.snippets.global.list().find((s) => s.id === choice.snippetId);
}

const SNIPPETUSE_KEYS = ["hosts", "snippets", "externals"] as const;

/**
 * Phase 18: fills a snippet's fields and uses it: pasted into the terminal on screen (with Enter
 * or not), run in a new terminal tab at a folder, or copied. A command of an untrusted versioned
 * file only pastes.
 */
export const SnippetUse = memo(function SnippetUse(props: {
  store: AppStore;
  choice: SnippetChoice;
  onClose(): void;
}) {
  const t = useT();
  const id = useId();
  const { store, choice } = props;
  const state = useStoreSlice(store, SNIPPETUSE_KEYS);
  const snippet = chosenSnippet(store, state, choice);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (snippet?.fields ?? []).map((f) => [f.name, f.default ?? f.options[0] ?? ""]),
    ),
  );
  const [folder, setFolder] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** A paste went through: the person is back in the terminal they pasted into (#4901). */
  const pasted = useRef(false);
  if (!snippet) return null;

  const route = store.router.current;
  // A global snippet pastes into any host's terminal; a host's, only into that host's.
  const terminal =
    route.name === "terminal" && (choice.hostId === null || route.host === choice.hostId)
      ? route
      : null;
  const isCommand = snippet.type === "command";
  const own = Object.fromEntries(
    snippet.fields.filter((f) => !f.special).map((f) => [f.name, values[f.name] ?? ""]),
  );
  const context: SnippetContext = Object.fromEntries(
    snippet.fields
      .filter((f) => f.special && f.name !== "branch" && (values[f.name] ?? "") !== "")
      .map((f) => [f.name, values[f.name] as string]),
  );

  // A prompt goes to the managed session on screen (of this host, for a host's snippet).
  const session =
    route.name === "session" && (choice.hostId === null || route.host === choice.hostId)
      ? route
      : null;

  // Or to the controllable terminal session on screen.
  const external =
    route.name === "external" &&
    state.externals[`${route.host}/${route.claudeSessionId}`]?.controllable &&
    (choice.hostId === null || route.host === choice.hostId)
      ? route
      : null;

  const done = () => props.onClose();
  const fail = (message: string) => setError(message);
  /**
   * What a button runs: a refusal of the terminal or the host (a global snippet goes through the
   * terminal client, which throws it) is said in the dialog, as the host snippet's own is (#3968).
   */
  const attempt = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
    } catch (error_) {
      if (!(error_ instanceof RequestError)) throw error_;
      fail(refusalText(error_.code, error_.message, t, error_));
    }
  };

  const paste = async (enter: boolean) => {
    if (!terminal) return;
    if (choice.hostId === null) {
      const text = fillGlobal();
      if (text === null) return;
      await store.terminals
        .host(terminal.host)
        .write(terminal.terminalId, enter ? `${text}\r` : text);
      pasted.current = true;
      return done();
    }
    const result = await store.hostRequest(choice.hostId, "snippets.use", {
      id: snippet.id,
      action: "paste",
      terminalId: terminal.terminalId,
      values: own,
      context,
      enter,
    });
    if (!result.ok) return fail(refusalText(result.code, result.message, t, result));
    pasted.current = true;
    done();
  };

  /** A global command opens a terminal on the host on screen, else the first online one. */
  const runGlobalInNewTab = async () => {
    const hostId =
      ("host" in route ? route.host : undefined) ??
      state.hosts.find((h) => h.status === "online")?.id;
    if (!hostId) return;
    const text = fillGlobal();
    if (text === null) return;
    const { terminalId } = await store.terminals.host(hostId).open(folder, 120, 30);
    await store.terminals.host(hostId).write(terminalId, `${text}\r`);
    store.hostTabs.open({ name: "terminal", host: hostId, terminalId });
    done();
  };

  const runInNewTab = async () => {
    if (!choice.hostId) return runGlobalInNewTab();
    const result = await store.hostRequest(choice.hostId, "snippets.use", {
      id: snippet.id,
      action: "run",
      values: own,
      context: { ...context, cwd: folder },
    });
    if (!result.ok) return fail(refusalText(result.code, result.message, t, result));
    if (result.data.terminal) {
      store.hostTabs.open({
        name: "terminal",
        host: choice.hostId,
        terminalId: result.data.terminal.terminalId,
      });
    }
    done();
  };

  /** A global snippet is filled by the app itself; the use counts. */
  const fillGlobal = (): string | null => {
    try {
      return store.snippets.global.use(snippet.id, own, context);
    } catch (error_) {
      if (!(error_ instanceof SnippetModelError)) throw error_;
      fail(refusalText(error_.code, error_.message, t, error_));
      return null;
    }
  };

  const send = async () => {
    if (!session && !external) return;
    if (choice.hostId === null) {
      const text = fillGlobal();
      if (text === null) return;
      if (external) {
        await store.hostCommand(external.host, "external.message", {
          claudeSessionId: external.claudeSessionId,
          text,
        });
      } else await store.commands.send(text);
      return done();
    }
    const result = await store.hostRequest(choice.hostId, "snippets.use", {
      id: snippet.id,
      action: "send",
      ...(external ? { claudeSessionId: external.claudeSessionId } : { sessionId: session?.id }),
      values: own,
      context,
    });
    return result.ok ? done() : fail(refusalText(result.code, result.message, t, result));
  };

  /** A new session on the snippet's host (a global one: the host on screen, else the first online). */
  const newSession = async () => {
    const hostId =
      choice.hostId ??
      ("host" in route ? route.host : undefined) ??
      state.hosts.find((h) => h.status === "online")?.id;
    if (!hostId) return;
    let text: string | null;
    if (choice.hostId === null) text = fillGlobal();
    else {
      const result = await store.hostRequest(choice.hostId, "snippets.render", {
        id: snippet.id,
        values: own,
        context,
      });
      // A field still to fill: the prompt goes as written, for the person to complete.
      text = result.ok ? result.data.text : (snippet.text ?? "");
    }
    if (text === null) return;
    store.router.push({ name: "new-session", host: hostId, prompt: text });
    done();
  };

  const copy = async () => {
    let text: string | null;
    if (choice.hostId === null) text = fillGlobal();
    else {
      const result = await store.hostRequest(choice.hostId, "snippets.render", {
        id: snippet.id,
        values: own,
        context,
      });
      if (!result.ok) return fail(refusalText(result.code, result.message, t, result));
      text = result.data.text;
    }
    if (text === null) return;
    await store.system.copyText(text);
    done();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()}>
      <AppDialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          // The terminal's own input, so the next key goes to the shell: the opener (the palette) is gone.
          const input = document.querySelector<HTMLElement>("[data-terminal-area] textarea");
          if (!pasted.current || !input) return;
          event.preventDefault();
          input.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {t("snippets.use.title", { name: snippet.name })}
          </DialogTitle>
        </DialogHeader>
        <p className={cn(PROMPT_TEXT, "text-muted-foreground text-sm")}>
          {snippet.run ?? snippet.text}
        </p>
        {snippet.fields.map((field) => (
          <div key={field.name} className="flex flex-col gap-1 text-sm">
            <label htmlFor={`${id}-${field.name}`}>
              {field.special ? t("snippets.editor.special", { name: field.name }) : field.name}
            </label>
            {field.options.length > 0 ? (
              <select
                id={`${id}-${field.name}`}
                className={SELECT}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              >
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id={`${id}-${field.name}`}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              />
            )}
          </div>
        ))}
        {isCommand && (
          <div className="flex flex-col gap-1 text-sm">
            <label htmlFor={`${id}-folder`}>{t("snippets.use.folder")}</label>
            <Input id={`${id}-folder`} value={folder} onChange={(e) => setFolder(e.target.value)} />
          </div>
        )}
        {!snippet.runnable && <p className="text-sm">{t("snippets.use.untrusted")}</p>}
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter className="flex-wrap">
          {isCommand && terminal && (
            <>
              <ActionButton variant="outline" onClick={() => attempt(() => paste(false))}>
                {t("snippets.use.paste")}
              </ActionButton>
              <ActionButton disabled={!snippet.runnable} onClick={() => attempt(() => paste(true))}>
                {t("snippets.use.pasteRun")}
              </ActionButton>
            </>
          )}
          {isCommand && (
            <ActionButton
              variant="outline"
              disabled={!snippet.runnable || folder.trim() === ""}
              {...(snippet.runnable ? { disabledReason: t("snippets.use.folderNeeded") } : {})}
              onClick={() => attempt(runInNewTab)}
            >
              {t("snippets.use.run")}
            </ActionButton>
          )}
          {!isCommand && (session || external) && (
            <ActionButton onClick={() => attempt(send)}>{t("snippets.use.send")}</ActionButton>
          )}
          {!isCommand && (
            <ActionButton variant="outline" onClick={() => attempt(newSession)}>
              {t("snippets.use.newSession")}
            </ActionButton>
          )}
          <ActionButton variant="outline" onClick={() => attempt(copy)}>
            {t("snippets.use.copy")}
          </ActionButton>
        </DialogFooter>
      </AppDialogContent>
    </Dialog>
  );
});
