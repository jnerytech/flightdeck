import type { GithubRepoItem, Issue } from "@flightdeck/protocol";
import { GitBranch } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import type { AppStore } from "@/lib/app-store";
import { ActionButton, AppDialogContent, InlineNotice } from "@/shared/feedback/index.ts";
import { useBusy } from "@/shared/hooks/index.ts";
import { FieldRow, Form, NativeSelect } from "@/shared/layout/index.ts";

/**
 * "Start from GitHub" (phase 37): pick a repository, optionally one of its issues, and the host
 * clones it into an allowed folder and opens a card or a session. The host's gh does the talking
 * to GitHub; this dialog never sees a token.
 */
export function StartFromGithub(
  props: Readonly<{ store: AppStore; hostId: string; onStarted(): void }>,
) {
  const { store, hostId } = props;
  const t = useT();
  const [open, setOpen] = useState(false);
  const noRootsId = useId();
  const [query, setQuery] = useState("");
  const searching = useBusy();
  const [repos, setRepos] = useState<GithubRepoItem[] | null>(null);
  const [repo, setRepo] = useState<string | null>(null);
  /** The issues of `repo`: `loading` while they are read, `failed` when the host refused. */
  const [issues, setIssues] = useState<Issue[] | "loading" | "failed">([]);
  /** Try again is asking: the failure line stays, so the focus stays on its button. */
  const [retrying, setRetrying] = useState(false);
  /** The latest pick: the answer of an older one is dropped. */
  const latestPick = useRef(0);
  const [issue, setIssue] = useState<string | null>(null);
  const [mode, setMode] = useState<"card" | "session">("card");
  const [error, setError] = useState<string | null>(null);
  const roots = store.getState().hosts.find((h) => h.id === hostId)?.info?.allowedRoots ?? [];
  const [root, setRoot] = useState(roots[0] ?? "");

  /**
   * The answer of a command, or null with the refusal said in the dialog. With `current`, the
   * answer of a request the person has left is dropped before it touches the dialog's notice.
   */
  const ask = useCallback(
    async <T,>(
      run: () => Promise<
        | { ok: true; data: T }
        | {
            ok: false;
            code: string;
            message: string;
            reason?: string;
            params?: Record<string, string | number>;
          }
      >,
      current?: () => boolean,
    ): Promise<T | null> => {
      const result = await run();
      if (current && !current()) return null;
      if (result.ok) {
        setError(null);
        return result.data;
      }
      setError(
        refusalText(result.code, result.message, t, {
          ...(result.reason ? { reason: result.reason } : {}),
          ...(result.params ? { params: result.params } : {}),
        }),
      );
      return null;
    },
    [t],
  );

  const load = useCallback(
    async (text?: string) => {
      const found = await ask(() =>
        store.hostRequest(hostId, "github.repos", text?.trim() ? { query: text.trim() } : {}),
      );
      if (found) {
        setRepos(found.repos);
        latestPick.current += 1;
        setRepo(null);
        setIssues([]);
        setRetrying(false);
        setIssue(null);
      }
    },
    [ask, store, hostId],
  );

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  /** Reads the issues of a repository; `again` is Try again on the one shown. */
  const pickRepo = async (name: string, again = false) => {
    latestPick.current += 1;
    const pick = latestPick.current;
    setRetrying(again);
    // The notice above the list announces the refusal: clear the old one so a new failure speaks again.
    setError(null);
    if (!again) {
      setRepo(name);
      setIssue(null);
      setIssues("loading");
    }
    const found = await ask(
      () => store.hostRequest(hostId, "github.issues", { repo: name }),
      () => pick === latestPick.current,
    );
    if (pick !== latestPick.current) return;
    setRetrying(false);
    setIssues(found ? found.issues : "failed");
  };

  const start = async () => {
    if (!repo) return;
    const started = await ask(() =>
      store.hostRequest(hostId, "github.start", {
        repo,
        root,
        mode,
        ...(issue ? { issue } : {}),
      }),
    );
    if (!started) return;
    props.onStarted();
    setOpen(false);
    if (started.sessionId) {
      store.router.push({ name: "session", host: hostId, id: started.sessionId });
    } else {
      store.router.push({ name: "board", host: hostId, projectId: started.projectId });
    }
  };

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <GitBranch aria-hidden="true" />
        {t("githubStart.open")}
      </Button>
      {open && (
        <Dialog open onOpenChange={(next) => !next && setOpen(false)}>
          <AppDialogContent>
            <DialogHeader>
              <DialogTitle>{t("githubStart.title")}</DialogTitle>
              <DialogDescription>{t("githubStart.description")}</DialogDescription>
            </DialogHeader>
            {error && <InlineNotice tone="error">{error}</InlineNotice>}
            <section className="find-block">
              <Form variant="inline" onSubmit={() => searching.run(() => load(query))}>
                <div className="flex gap-2">
                  <Input
                    aria-label={t("githubStart.search")}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <ActionButton type="submit" variant="outline" size="sm" pending={searching.busy}>
                    {t("githubStart.searchButton")}
                  </ActionButton>
                </div>
              </Form>
              {repos?.length === 0 && (
                <p className="text-muted-foreground text-sm">{t("githubStart.noRepos")}</p>
              )}
              {repos && repos.length > 0 && (
                <ul aria-label={t("githubStart.repos")} className="check-list">
                  {repos.map((item) => (
                    <li key={item.name}>
                      <label className="check-line">
                        <input
                          type="radio"
                          name="github-repo"
                          className="hit-control"
                          checked={repo === item.name}
                          onChange={() => void pickRepo(item.name)}
                        />
                        <span className="check-path font-mono text-xs">
                          {item.name}
                          {item.private ? ` (${t("githubStart.private")})` : ""}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {repo && (
              <section aria-label={t("githubStart.issues", { repo })} className="find-block">
                <p className="font-medium text-sm">{t("githubStart.issues", { repo })}</p>
                <label className="check-line">
                  <input
                    type="radio"
                    name="github-issue"
                    className="hit-control"
                    checked={issue === null}
                    onChange={() => setIssue(null)}
                  />
                  <span className="text-sm">{t("githubStart.wholeRepo")}</span>
                </label>
                {issues === "loading" && (
                  <output className="text-muted-foreground text-sm">
                    {t("githubStart.issuesLoading")}
                  </output>
                )}
                {issues === "failed" && (
                  <FieldRow>
                    {retrying ? (
                      <output className="text-muted-foreground text-sm">
                        {t("githubStart.issuesLoading")}
                      </output>
                    ) : (
                      <p className="text-sm text-status-error">{t("githubStart.issuesFailed")}</p>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      aria-disabled={retrying}
                      className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                      onClick={() => !retrying && void pickRepo(repo, true)}
                    >
                      {t("githubStart.issuesRetry")}
                    </Button>
                  </FieldRow>
                )}
                {Array.isArray(issues) && issues.length === 0 && (
                  <p className="text-muted-foreground text-sm">{t("githubStart.noIssues")}</p>
                )}
                {Array.isArray(issues) &&
                  issues.map((item) => (
                    <label key={item.id} className="check-line">
                      <input
                        type="radio"
                        name="github-issue"
                        className="hit-control"
                        checked={issue === item.id}
                        onChange={() => setIssue(item.id)}
                      />
                      <span className="check-path text-sm">
                        #{item.id} {item.title}
                      </span>
                    </label>
                  ))}
              </section>
            )}
            <section className="find-block">
              {roots.length === 0 ? (
                <InlineNotice id={noRootsId}>{t("githubStart.noRoots")}</InlineNotice>
              ) : (
                <NativeSelect
                  aria-label={t("githubStart.folder")}
                  value={root}
                  onChange={(e) => setRoot(e.target.value)}
                >
                  {roots.map((folder) => (
                    <option key={folder} value={folder}>
                      {folder}
                    </option>
                  ))}
                </NativeSelect>
              )}
              <fieldset className="flex flex-col gap-1">
                <legend className="text-muted-foreground text-xs">{t("githubStart.mode")}</legend>
                {(["card", "session"] as const).map((kind) => (
                  <label key={kind} className="check-line">
                    <input
                      type="radio"
                      name="github-mode"
                      className="hit-control"
                      checked={mode === kind}
                      onChange={() => setMode(kind)}
                    />
                    <span className="text-sm">
                      {kind === "card" ? t("githubStart.modeCard") : t("githubStart.modeSession")}
                    </span>
                  </label>
                ))}
              </fieldset>
            </section>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                {t("common.cancel")}
              </Button>
              <ActionButton
                disabled={!repo || !root}
                {...(repo ? {} : { disabledReason: t("githubStart.pickRepo") })}
                {...(repo && roots.length === 0 ? { "aria-describedby": noRootsId } : {})}
                onClick={start}
              >
                {t("githubStart.start")}
              </ActionButton>
            </DialogFooter>
          </AppDialogContent>
        </Dialog>
      )}
    </>
  );
}
