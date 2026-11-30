import type { DiffFile, FileEntry, FileListing } from "@flightdeck/protocol";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors";
import { Inline, Stack, TreeBranch, TreeItem } from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { affectedDirs } from "./domain/file-changes.ts";
import { FileSearch } from "./file-search.tsx";
import { LazyFileViewer } from "./lazy-file-viewer.ts";

/** A folder as the explorer has it: on its way, listed, or refused with the text to show. */
type Folder = "loading" | FileListing | { refused: string };

const pathOf = (dir: string, name: string) => (dir === "" ? name : `${dir}/${name}`);

/** The mark of a name button: the stylesheet makes it wrap and grow taller, so a long name stays inside a 360 px panel (#4676). */
const NAME_BUTTON = { "data-name-button": "" } as const;

/** Arrow Down and Up, Home and End move the focus across the names that are on screen; false for any other key. */
function moveByKey(event: KeyboardEvent, region: HTMLElement): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  const names = [...region.querySelectorAll<HTMLElement>("[data-name-button]")];
  const at = names.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return false;
  if (event.key === "ArrowDown") names[Math.min(at + 1, names.length - 1)]?.focus();
  else if (event.key === "ArrowUp") names[Math.max(at - 1, 0)]?.focus();
  else if (event.key === "Home") names[0]?.focus();
  else if (event.key === "End") names[names.length - 1]?.focus();
  else return false;
  return true;
}

/**
 * The files of a session's repository as a tree (issue #506): folders open on click and are asked
 * for once, a changed file carries its status from the Changes tab's diff, a credential shows as
 * hidden, and a filter keeps the names that match among the folders already open. With `search`
 * (a host with `file.search`, #797), a search over the whole repository takes the filter's place.
 */
export function FileExplorer(
  props: Readonly<{ store: AppStore; hostId: string; target: string; search?: boolean }>,
) {
  const t = useT();
  const { store, hostId, target } = props;
  const [folders, setFolders] = useState<Record<string, Folder>>({});
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [changes, setChanges] = useState<DiffFile[]>([]);
  /** The repository's folder on the host, from the diff: what makes a path whole. */
  const [root, setRoot] = useState<string | null>(null);
  /** The file open in the viewer, at a line when a content match opened it (#827). */
  const [viewing, setViewing] = useState<{ path: string; line?: number } | null>(null);
  /** The button that opened the viewer: Close gives the focus back to it (#3850). */
  const opener = useRef<HTMLElement | null>(null);
  const region = useRef<HTMLElement>(null);
  /** How many times a file was opened: the viewer takes the focus on each, even for the same file. */
  const [opens, setOpens] = useState(0);
  const openFile = (path: string, line: number | undefined, from: HTMLElement | null) => {
    opener.current = from;
    setOpens((n) => n + 1);
    setViewing(line === undefined ? { path } : { path, line });
  };
  const closeFile = () => {
    setViewing(null);
    // The button is gone when its folder closed or its search result changed: the region takes it.
    const back = opener.current?.isConnected ? opener.current : region.current;
    back?.focus();
  };

  /** What a screen reader hears when a folder turns out empty: the line is always in the page, so its change is read out (#5351). */
  const [note, setNote] = useState("");
  /** Which folder was asked for last: a late answer of an earlier one does not set the note. */
  const lastAsked = useRef(0);

  useEffect(() => {
    const root = region.current;
    if (!root) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (moveByKey(event, root)) event.preventDefault();
    };
    root.addEventListener("keydown", onKeyDown);
    return () => root.removeEventListener("keydown", onKeyDown);
  }, []);

  /** The refused folders being asked again: their row stays, so the keyboard stays on Try again (#4675). */
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(
    async (dir: string, keepRow = false) => {
      if (!keepRow) setFolders((known) => ({ ...known, [dir]: "loading" }));
      const asked = ++lastAsked.current;
      setNote("");
      const result = await store.hostRequest(hostId, "file.list", { target, dir });
      if (
        asked === lastAsked.current &&
        dir !== "" &&
        result.ok &&
        result.data.entries.length === 0
      ) {
        setNote(t("files.emptyNamed", { path: dir }));
      }
      const folder = result.ok
        ? result.data
        : { refused: refusalText(result.code, result.message, t, result) };
      setFolders((known) => ({ ...known, [dir]: folder }));
    },
    [store, hostId, target, t],
  );

  useEffect(() => {
    void load("");
  }, [load]);

  /** The folders listed so far, for the live refresh below to read without re-subscribing. */
  const listed = useRef(folders);
  listed.current = folders;
  /** The diff as last seen: what a new one is compared with. */
  const seen = useRef<DiffFile[]>([]);

  /** Lists a folder again behind the entries on screen: a refusal keeps what was there. */
  const relist = useCallback(
    async (dir: string) => {
      const result = await store.hostRequest(hostId, "file.list", { target, dir });
      if (result.ok) setFolders((known) => ({ ...known, [dir]: result.data }));
    },
    [store, hostId, target],
  );

  // The marks follow the same diff as the Changes tab: read once, then live.
  useEffect(() => {
    void store.hostRequest(hostId, "changes.get", { target }).then((result) => {
      if (!result.ok) return;
      seen.current = result.data.files;
      setChanges(result.data.files);
      setRoot(result.data.root);
    });
    return store.watchChanges(hostId, target, (update) => {
      // A file the session writes (or removes) shows in its folder without reopening the tab:
      // the folders already listed above it are asked again, no other.
      const dirs = affectedDirs(seen.current, update.files);
      seen.current = update.files;
      for (const dir of dirs) {
        const known = listed.current[dir];
        if (typeof known === "object" && "entries" in known) void relist(dir);
      }
      setChanges(update.files);
      setRoot(update.root);
    });
  }, [store, hostId, target, relist]);

  const toggle = (path: string) => {
    const next = new Set(open);
    const opening = !next.has(path);
    if (opening) next.add(path);
    else next.delete(path);
    setOpen(next);
    if (!opening) return;
    // A folder is asked for once; one the host refused is asked again each time it opens (#3971).
    const known = folders[path];
    const refused = typeof known === "object" && "refused" in known;
    if (!known || (refused && !retrying.has(path))) void load(path);
  };

  const status = new Map(changes.map((file) => [file.path, file.status]));
  const changedInside = (dir: string) => changes.some((file) => file.path.startsWith(`${dir}/`));
  const needle = query.trim().toLowerCase();

  /** Whether an entry stays under the filter: its name matches, or something open below it does. */
  const kept = (dir: string, entry: FileEntry): boolean => {
    if (needle === "" || entry.name.toLowerCase().includes(needle)) return true;
    const path = pathOf(dir, entry.name);
    const below = folders[path];
    const children = typeof below === "object" && "entries" in below ? below.entries : [];
    return entry.kind === "dir" && open.has(path) && children.some((child) => kept(path, child));
  };

  const row = (dir: string, entry: FileEntry) => {
    const path = pathOf(dir, entry.name);
    const mark = status.get(path);
    const markText = mark ? t(`changes.status.${mark}`) : null; // NOSONAR: a status is a word
    return (
      <TreeItem key={path} id={path}>
        <Stack gap={1}>
          <Inline gap={2} className="text-sm">
            {entry.kind === "dir" ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                {...NAME_BUTTON}
                aria-expanded={open.has(path)}
                onClick={() => toggle(path)}
              >
                {open.has(path) ? (
                  <ChevronDown aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )}
                <span data-name="" className="break-all">
                  {entry.name}
                </span>
              </Button>
            ) : (
              <FileName entry={entry} onOpen={(from) => openFile(path, undefined, from)} />
            )}
            {entry.secret && <Badge variant="outline">{t("files.hidden")}</Badge>}
            {markText && <Badge variant="outline">{markText}</Badge>}
            {entry.kind === "dir" && changedInside(path) && (
              <span className="text-muted-foreground text-xs">{t("files.changedInside")}</span>
            )}
          </Inline>
          {entry.kind === "dir" && open.has(path) && <TreeBranch>{folder(path)}</TreeBranch>}
        </Stack>
      </TreeItem>
    );
  };

  /** A folder's entries under the filter, or why they are not there. */
  function folder(dir: string) {
    const known = folders[dir];
    if (known === undefined || known === "loading") {
      return <li className="text-muted-foreground text-xs">{t("files.loading")}</li>;
    }
    if ("refused" in known) {
      const again = retrying.has(dir);
      const retry = () => {
        if (again) return;
        setRetrying((now) => new Set(now).add(dir));
        void load(dir, true).finally(() =>
          setRetrying((now) => new Set([...now].filter((other) => other !== dir))),
        );
      };
      return (
        <li className="text-destructive text-xs">
          <Inline gap={2}>
            {again ? (
              <output className="text-muted-foreground">{t("files.loading")}</output>
            ) : (
              <span role="alert" className="wrap-anywhere min-w-0">
                {known.refused}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-disabled={again}
              className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
              onClick={retry}
            >
              {t("files.retry")}
            </Button>
          </Inline>
        </li>
      );
    }
    if (known.entries.length === 0) {
      return <li className="text-muted-foreground text-xs">{t("files.empty")}</li>;
    }
    const entries = known.entries.filter((entry) => kept(dir, entry));
    return (
      <>
        {entries.map((entry) => row(dir, entry))}
        {dir === "" && needle !== "" && entries.length === 0 && (
          <li className="text-muted-foreground text-sm">{t("files.noMatch")}</li>
        )}
        {known.truncated && (
          <li className="text-muted-foreground text-xs">{t("files.truncated")}</li>
        )}
      </>
    );
  }

  return (
    <section ref={region} tabIndex={-1} aria-label={t("files.region")}>
      <Stack gap={2}>
        <output data-slot="files-status" className="sr-only">
          {note}
        </output>
        {props.search ? (
          <FileSearch
            store={store}
            hostId={hostId}
            target={target}
            onOpen={(path, line, from) => openFile(path, line, from)}
          >
            <Stack as="ul" gap={1}>
              {folder("")}
            </Stack>
          </FileSearch>
        ) : (
          <>
            <Input
              type="search"
              aria-label={t("files.filter")}
              placeholder={t("files.filter")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Stack as="ul" gap={1}>
              {folder("")}
            </Stack>
          </>
        )}
        {viewing && (
          <Suspense fallback={null}>
            <LazyFileViewer
              key={viewing.path}
              store={store}
              hostId={hostId}
              target={target}
              path={viewing.path}
              line={viewing.line}
              diff={changes.find((file) => file.path === viewing.path)}
              full={root === null ? null : `${root}/${viewing.path}`}
              focusToken={opens}
              onClose={closeFile}
            />
          </Suspense>
        )}
      </Stack>
    </section>
  );
}

/** A file's name: a button that opens it, or plain text for a credential, which never opens. */
function FileName(props: Readonly<{ entry: FileEntry; onOpen(from: HTMLElement): void }>) {
  const name = (
    <span data-name="" className="break-all font-mono text-xs">
      {props.entry.name}
    </span>
  );
  if (props.entry.secret) return <span className="static-name">{name}</span>;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      {...NAME_BUTTON}
      onClick={(event) => props.onOpen(event.currentTarget)}
    >
      {name}
    </Button>
  );
}
