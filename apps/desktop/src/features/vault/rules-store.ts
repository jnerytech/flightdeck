import type {
  ApprovalProof,
  CommandPayload,
  CommandResults,
  RuleIssue,
  VaultVerdict,
} from "@flightdeck/protocol";
import { canonicalJson, inSequence, ruleLoosens } from "@flightdeck/protocol";
import {
  type Client,
  effectiveRules,
  isGeneratedRule,
  SCOPE_RULE_PREFIX,
  scopingClient,
  stripGenerated,
} from "@/features/clients/index.ts";
import type { T } from "../../i18n/index.ts";
import type { SecretMeta } from "./vault.ts";
import type { VaultRules } from "./vault-rules.ts";

/** How long the app waits for changes to settle before it sends scoped rules again. */
const VAULT_SCOPE_DELAY_MS = 300;

/** A host as the rules need it: which one it is, its name for a notice, and whether it is connected. */
export interface RulesHost {
  id: string;
  name: string;
  status: string;
}

/** A host's refusal of a command, kept apart from the error banner: the caller decides what to show. */
export interface RulesRefusal {
  ok: false;
  code: string;
  message: string;
  reason?: string;
  params?: Record<string, string | number>;
  items?: readonly RuleIssue[];
}

/** The signer failed instead of answering. */
type ProofRefused = { kind: "refused"; message: string };

/** The refusal a person's "no" in the device's dialog is: the host would have refused the set for the missing proof. */
const DECLINED: RulesRefusal = {
  ok: false,
  code: "approval_proof_required",
  message: "the device's signature was declined",
};

/** What a set of rules says: the secret, its tags and the rules, as the host reads and the device signs them. */
type RulesBody = Pick<CommandPayload<"vault.rules.set">, "secretId" | "rules"> & { tags: string[] };

/** The commands about a secret's rules: what the app hands a host, and what it reads back. */
type RulesCommand = "vault.rules.set" | "vault.rules.get";

/** A connection of a host, as far as the rules go: the answer, or a rejection. */
export interface RulesConnection {
  request<C extends RulesCommand>(type: C, payload: CommandPayload<C>): Promise<CommandResults[C]>;
}

/** What the rules read and ask through the app's store. */
export interface VaultRulesCore {
  /** The rules the app keeps for each secret (the daemon only holds a copy). */
  rules: Pick<VaultRules, "get" | "set" | "all">;
  /**
   * The device's proof of a set of rules that loosens (#3754): `none` when the host asks for none (it checks
   * no proof, or no device is enrolled); `declined` when the person said no in the device's own dialog.
   */
  proveRules(
    hostId: string,
    body: RulesBody,
  ): Promise<{ kind: "none" } | { kind: "proof"; proof: ApprovalProof } | { kind: "declined" }>;
  /** The vault's secrets, metadata only. */
  secrets(): SecretMeta[];
  hosts(): RulesHost[];
  clients(): Client[];
  /** The projects of a client, as the keys the rules name. */
  projectKeysOf(clientId: string): string[];
  /** Tells the screens that read the secrets (the clients' check) to read them again. */
  secretsChanged(): void;
  /** Tells the screens which hosts did not take the rules of each secret (#4634), by secret id. */
  refusedChanged(refused: Readonly<Record<string, readonly string[]>>): void;
  /** A command to a host; a refusal comes back as a value instead of the banner. */
  request<C extends RulesCommand>(
    hostId: string,
    type: C,
    payload: CommandPayload<C>,
  ): Promise<{ ok: true; data: CommandResults[C] } | RulesRefusal>;
  /** What the saved rules decide for a use, asked of a host; null when it refuses. */
  preview(
    hostId: string,
    payload: CommandPayload<"vault.rules.preview">,
  ): Promise<VaultVerdict | null>;
  /** A failure for the person to read: the error, and the text to show instead of its message. */
  fail(error: unknown, text?: string): void;
  success(text: string): void;
  t(): T;
}

/**
 * The usage rules of each secret (phase 19; #1596: a slice of the store): kept by the app, checked
 * by the connected hosts, and sent again when a client's scope changes what a secret may do.
 */
export class VaultRulesSlice {
  /** What was last sent of each secret to each host (`hostId/secretId`), as text. */
  private readonly sent = new Map<string, string>();
  /** The hosts that did not take the saved rules of each secret (#4634): what the editor shows as not applied. */
  private readonly refused = new Map<string, Set<string>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The send going on, or the last one: the next look waits for it, so two never overlap. */
  private run: Promise<void> = Promise.resolve();
  /** Sends not finished yet: what they carry is not in `sent` until the host answers. */
  private busy = 0;

  constructor(private readonly core: VaultRulesCore) {}

  /** Phase 19: a secret's usage rules, in order. */
  get(secretId: string): unknown[] {
    return this.core.rules.get(secretId);
  }

  /**
   * Phase 19: replaces a secret's rules. The connected hosts check them (the ceiling) and keep a
   * copy; a refusal comes back with the daemon's reason and nothing is saved.
   */
  async set(secretId: string, rules: unknown[]): Promise<{ ok: true } | RulesRefusal> {
    const secret = this.core.secrets().find((s) => s.id === secretId);
    const accepted: string[] = [];
    let refusal: RulesRefusal | null = null;
    for (const host of this.core.hosts()) {
      if (host.status !== "online" || !secret?.allowedHosts.includes(host.id)) continue;
      const result =
        await /* NOSONAR: stops at the first host that refuses, to put back the ones that accepted */ this.put(
          host.id,
          { secretId, tags: secret.tags, rules: this.effective(secret, rules) },
        );
      if (!result.ok) {
        refusal = result;
        break;
      }
      accepted.push(host.id);
    }
    if (refusal && secret) {
      // The hosts that took the refused set go back to the saved one: none keeps rules the
      // app did not save (they could be looser).
      const saved = this.core.rules.get(secretId);
      await inSequence(accepted, async (hostId) => {
        const back = await this.put(hostId, {
          secretId,
          tags: secret.tags,
          rules: this.effective(secret, saved),
        });
        // Saved rules that allow need the signature again: a "no" or a refusal is said, never a quiet fall back.
        if (!back.ok) {
          const name = this.core.hosts().find((h) => h.id === hostId)?.name ?? hostId;
          this.core.fail(
            new Error(back.code),
            this.core.t()("vaultRulesUi.notPutBack", {
              host: name,
              secret: secret.name,
              message: back.message,
            }),
          );
        }
      });
      return refusal;
    }
    this.core.rules.set(secretId, rules);
    for (const hostId of accepted) {
      this.took(hostId, secretId, JSON.stringify(this.effective(secret as SecretMeta, rules)));
    }
    // The screens that judge the rules (the clients' check) read them again.
    this.core.secretsChanged();
    return { ok: true };
  }

  /** The hosts that did not take the saved rules of a secret, so they are not in force there (#4634). */
  refusedHosts(secretId: string): string[] {
    const allowed = this.core.secrets().find((s) => s.id === secretId)?.allowedHosts ?? [];
    const known = new Set(this.core.hosts().map((h) => h.id));
    return [...(this.refused.get(secretId) ?? [])].filter(
      (hostId) => known.has(hostId) && allowed.includes(hostId),
    );
  }

  /**
   * Sends the saved rules again to the online hosts that did not take them (#4634). The rules that allow carry
   * the device's signature, asked here because the person pressed the button. The first refusal comes back; a
   * host that takes the rules loses its mark either way.
   */
  async resend(secretId: string): Promise<{ ok: true } | RulesRefusal> {
    const secret = this.core.secrets().find((s) => s.id === secretId);
    if (!secret) return { ok: true };
    const rules = this.effective(secret, this.core.rules.get(secretId));
    const hosts = this.core.hosts();
    const marked = this.refusedHosts(secretId);
    const online = marked.filter((id) => hosts.find((h) => h.id === id)?.status === "online");
    let refusal: RulesRefusal | null = null;
    await inSequence(online, async (hostId) => {
      const result = await this.put(hostId, { secretId, tags: secret.tags, rules });
      if (result.ok) this.took(hostId, secretId, JSON.stringify(rules));
      else refusal ??= result;
    });
    // A marked host that is offline is named, not left as a note that stays with no word why.
    const skipped = marked.filter((id) => !online.includes(id));
    const names = skipped.map((id) => hosts.find((h) => h.id === id)?.name ?? id).join(", ");
    if (refusal) return refusal;
    return skipped.length > 0 ? { ok: false, code: "offline", message: names } : { ok: true };
  }

  /** A host took the rules of a secret: what the app last sent it, and no mark of not applied. */
  private took(hostId: string, secretId: string, text: string): void {
    this.sent.set(`${hostId}/${secretId}`, text);
    this.mark(secretId, hostId, false);
  }

  /** Records that a host took the rules of a secret (`false`) or did not (`true`), and tells the screens when it changes. */
  private mark(secretId: string, hostId: string, refused: boolean): void {
    const hosts = this.refused.get(secretId) ?? new Set<string>();
    if (hosts.has(hostId) === refused) return;
    if (refused) hosts.add(hostId);
    else hosts.delete(hostId);
    if (hosts.size > 0) this.refused.set(secretId, hosts);
    else this.refused.delete(secretId);
    this.core.refusedChanged(
      Object.fromEntries([...this.refused].map(([id, set]) => [id, [...set]])),
    );
  }

  /** A secret's rules as a host holds them, without the ones a client generated; null when it does not answer. */
  async readHost(hostId: string, secretId: string): Promise<unknown[] | null> {
    const result = await this.core.request(hostId, "vault.rules.get", { secretId });
    return result.ok ? stripGenerated(result.data.rules) : null;
  }

  /**
   * Phase 19: what the saved rules decide for a use ("what happens if…"), asked of a connected
   * host the secret may go to; null when there is none.
   */
  async preview(
    secretId: string,
    use: Omit<CommandPayload<"vault.rules.preview">, "secretId" | "tags">,
  ): Promise<VaultVerdict | null> {
    const secret = this.core.secrets().find((s) => s.id === secretId);
    const host = this.core
      .hosts()
      .find((h) => h.status === "online" && secret?.allowedHosts.includes(h.id));
    if (!secret || !host) return null;
    return this.core.preview(host.id, { secretId, ...use, tags: secret.tags });
  }

  /** On connect: the host gets the rules of the secrets it may receive, and of no other. */
  onConnect(hostId: string, conn: RulesConnection): void {
    const all = this.core.rules.all();
    for (const secret of this.core.secrets()) {
      const own = all[secret.id];
      if (!own || !secret.allowedHosts.includes(hostId)) continue;
      const rules = this.effective(secret, own);
      // No signature is asked here: nobody pressed Save. A host that wants one for rules that allow refuses, and
      // that is said (#3754); the rules are signed when the person saves them again.
      this.busy++;
      void this.sendScoped(hostId, conn, secret, rules)
        .catch(async (error: unknown) => {
          // A host that holds the very rules refused only the missing signature: nothing is out of force.
          const held = await conn
            .request("vault.rules.get", { secretId: secret.id })
            .then((answer) => canonicalJson(answer.rules))
            .catch(() => null);
          if (held === canonicalJson(rules))
            return this.took(hostId, secret.id, JSON.stringify(rules));
          // What the host answered is what the app records: it does not hold them, and the editor says so.
          this.mark(secret.id, hostId, true);
          this.core.fail(
            error,
            this.core.t()("vaultRulesUi.notResent", {
              host: this.core.hosts().find((h) => h.id === hostId)?.name ?? hostId,
              secret: secret.name,
              message: error instanceof Error ? error.message : String(error),
            }),
          );
        })
        .finally(() => {
          this.busy--;
        });
    }
  }

  /** Looks again, soon, at what scoped secrets are sent: one look for a burst of changes. */
  scopeChanged(): void {
    const scoped = this.core.clients().some((c) => c.defaults.vaultScope);
    // Nothing was sent and none is going: scope off needs nothing. A send still unanswered is
    // not nothing: turning the scope off meanwhile must still send the own rules back.
    if (!scoped && this.sent.size === 0 && this.busy === 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.busy++;
      this.run = this.run
        .then(() => this.pushScopes())
        .finally(() => {
          this.busy--;
        });
    }, VAULT_SCOPE_DELAY_MS);
  }

  /** Stops the look that was waiting to run. */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Sends one host a set of rules. A set that loosens (an allow) carries the device's proof when the host asks
   * for it (#3754); the person's "no" is a refusal, and nothing is sent.
   */
  private async put(
    hostId: string,
    body: RulesBody,
  ): Promise<{ ok: true; data: CommandResults["vault.rules.set"] } | RulesRefusal> {
    if (!body.rules.some(ruleLoosens)) return this.core.request(hostId, "vault.rules.set", body);
    // A device that cannot sign (no key, a failed challenge) is a refusal like a "no": the callers put back the
    // hosts that took the set, and nothing is saved.
    const proved = await this.core.proveRules(hostId, body).catch(
      (error: unknown): ProofRefused => ({
        kind: "refused",
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    if (proved.kind === "refused")
      return { ok: false, code: "approval_proof_required", message: proved.message };
    if (proved.kind === "declined") return DECLINED;
    return this.core.request(
      hostId,
      "vault.rules.set",
      proved.kind === "proof" ? { ...body, proof: proved.proof } : body,
    );
  }

  /** Rules the daemon is sent for a secret: its own, with its client's scope in front (phase 29). */
  private effective(secret: SecretMeta, own: unknown[]): unknown[] {
    return effectiveRules(secret, own, this.core.clients(), (id) => this.core.projectKeysOf(id));
  }

  /**
   * Sends one host the rules of one secret when the scope changed what it holds. Returns the name of
   * the client whose projects changed while it stays scoped (so a widening is said), else null.
   */
  private async pushTo(
    host: RulesHost,
    secret: SecretMeta,
    rules: unknown[],
    text: string,
  ): Promise<string | null> {
    const key = `${host.id}/${secret.id}`;
    const before = this.sent.get(key);
    const scoped = text.includes(SCOPE_RULE_PREFIX);
    // Nothing of this secret was sent by the scope, and none is now: leave it alone.
    if (before === undefined ? !scoped : before === text) return null;
    const result = await this.core.request(host.id, "vault.rules.set", {
      secretId: secret.id,
      tags: secret.tags,
      rules,
    });
    if (!result.ok) {
      // Not held in its client on that host: said, not left to be found out.
      const client = scopingClient(secret, this.core.clients());
      this.core.fail(
        new Error(result.code),
        this.core.t()("clients.scopeRefused", {
          host: host.name,
          name: client?.name ?? "",
          secret: secret.name,
          message: result.message,
        }),
      );
      this.mark(secret.id, host.id, true);
      return null;
    }
    this.took(host.id, secret.id, text);
    if (!scoped || !before?.includes(SCOPE_RULE_PREFIX)) return null;
    const client = this.core.clients().find((c) => text.includes(`${SCOPE_RULE_PREFIX}${c.id}:`));
    return client?.name ?? null;
  }

  /**
   * Sends the hosts what changed in the rules of scoped secrets: a client's projects came or went,
   * or scope was turned on or off (the own rules go back). A change in the projects of a client
   * that stays scoped says so, so a widening is never silent.
   */
  private async pushScopes(): Promise<void> {
    const changed = new Set<string>();
    await inSequence(this.core.secrets(), async (secret) => {
      const own = this.core.rules.get(secret.id);
      const rules = this.effective(secret, own);
      const text = JSON.stringify(rules);
      await inSequence(this.core.hosts(), async (host) => {
        if (host.status !== "online" || !secret.allowedHosts.includes(host.id)) return;
        const widened = await this.pushTo(host, secret, rules, text);
        if (widened) changed.add(widened);
      });
    });
    for (const name of changed) this.core.success(this.core.t()("clients.scopeChanged", { name }));
  }

  /**
   * Sends a secret's rules to a host on connect. For a scoped secret the host is asked first what
   * it holds: this app is the only writer of the generated rules, so a host that holds rules but
   * none of them marked had them replaced by someone else (said, then sent again), and marked
   * ones that differ are the client's projects having changed while the host was away.
   */
  private async sendScoped(
    hostId: string,
    conn: RulesConnection,
    secret: SecretMeta,
    rules: unknown[],
  ): Promise<void> {
    const generated = rules.filter(isGeneratedRule);
    const client = generated.length > 0 ? scopingClient(secret, this.core.clients()) : null;
    if (client) {
      const held = await conn
        .request("vault.rules.get", { secretId: secret.id })
        .then((answer) => answer.rules)
        .catch(() => []);
      const marked = held.filter(isGeneratedRule);
      if (held.length > 0 && marked.length === 0) {
        const host = this.core.hosts().find((h) => h.id === hostId)?.name ?? hostId;
        this.core.fail(
          new Error("scope"),
          this.core.t()("clients.scopeVanished", { name: client.name, secret: secret.name, host }),
        );
      } else if (marked.length > 0 && JSON.stringify(marked) !== JSON.stringify(generated)) {
        this.core.success(this.core.t()("clients.scopeChanged", { name: client.name }));
      }
    }
    await conn.request("vault.rules.set", { secretId: secret.id, tags: secret.tags, rules });
    this.took(hostId, secret.id, JSON.stringify(rules));
  }
}
