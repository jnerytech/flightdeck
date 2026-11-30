import { parsePairingLink, type RootsResult } from "@flightdeck/protocol";
import type { T } from "../../i18n/index.ts";
import { sameEndpoint } from "./domain/host-duplicate.ts";
import { type HostNameError, hostNameError } from "./domain/host-name.ts";
import { pairingErrorText } from "./domain/pairing-text.ts";
import type { HostConfig } from "./hosts.ts";
import { probeHost } from "./probe-host.ts";

/** What the roster reads and does through the app's store. */
export interface RosterCore {
  /** Host tokens, in the OS store only: never in `storage`, a log or an error. */
  secrets: {
    get(id: string): Promise<string | null>;
    set(id: string, value: string): Promise<void>;
    delete(id: string): Promise<void>;
  };
  /** The hosts listed now. */
  hosts(): HostConfig[];
  /** Lists a host, offline until its connection answers. */
  list(config: HostConfig): void;
  /** Keeps the list (ids, names, URLs) in storage. */
  persist(): void;
  /** Opens the connection of a host with its token. */
  connect(config: HostConfig, token: string): void;
  /** Closes the connection of a host. */
  stop(hostId: string): void;
  /** Shows a host as refused: it has no token to connect with, so the row offers Pair again. */
  markUnauthorized(hostId: string): void;
  /** Closes a host's tabs and its connection for good. */
  detach(hostId: string): void;
  /** Forgets everything the app holds about a host once its secret is gone. */
  forget(hostId: string): void;
  /** Changes the name a host shows in the app. */
  setName(hostId: string, name: string): void;
  /** A token typed: the diagnostics hide it from what they show. */
  rememberToken(token: string): void;
  /** Asks the host to allow a folder (`roots.add`); null when it failed (the banner says why). */
  addRoot(hostId: string, folder: string): Promise<RootsResult | null>;
  /** Records the host's allowed folders on its connection and in its view. */
  setAllowedRoots(hostId: string, allowedRoots: string[]): void;
  /** A success toast. */
  success(text: string): void;
  /** An error toast: `text` is what the person reads, never the error's own message. */
  fail(error: unknown, text: string): void;
  t(): T;
}

/** What a host is added with. */
interface NewHost {
  name: string;
  url: string;
  token: string;
}

/** The OS store would not keep a token: nothing was listed or connected yet (#5093). Carries no text of the store's. */
class TokenNotSaved extends Error {
  constructor() {
    super("token not saved");
  }
}

/**
 * Which hosts the app has (#1596: a slice of the store): adding one after testing it, removing it,
 * its name, its allowed folders, a new token or pairing link when it refused the old one, and the
 * reconnect. The token goes from here to the OS store and to the connection, nowhere else.
 */
export class HostRosterSlice {
  constructor(private readonly core: RosterCore) {}

  /** Lists a host, keeps its token and connects. */
  async add(input: NewHost): Promise<string> {
    const config: HostConfig = { id: crypto.randomUUID(), name: input.name, url: input.url };
    // The secret goes first: when the store refuses it, nothing is listed.
    await this.core.secrets.set(config.id, input.token).catch(() => {
      throw new TokenNotSaved();
    });
    this.core.list(config);
    this.core.persist();
    this.core.connect(config, input.token);
    return config.id;
  }

  /** Tests the connection (`hello` + `host.info`) and saves the host only if it answers. */
  async testAndAdd(
    input: NewHost,
  ): Promise<{ ok: true; hostId: string } | { ok: false; error: string }> {
    this.core.rememberToken(input.token);
    const probe = await probeHost(input.url, input.token, this.core.t());
    if (!probe.ok) return probe;
    try {
      return { ok: true, hostId: await this.add(input) };
    } catch (error) {
      // Only the store's refusal is a sentence; a failure after the secret was kept is not "not saved".
      // The sentence names neither the store's own error nor the token (#5093).
      if (!(error instanceof TokenNotSaved)) throw error;
      return { ok: false, error: this.core.t()("hostForm.tokenNotSaved") };
    }
  }

  /**
   * Closes the host, deletes its token, forgets it. A token the store will not delete keeps the host:
   * the person is told and the connection opens again, so the row tells the truth (#4766).
   */
  async remove(hostId: string): Promise<void> {
    this.core.detach(hostId);
    try {
      await this.core.secrets.delete(hostId);
    } catch (error) {
      const host = this.core.hosts().find((h) => h.id === hostId);
      this.core.fail(error, this.core.t()("hostPage.removeFailed", { host: host?.name ?? hostId }));
      // The store that refused the delete may refuse the read too: the person was told, the row stays.
      await this.open(hostId);
      return;
    }
    this.core.forget(hostId);
    this.core.persist();
  }

  /** Saves the app-side display name (trimmed); the error says why a name is refused. */
  rename(hostId: string, name: string): HostNameError | null {
    const error = hostNameError(name, this.core.hosts(), hostId);
    if (error) return error;
    this.core.setName(hostId, name.trim());
    this.core.persist();
    return null;
  }

  /** A new token or pairing link for a host that refused the old one; the error text, or null. */
  async pairAgain(hostId: string, input: string): Promise<string | null> {
    const host = this.core.hosts().find((h) => h.id === hostId);
    if (!host) return this.core.t()("hostOffline.pairGone");
    const text = input.trim();
    let token = text;
    if (text.toLowerCase().startsWith("flightdeck://")) {
      const parsed = parsePairingLink(text);
      if (!parsed.ok) return pairingErrorText(this.core.t(), parsed.error);
      // Another host's link is no answer for this one: its token would be sent to an address it was not made for.
      if (!sameEndpoint(parsed.value.url, host.url))
        return pairingErrorText(this.core.t(), "elsewhere");
      token = parsed.value.token;
    }
    if (!token) return this.core.t()("hostForm.pairToken");
    const probe = await probeHost(host.url, token, this.core.t());
    if (!probe.ok) return probe.error;
    // The host may have been removed while it was tested: keep no secret for it.
    if (!this.core.hosts().some((h) => h.id === hostId)) {
      return this.core.t()("hostOffline.pairGone");
    }
    // A store that refuses the token keeps the old one: say so in a sentence, never with the store's own error.
    const saved = await this.core.secrets.set(hostId, token).then(
      () => true,
      () => false,
    );
    if (!saved) return this.core.t()("hostOffline.pairNotSaved");
    await this.reconnect(hostId);
    return null;
  }

  /** Adds a folder to a host's allowed folders; `retry` runs once the host has accepted it. */
  async allowRoot(hostId: string, folder: string, retry?: () => void): Promise<boolean> {
    const result = await this.core.addRoot(hostId, folder);
    if (!result) return false;
    this.core.setAllowedRoots(hostId, result.allowedRoots);
    const host = this.core.hosts().find((h) => h.id === hostId)?.name ?? hostId;
    this.core.success(this.core.t()("toast.rootAdded", { folder, host }));
    retry?.();
    return true;
  }

  /**
   * Drops the connection and opens a new one right away. A host with no stored token, or a store
   * that will not give it up, cannot connect: the row shows as refused, which offers Pair again, and
   * the person is told why (#5002). The text names the host, never the token or the store's error.
   */
  async reconnect(hostId: string): Promise<void> {
    const outcome = await this.open(hostId);
    const host = this.core.hosts().find((h) => h.id === hostId);
    // A removal raced the press: nothing is left to refuse or to tell.
    if (outcome === "opened" || !host) return;
    this.core.markUnauthorized(hostId);
    this.core.fail(
      outcome === "unreadable" ? new Error("token read refused") : new Error("no stored token"),
      this.core.t()(
        outcome === "unreadable" ? "hostPage.reconnectUnreadable" : "hostPage.reconnectNoToken",
        { host: host.name },
      ),
    );
  }

  /** Closes the connection and opens it again with the stored token; what it could do, never throws. */
  private async open(hostId: string): Promise<"opened" | "no-token" | "unreadable"> {
    const host = this.core.hosts().find((h) => h.id === hostId);
    let token: string | null;
    try {
      token = await this.core.secrets.get(hostId);
    } catch {
      this.core.stop(hostId);
      return "unreadable";
    }
    this.core.stop(hostId);
    if (!host || !token) return "no-token";
    this.core.connect(host, token);
    return "opened";
  }
}
