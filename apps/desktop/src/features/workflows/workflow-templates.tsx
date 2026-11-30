import type { WorkflowTemplate, WorkflowTemplateAdded } from "@flightdeck/protocol";
import { FilePlus2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/context";
import { AppDialogContent, InlineNotice } from "@/shared/feedback/index.ts";
import { useRetryFocus } from "@/shared/hooks/index.ts";
import { ErrorState, Inline, LoadingState, Stack } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { useStoreSlice } from "../../lib/use-store.ts";
import { hasFeature } from "../../lib/version.ts";

/**
 * Issue #79: "Add from a template" on the Workflows screen. A template is a file: the host lists
 * them (the check line already holds the project's test command when it is known) and the person
 * copies one and commits it to the base branch. Issue #1221: a host that offers it can also add
 * the template itself, on a new branch with its PR; never on the base branch. Trust stays on the
 * page behind this dialog, after the merge.
 */
export function WorkflowTemplates(
  props: Readonly<{ store: AppStore; hostId: string; projectId: string }>,
) {
  const t = useT();
  const { store, hostId, projectId } = props;
  const { hosts } = useStoreSlice(store, ["hosts"]);
  const hostInfo = hosts.find((host) => host.id === hostId)?.hostInfo;
  const canAdd = hasFeature(hostInfo?.features, "workflowTemplateAdd", false);
  // Only a near connection may add a template (the host refuses it otherwise); an older host that
  // does not say is asked as before (#3806).
  const far = hostInfo?.near === false;
  /** Null until the host answers. */
  const [templates, setTemplates] = useState<WorkflowTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shownId, setShownId] = useState<string | null>(null);
  /** What the last copy did: nothing yet (or one is on its way), it worked, or the clipboard refused. */
  const [copied, setCopied] = useState<"worked" | "refused" | null>(null);
  /** The template whose button takes the focus back when the list is shown again. */
  const [restore, setRestore] = useState<string | null>(null);
  /**
   * What Add to the project did for each template, by the project it targets: running, or the branch
   * it opened. It lives here, above the dialog's content, because Back and closing unmount the file
   * and would lose the result of a PR the host may still open (#4441).
   */
  const [adds, setAdds] = useState<Record<string, "busy" | WorkflowTemplateAdded>>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Try again removes its own button while the read runs: the focus goes to what the read left (#5215).
  const retryFocus = useRetryFocus();
  const shown = templates?.find((template) => template.id === shownId) ?? null;

  useEffect(() => {
    if (shown) heading.current?.focus();
  }, [shown]);
  useEffect(() => {
    if (shown || restore === null) return;
    list.current?.querySelector<HTMLElement>(`[data-template="${restore}"]`)?.focus();
    setRestore(null);
  }, [shown, restore]);

  const load = async () => {
    // The dialog has its own error and Try again (the toast's retry would drop the answer).
    const result = await store.hostCommand(
      hostId,
      "workflow.templates",
      { projectId },
      { retry: false },
    );
    setFailed(result === null);
    setTemplates(result?.templates ?? null);
  };
  const onOpenChange = (open: boolean) => {
    if (!open) return;
    setTemplates(null);
    setFailed(false);
    setShownId(null);
    setCopied(null);
    void load();
  };
  const show = (template: WorkflowTemplate) => {
    setCopied(null);
    setShownId(template.id);
  };
  const back = () => {
    setRestore(shownId);
    setShownId(null);
  };
  const addKey = (template: WorkflowTemplate) => `${hostId}:${projectId}:${template.id}`;
  const add = async (template: WorkflowTemplate) => {
    const key = addKey(template);
    setAdds((before) => ({ ...before, [key]: "busy" }));
    const payload = { projectId, templateId: template.id, confirm: true };
    // A refusal offers Add again: the toast's retry would add the file and drop the answer (#4968).
    const result = await store.hostCommand(hostId, "workflow.template.add", payload, {
      retry: false,
    });
    // A refusal leaves nothing to remember: Add is offered again.
    setAdds(({ [key]: _, ...rest }) => (result ? { ...rest, [key]: result } : rest));
  };
  const copy = async (template: WorkflowTemplate) => {
    // Emptied first, so a second copy that works is announced again, not left as the same text.
    setCopied(null);
    setCopied((await store.system.copyText(template.yaml)) ? "worked" : "refused");
  };

  return (
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <FilePlus2 aria-hidden="true" />
          {t("workflowsUi.templates.open")}
        </Button>
      </DialogTrigger>
      <AppDialogContent>
        <DialogHeader>
          <DialogTitle>{t("workflowsUi.templates.title")}</DialogTitle>
          <DialogDescription>
            {t(canAdd ? "workflowsUi.templates.introAdd" : "workflowsUi.templates.intro")}
          </DialogDescription>
        </DialogHeader>
        {!shown && (
          <div
            ref={retryFocus.holder}
            tabIndex={-1}
            className="min-w-0 outline-none focus-visible:outline-2 focus-visible:outline-ring"
          >
            {failed && (
              <ErrorState
                message={t("workflowsUi.templates.failed")}
                retryLabel={t("workflowsUi.retry")}
                onRetry={() => {
                  // The alert goes while the host answers, so a second press finds no button (#5215).
                  setFailed(false);
                  void retryFocus.retry(load);
                }}
              />
            )}
            {!failed && templates === null && (
              <LoadingState label={t("workflowsUi.templates.loading")} />
            )}
            {templates?.length === 0 && (
              <InlineNotice tone="info">{t("workflowsUi.templates.none")}</InlineNotice>
            )}
            {templates && templates.length > 0 && (
              <div ref={list}>
                <Stack as="ul" label={t("workflowsUi.templates.list")} gap={3}>
                  <ListedTemplates templates={templates} onShow={show} />
                </Stack>
              </div>
            )}
          </div>
        )}
        {shown && (
          <TemplateFile
            template={shown}
            add={canAdd ? { store, far, state: adds[addKey(shown)], run: () => add(shown) } : null}
            copied={copied}
            headingRef={heading}
            onCopy={() => void copy(shown)}
            onBack={back}
          />
        )}
      </AppDialogContent>
    </Dialog>
  );
}

/** One row per template: what it is and a button that opens its file. */
function ListedTemplates(
  props: Readonly<{
    templates: readonly WorkflowTemplate[];
    onShow(template: WorkflowTemplate): void;
  }>,
) {
  const t = useT();
  return props.templates.map((template) => (
    <li key={template.id} className="rounded-lg border p-3 text-sm">
      <Stack gap={2}>
        <strong>{template.title[t.lang]}</strong>
        <span>{template.description[t.lang]}</span>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          data-template={template.id}
          onClick={() => props.onShow(template)}
        >
          {t("workflowsUi.templates.show", { name: template.title[t.lang] })}
        </Button>
      </Stack>
    </li>
  ));
}

/**
 * Issue #1221: Add to the project, asked first. Idle, asking (the question and its two buttons), or
 * busy while the host commits and opens the PR. The focus goes to the question's answer, stays on it
 * while busy, moves to View the pull request once it is open, and back to Add when the person
 * cancels or the host refuses (the store shows why). The add itself, and so busy and the branch,
 * belongs to the dialog: this file can unmount while the host works (#4441).
 */
function useTemplateAdd(
  state: "busy" | WorkflowTemplateAdded | undefined,
  run: (() => Promise<void>) | null,
) {
  const [asked, setAsked] = useState(false);
  const [backToAdd, setBackToAdd] = useState(false);
  const busy = state === "busy";
  const added = typeof state === "object" ? state : null;
  const phase = busy ? "busy" : asked ? "asking" : "idle";
  const addRef = useRef<HTMLButtonElement>(null);
  const goRef = useRef<HTMLButtonElement>(null);
  const viewRef = useRef<HTMLButtonElement>(null);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (phase === "asking") goRef.current?.focus();
    if (phase === "idle" && backToAdd) {
      addRef.current?.focus();
      setBackToAdd(false);
    }
  }, [phase, backToAdd]);
  useEffect(() => {
    if (added) viewRef.current?.focus();
  }, [added]);
  useEffect(() => {
    // A refusal that ended while this file was open gives the focus back to Add.
    if (wasBusy.current && !busy && !added) setBackToAdd(true);
    wasBusy.current = busy;
  }, [busy, added]);
  const cancel = () => {
    setAsked(false);
    setBackToAdd(true);
  };
  const go = async () => {
    // Busy keeps the button focused (aria-disabled, not disabled): a second press does nothing.
    if (!run || busy) return;
    setAsked(false);
    await run();
  };
  return { phase, added, addRef, goRef, viewRef, ask: () => setAsked(true), cancel, go };
}

/** A template opened: its limits, where to commit it, the file itself and how to copy it. */
function TemplateFile(
  props: Readonly<{
    template: WorkflowTemplate;
    /** Add to the project: its state and how to run it; null when the host does not offer it. */
    add: Readonly<{
      store: AppStore;
      far: boolean;
      state: "busy" | WorkflowTemplateAdded | undefined;
      run(): Promise<void>;
    }> | null;
    copied: "worked" | "refused" | null;
    headingRef: React.RefObject<HTMLHeadingElement | null>;
    onCopy(): void;
    onBack(): void;
  }>,
) {
  const t = useT();
  const { template } = props;
  const adding = useTemplateAdd(props.add?.state, props.add?.run ?? null);
  const name = template.title[t.lang];
  const questionId = useId();
  const farId = useId();
  return (
    <Stack gap={3}>
      <h3 ref={props.headingRef} tabIndex={-1} className="font-semibold text-base outline-none">
        {template.title[t.lang]}
      </h3>
      <p className="text-sm">{template.description[t.lang]}</p>
      <p className="text-muted-foreground text-sm">{template.limits[t.lang]}</p>
      <p className="text-sm">{t("workflowsUi.templates.persona", { persona: template.persona })}</p>
      <p className="text-sm">
        {t("workflowsUi.templates.inputs", { inputs: template.inputs.join(", ") })}
      </p>
      {template.checkFilled === true && (
        <InlineNotice tone="info">{t("workflowsUi.templates.checkFilled")}</InlineNotice>
      )}
      {template.checkFilled === false && (
        <InlineNotice tone="warn">{t("workflowsUi.templates.checkPlaceholder")}</InlineNotice>
      )}
      <p className="wrap-anywhere text-sm">
        {t("workflowsUi.templates.path", { path: template.path })}
      </p>
      <section
        aria-label={t("workflowsUi.templates.file", { path: template.path })}
        // The file can be longer than the dialog: it scrolls, and a keyboard can reach it.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take the focus
        tabIndex={0} // NOSONAR: a region that scrolls must take focus, or the keyboard cannot scroll it (axe scrollable-region-focusable)
        className="max-h-80 overflow-auto rounded-md bg-muted p-3"
      >
        <pre className="font-mono text-xs">{template.yaml}</pre>
      </section>
      <Inline gap={2}>
        {props.add && adding.phase === "idle" && !adding.added && (
          <Button
            ref={adding.addRef}
            disabled={props.add.far}
            aria-describedby={props.add.far ? farId : undefined}
            onClick={adding.ask}
          >
            {t("workflowsUi.templates.add")}
          </Button>
        )}
        <Button variant={props.add ? "outline" : "default"} onClick={props.onCopy}>
          {t("workflowsUi.templates.copy")}
        </Button>
        <Button variant="outline" onClick={props.onBack}>
          {t("workflowsUi.templates.back")}
        </Button>
      </Inline>
      {props.add?.far && (
        <p id={farId} className="text-muted-foreground text-xs">
          {t("workflowsUi.farOnly")}
        </p>
      )}
      {adding.phase !== "idle" && (
        <fieldset aria-label={t("workflowsUi.templates.addAsk", { name })} className="min-w-0">
          <Stack gap={2}>
            <InlineNotice tone="info">
              <span id={questionId}>
                {t("workflowsUi.templates.addConfirm", { path: template.path })}
              </span>
            </InlineNotice>
            <Inline gap={2}>
              <Button
                ref={adding.goRef}
                aria-describedby={questionId}
                aria-disabled={adding.phase === "busy"}
                onClick={() => void adding.go()}
              >
                {t(
                  adding.phase === "busy"
                    ? "workflowsUi.templates.addBusy"
                    : "workflowsUi.templates.addGo",
                )}
              </Button>
              <Button variant="outline" disabled={adding.phase === "busy"} onClick={adding.cancel}>
                {t("workflowsUi.templates.addCancel")}
              </Button>
            </Inline>
          </Stack>
        </fieldset>
      )}
      {/* Always in the page: a live region inserted with its text is often not read. */}
      <div // NOSONAR: holds flow content (a paragraph), which <output> may not
        data-slot="add-status"
        role="status"
      >
        {adding.added && (
          <p className="wrap-anywhere text-sm">
            {t("workflowsUi.templates.added", { branch: adding.added.branch })}
          </p>
        )}
      </div>
      {adding.added && props.add && (
        <Inline gap={2}>
          <Button
            ref={adding.viewRef}
            variant="outline"
            onClick={() => {
              if (adding.added) props.add?.store.openLink(adding.added.url);
            }}
          >
            {t("workflowsUi.templates.viewPr")}
          </Button>
        </Inline>
      )}
      {props.copied === "refused" && (
        <InlineNotice tone="error">{t("workflowsUi.templates.copyFailed")}</InlineNotice>
      )}
      {/* Always in the page: a live region inserted with its text is often not read. */}
      <div // NOSONAR: holds flow content (paragraphs, a list or placeholders), which <output> may not
        data-slot="copy-status"
        role="status"
      >
        {props.copied === "worked" && (
          <p className="rounded-md border px-3 py-2 text-muted-foreground text-sm">
            {t("workflowsUi.templates.copied")}
          </p>
        )}
      </div>
    </Stack>
  );
}
