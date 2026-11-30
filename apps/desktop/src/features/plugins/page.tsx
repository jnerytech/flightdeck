import type { InstalledPlugin, PluginChange, PluginList } from "@flightdeck/protocol";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/i18n/context";
import { refusalText } from "@/i18n/errors.ts";
import { useStoreSlice } from "@/lib/use-store";
import { AppDialogContent, ConfirmDialog, InlineNotice } from "@/shared/feedback/index.ts";
import { focusLost, useRetryFocus } from "@/shared/hooks/index.ts";
import {
  EmptyState,
  ErrorState,
  Field,
  Form,
  Inline,
  LoadingState,
  Page,
  Panel,
  Stack,
} from "@/shared/layout/index.ts";
import type { AppStore } from "../../lib/app-store.ts";
import { hasFeature } from "../../lib/version.ts";
import { FolderPicker } from "../hosts/ui.ts";
import { InstallDialog, type InstallSource } from "./install-dialog.tsx";
import { InventoryView } from "./inventory-view.tsx";
import { isScope, scopeHint, scopeName } from "./scope.ts";
import { UpdateDialog } from "./update-dialog.tsx";

const PLUGINSPAGE_KEYS = ["hosts"] as const;

/** A button that waits for the change in flight: off, yet still focusable, so the keyboard keeps its place. */
const OFF_WHILE_CHANGING = "aria-disabled:pointer-events-none aria-disabled:opacity-50";

type Asking =
  | { kind: "remove"; plugin: InstalledPlugin }
  | { kind: "add" }
  | { kind: "drop"; name: string };

/** What the confirmation says for removing a plugin, adding a source or dropping a marketplace. */
function askingWords(asking: Asking, source: string, t: ReturnType<typeof useT>) {
  if (asking.kind === "remove") {
    return {
      message: t("pluginsUi.removeMessage", { name: asking.plugin.name }),
      confirm: t("pluginsUi.removeConfirm"),
    };
  }
  if (asking.kind === "add") {
    return { message: t("pluginsUi.addMessage", { source }), confirm: t("pluginsUi.addConfirm") };
  }
  return {
    message: t("pluginsUi.dropMessage", { name: asking.name }),
    confirm: t("pluginsUi.dropConfirm"),
  };
}

/**
 * Phase 26: the Claude Code plugins of the first online host that keeps them. A plugin runs code
 * on the machine, so each one shows what it installs, and the hooks that can decide for the user
 * carry a mark.
 */
/** The scope of an installed plugin: its name in the app's language, and what it means. */
function ScopeBadge({ scope }: Readonly<{ scope: string }>) {
  const t = useT();
  const hint = scopeHint(t, scope);
  return (
    <Badge variant="outline" title={hint}>
      {scopeName(t, scope)}
      {hint && <span className="sr-only">: {hint}</span>}
    </Badge>
  );
}

/** The id of the line that says why an installed plugin's Update is off. */
const pinnedWhy = (plugin: InstalledPlugin) =>
  `plugin-pinned-${plugin.id}-${plugin.scope}`.replace(/\s/g, "_");

export const PluginsPage = memo(function PluginsPage(props: { store: AppStore }) {
  const t = useT();
  const { store } = props;
  const state = useStoreSlice(store, PLUGINSPAGE_KEYS);
  const host = state.hosts.find(
    (h) => h.status === "online" && hasFeature(h.hostInfo?.features, "plugins", false),
  );
  const hostId = host?.id;
  const [list, setList] = useState<PluginList | null>(null);
  const [failed, setFailed] = useState(false);
  const retryFocus = useRetryFocus();
  const [looking, setLooking] = useState<InstalledPlugin | null>(null);
  const [installing, setInstalling] = useState<InstallSource | null>(null);
  const [folder, setFolder] = useState("");
  const [browsing, setBrowsing] = useState(false);
  /** The host answers `fs.dirs`: an older daemon does not, and there the folder is only typed. */
  const canBrowse = hasFeature(host?.hostInfo?.features, "fs.dirs", false);
  const [updating, setUpdating] = useState<InstalledPlugin | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [source, setSource] = useState("");
  /**
   * Why the host refused the last remove, marketplace change or pin: shown until the next one (#4490). The
   * CLI's changes answer `ok`, `failed` or, when the marketplace declares a command the page cannot accept,
   * `needs-command-confirmation`; the last two show the CLI's message. A refused pin is the host's own refusal.
   */
  const [refusal, setRefusal] = useState<string | null>(null);
  /** A change is running on the host: its buttons wait, so a second click cannot run it twice. */
  const [changing, setChanging] = useState(false);
  /** Runs a change unless one is running: a button that is off still takes a click or Enter. */
  const whileChanging = async (run: () => Promise<void>) => {
    if (changing) return;
    setChanging(true);
    try {
      await run();
    } finally {
      setChanging(false);
    }
  };

  /** Asks to confirm a change, unless one is running. */
  const ask = (next: Asking) => {
    if (!changing) setAsking(next);
  };

  /** A change the CLI answered: its success text, or its reason when it refused; then the lists again. */
  const done = async (message: string, change: PluginChange | null | undefined) => {
    const went = change?.outcome === "ok";
    if (went) store.success(message);
    setRefusal(change && !went && change.message !== "" ? change.message : null);
    await reload();
  };
  const pin = async (plugin: InstalledPlugin) => {
    if (!hostId) return;
    await whileChanging(async () => {
      // The page says a refusal itself, with the host's reason: a toast's retry would drop it.
      const result = await store.hostRequest(hostId, "plugins.pin", {
        plugin: plugin.id,
        pinned: !plugin.pinned,
      });
      setRefusal(result.ok ? null : refusalText(result.code, result.message, t, result));
      await reload();
    });
  };
  const removePlugin = async (id: string, plugin: InstalledPlugin) => {
    const scope = isScope(plugin.scope) ? plugin.scope : undefined;
    const result = await store.hostCommand(id, "plugins.uninstall", {
      plugin: plugin.id,
      ...(scope ? { scope } : {}),
      confirm: true,
    });
    await done(t("pluginsUi.removed"), result);
  };
  /** An add went through: its Add button is off now (the field is empty), so the focus goes to the field (#4862). */
  const addedSource = useRef(false);
  const addMarketplace = async (id: string) => {
    // With a device enrolled the add is signed in the system's dialog; a no, or a source that dialog cannot
    // show, sends nothing and keeps what was typed (#3516).
    let made: Awaited<ReturnType<typeof store.approval.marketplaceAddPayload>>;
    try {
      made = await store.approval.marketplaceAddPayload(id, { source: source.trim() });
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      // The forms hint belongs to the signer's refusal of the source, not to a failed challenge or an offline host.
      store.reportError(
        why.includes("the dialog can show") ? `${why} ${t("pluginsUi.addSigningHint")}` : why,
      );
      return;
    }
    if (made.kind === "declined") return;
    const result = await store.hostCommand(id, "plugins.marketplaceAdd", made.payload);
    // The typed source goes only when the add did: a refused one stays to be corrected.
    if (result?.outcome === "ok") {
      setSource("");
      addedSource.current = true;
    }
    await done(t("pluginsUi.marketplaceAdded"), result);
  };
  const removeMarketplace = async (id: string, name: string) => {
    const result = await store.hostCommand(id, "plugins.marketplaceRemove", {
      name,
      confirm: true,
    });
    await done(t("pluginsUi.marketplaceRemoved"), result);
  };
  /**
   * Where a confirmed removal stood in its list. Once the lists are drawn again, a removal that took its row
   * (and the Remove button that had the focus with it) sends the focus to the Remove of the row now at that
   * place, or to the field above the list when it is empty; a refusal left the button, so nothing moves, and
   * neither does focus a person put elsewhere meanwhile (#4844).
   */
  const removedAt = useRef<number | null>(null);
  useEffect(() => {
    if (changing) return;
    const added = addedSource.current;
    const at = removedAt.current;
    addedSource.current = false;
    removedAt.current = null;
    if (!added && at === null) return;
    // The focus is on the page's body, or on the Add button the cleared field has just turned off.
    const on = document.activeElement;
    if (!focusLost() && !(added && on instanceof HTMLButtonElement && on.disabled)) return;
    const holder = retryFocus.holder.current;
    const field = holder?.querySelector("[data-list-field]");
    const rows = holder?.querySelectorAll<HTMLElement>("[data-remove]") ?? [];
    const next = added ? field : (rows[Math.min(at ?? 0, rows.length - 1)] ?? field);
    if (next instanceof HTMLElement) next.focus();
  }, [changing, retryFocus.holder]);
  /**
   * Where an installed plugin stood in the Available list. That list is read again once the install dialog is
   * gone, and the plugin leaves it with the Install button that had the focus: once that read is drawn, the
   * focus goes to the Install of the row now at that place, or to the tab when the list is empty. Focus the
   * person put elsewhere meanwhile stays. The place is set by the read that follows its own install, so a
   * failed or overlapping read never carries it to another list (#5423).
   */
  const [installedAt, setInstalledAt] = useState<number | null>(null);
  useEffect(() => {
    if (installedAt === null) return;
    setInstalledAt(null);
    if (!focusLost()) return;
    const holder = retryFocus.holder.current;
    const rows = holder?.querySelectorAll<HTMLElement>("[data-install]") ?? [];
    const next =
      rows[Math.min(installedAt, rows.length - 1)] ?? holder?.querySelector("[data-available-tab]");
    if (next instanceof HTMLElement) next.focus();
  }, [installedAt, retryFocus.holder]);
  const confirmed = async () => {
    const asked = asking;
    setAsking(null);
    if (!asked || !hostId) return;
    await whileChanging(async () => {
      if (asked.kind === "remove") {
        removedAt.current = Math.max(
          0,
          list?.installed.findIndex(
            (p) => p.id === asked.plugin.id && p.scope === asked.plugin.scope,
          ) ?? 0,
        );
        await removePlugin(hostId, asked.plugin);
      } else if (asked.kind === "add") await addMarketplace(hostId);
      else {
        removedAt.current = Math.max(
          0,
          list?.marketplaces.findIndex((m) => m.name === asked.name) ?? 0,
        );
        await removeMarketplace(hostId, asked.name);
      }
    });
  };
  const refreshMarketplace = async (name: string) => {
    if (!hostId) return;
    await whileChanging(async () => {
      const result = await store.hostCommand(hostId, "plugins.marketplaceUpdate", { name });
      await done(t("pluginsUi.marketplaceUpdated"), result);
    });
  };

  // The page has its own error and Try again (the toast's retry would drop the answer), so the
  // toast offers none. A refusal is not an empty host: what is on screen stays.
  const reload = useCallback(async () => {
    if (!hostId) return;
    const result = await store.hostCommand(hostId, "plugins.list", {}, { retry: false });
    if (result) setList(result);
    setFailed(!result);
  }, [store, hostId]);

  useEffect(() => {
    // Another host (or the same one coming back) starts from nothing: never its predecessor's list or error.
    setList(null);
    setFailed(false);
    setRefusal(null);
    setAsking(null);
    void reload();
  }, [reload]);

  const loadError = () => (
    <ErrorState
      message={t("pluginsUi.loadFailed")}
      retryLabel={t("pluginsUi.retry")}
      onRetry={() => void retryFocus.retry(reload)}
    />
  );

  /** What stands in for the tabs until a list is on screen. */
  const standIn = () => {
    if (!hostId) return <EmptyState title={t("pluginsUi.noHost")} />;
    return failed ? loadError() : <LoadingState label={t("agent.loading")} />;
  };

  return (
    <Page
      title={t("pluginsUi.title")}
      subtitle={host ? t("pluginsUi.subtitle", { host: host.name }) : undefined}
    >
      <div ref={retryFocus.holder} className="contents">
        {failed && list !== null && loadError()}
        {refusal !== null && <InlineNotice tone="error">{refusal}</InlineNotice>}
        {!hostId || list === null ? (
          standIn()
        ) : (
          <Tabs defaultValue="installed">
            <TabsList aria-label={t("pluginsUi.tabs")}>
              <TabsTrigger value="installed">{t("pluginsUi.tabInstalled")}</TabsTrigger>
              <TabsTrigger value="available" data-available-tab>
                {t("pluginsUi.tabAvailable")}
              </TabsTrigger>
              <TabsTrigger value="marketplaces">{t("pluginsUi.tabMarketplaces")}</TabsTrigger>
            </TabsList>
            <TabsContent value="installed">
              <Stack gap={3}>
                <Form
                  variant="inline"
                  onSubmit={() => folder.trim() !== "" && setInstalling({ dir: folder.trim() })}
                >
                  <Field
                    label={t("pluginsUi.folder")}
                    help={canBrowse ? t("pluginsUi.folderHint") : undefined}
                  >
                    {(control) => (
                      <Inline gap={2}>
                        <Input
                          {...control}
                          data-list-field
                          className="flex-1"
                          value={folder}
                          onChange={(e) => setFolder(e.target.value)}
                        />
                        {canBrowse && (
                          <Button type="button" variant="outline" onClick={() => setBrowsing(true)}>
                            {t("folderPicker.browse")}
                          </Button>
                        )}
                        <Button type="submit" variant="outline" disabled={folder.trim() === ""}>
                          {t("pluginsUi.folderPreview")}
                        </Button>
                      </Inline>
                    )}
                  </Field>
                </Form>
                {list.installed.length === 0 && <EmptyState title={t("pluginsUi.noneInstalled")} />}
                <Stack as="ul" gap={2} label={t("pluginsUi.installedList")}>
                  {list.installed.map((plugin) => (
                    <Panel as="li" size="sm" key={`${plugin.id}/${plugin.scope}`}>
                      <Inline gap={2} className="justify-between">
                        <Inline gap={2}>
                          <span data-name className="min-w-0 wrap-anywhere font-medium">
                            {plugin.name}
                          </span>
                          <Badge variant="secondary">{plugin.version}</Badge>
                          <ScopeBadge scope={plugin.scope} />
                          <Badge variant="outline">
                            {plugin.enabled ? t("pluginsUi.enabled") : t("pluginsUi.disabled")}
                          </Badge>
                          {plugin.inventory?.attention && (
                            <Badge variant="destructive">{t("pluginsUi.attention")}</Badge>
                          )}
                          {plugin.pinned && (
                            <Badge variant="outline">
                              {t("pluginsUi.pinned", { version: plugin.pinned.version })}
                            </Badge>
                          )}
                        </Inline>
                        <Inline gap={2}>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-disabled={plugin.pinned ? true : undefined}
                            aria-describedby={plugin.pinned ? pinnedWhy(plugin) : undefined}
                            title={plugin.pinned ? t("pluginsUi.updatePinned") : undefined}
                            className={plugin.pinned ? "aria-disabled:opacity-50" : undefined}
                            aria-label={t("pluginsUi.update", { name: plugin.name })}
                            onClick={() => !plugin.pinned && setUpdating(plugin)}
                          >
                            {t("pluginsUi.updateShort")}
                          </Button>
                          {plugin.pinned && (
                            <span id={pinnedWhy(plugin)} className="sr-only">
                              {t("pluginsUi.updatePinned")}
                            </span>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            aria-disabled={changing || undefined}
                            className={OFF_WHILE_CHANGING}
                            aria-label={
                              plugin.pinned
                                ? t("pluginsUi.unpin", { name: plugin.name })
                                : t("pluginsUi.pin", { name: plugin.name })
                            }
                            onClick={() => void pin(plugin)}
                          >
                            {plugin.pinned ? t("pluginsUi.unpinShort") : t("pluginsUi.pinShort")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-disabled={changing || undefined}
                            className={OFF_WHILE_CHANGING}
                            data-remove
                            aria-label={t("pluginsUi.remove", { name: plugin.name })}
                            onClick={() => ask({ kind: "remove", plugin })}
                          >
                            {t("pluginsUi.removeShort")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={t("pluginsUi.see", { name: plugin.name })}
                            onClick={() => setLooking(plugin)}
                          >
                            {t("pluginsUi.seeShort")}
                          </Button>
                        </Inline>
                      </Inline>
                      {plugin.errors.map((error) => (
                        <p key={error} className="wrap-anywhere text-status-needs-you text-sm">
                          {error}
                        </p>
                      ))}
                    </Panel>
                  ))}
                </Stack>
              </Stack>
            </TabsContent>
            <TabsContent value="available">
              <Stack gap={3}>
                {list.available.length === 0 && <EmptyState title={t("pluginsUi.noneAvailable")} />}
                <Stack as="ul" gap={2} label={t("pluginsUi.availableList")}>
                  {list.available.map((plugin) => (
                    <Panel as="li" size="sm" key={plugin.id}>
                      <Inline gap={2}>
                        <span data-name className="min-w-0 wrap-anywhere font-medium">
                          {plugin.name}
                        </span>
                        {plugin.version && <Badge variant="secondary">{plugin.version}</Badge>}
                        <Badge
                          variant="outline"
                          className="min-w-0 shrink whitespace-normal wrap-anywhere"
                        >
                          {plugin.marketplace}
                        </Badge>
                      </Inline>
                      {plugin.description && (
                        <p className="wrap-anywhere text-muted-foreground text-sm">
                          {plugin.description}
                        </p>
                      )}
                      <Inline>
                        <Button
                          size="sm"
                          variant="outline"
                          data-install
                          aria-label={t("pluginsUi.install", { name: plugin.name })}
                          onClick={() => setInstalling({ plugin: plugin.id })}
                        >
                          {t("pluginsUi.installShort")}
                        </Button>
                      </Inline>
                    </Panel>
                  ))}
                </Stack>
              </Stack>
            </TabsContent>
            <TabsContent value="marketplaces">
              <Stack gap={3}>
                <Form
                  variant="inline"
                  onSubmit={() => source.trim() !== "" && ask({ kind: "add" })}
                >
                  <Field label={t("pluginsUi.source")}>
                    {(control) => (
                      <Inline gap={2}>
                        <Input
                          {...control}
                          data-list-field
                          className="flex-1"
                          value={source}
                          onChange={(e) => setSource(e.target.value)}
                        />
                        <Button
                          type="submit"
                          variant="outline"
                          disabled={source.trim() === ""}
                          aria-disabled={changing || undefined}
                          className={OFF_WHILE_CHANGING}
                        >
                          {t("pluginsUi.addMarketplace")}
                        </Button>
                      </Inline>
                    )}
                  </Field>
                </Form>
                {list.marketplaces.length === 0 && (
                  <EmptyState title={t("pluginsUi.noneMarketplaces")} />
                )}
                <Stack as="ul" gap={2} label={t("pluginsUi.marketplacesList")}>
                  {list.marketplaces.map((market) => (
                    <Panel as="li" size="sm" key={market.name}>
                      <Inline gap={2} className="justify-between">
                        <Inline gap={2}>
                          <span data-name className="min-w-0 wrap-anywhere font-medium">
                            {market.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="min-w-0 shrink whitespace-normal wrap-anywhere"
                          >
                            {market.source}
                          </Badge>
                          {market.origin && (
                            <span className="break-all text-muted-foreground text-sm">
                              {market.origin}
                            </span>
                          )}
                        </Inline>
                        <Inline gap={2}>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-disabled={changing || undefined}
                            className={OFF_WHILE_CHANGING}
                            aria-label={t("pluginsUi.refreshMarketplace", { name: market.name })}
                            onClick={() => void refreshMarketplace(market.name)}
                          >
                            {t("pluginsUi.refreshShort")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-disabled={changing || undefined}
                            className={OFF_WHILE_CHANGING}
                            data-remove
                            aria-label={t("pluginsUi.dropMarketplace", { name: market.name })}
                            onClick={() => ask({ kind: "drop", name: market.name })}
                          >
                            {t("pluginsUi.removeShort")}
                          </Button>
                        </Inline>
                      </Inline>
                    </Panel>
                  ))}
                </Stack>
              </Stack>
            </TabsContent>
          </Tabs>
        )}
      </div>
      {browsing && host && canBrowse && (
        <FolderPicker
          store={store}
          host={host}
          onPick={(path) => {
            setBrowsing(false);
            setFolder(path);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
      {installing && hostId && (
        <InstallDialog
          store={store}
          hostId={hostId}
          source={installing}
          onClose={() => setInstalling(null)}
          onDone={() => {
            const at =
              "plugin" in installing
                ? Math.max(0, list?.available.findIndex((p) => p.id === installing.plugin) ?? 0)
                : null;
            setInstalling(null);
            void reload().then(() => setInstalledAt(at));
          }}
        />
      )}
      {updating && hostId && (
        <UpdateDialog
          store={store}
          hostId={hostId}
          plugin={updating}
          onClose={() => setUpdating(null)}
          onDone={() => {
            setUpdating(null);
            void reload();
          }}
        />
      )}
      {asking && hostId && (
        <ConfirmDialog
          message={askingWords(asking, source, t).message}
          confirmLabel={askingWords(asking, source, t).confirm}
          destructive={asking.kind !== "add"}
          onConfirm={() => void confirmed()}
          onCancel={() => setAsking(null)}
        />
      )}
      {looking && (
        <Dialog open onOpenChange={(open) => !open && setLooking(null)}>
          <AppDialogContent>
            <DialogHeader>
              <DialogTitle>{t("pluginsUi.whatInstalls", { name: looking.name })}</DialogTitle>
              <DialogDescription>{t("pluginsUi.whatInstallsHint")}</DialogDescription>
            </DialogHeader>
            {looking.inventory ? (
              <InventoryView inventory={looking.inventory} />
            ) : (
              <p className="text-sm">{t("pluginsUi.noInventory")}</p>
            )}
          </AppDialogContent>
        </Dialog>
      )}
    </Page>
  );
});
