import {
  type ApprovalProof,
  approvalDigests,
  approvalMessage,
  commandDigest,
  commandMessage,
  FEATURE_APPROVAL_BYPASS,
  FEATURE_APPROVAL_COMMAND,
  FEATURE_APPROVAL_HARNESS,
  FEATURE_APPROVAL_MARKETPLACE,
  FEATURE_APPROVAL_PLUGINS,
  FEATURE_APPROVAL_PROOF,
  FEATURE_APPROVAL_RESUME,
  FEATURE_APPROVAL_ROOTS,
  FEATURE_APPROVAL_SNIPPETS,
  FEATURE_APPROVAL_TRUST,
  FEATURE_APPROVAL_VAULT,
  FEATURE_APPROVAL_VAULT_RULES,
  needsApprovalProof,
  PermissionRespondPayload,
  type PermissionUpdate,
  type ProofCommand,
  type RiskLevel,
  vaultApproveMessage,
} from "@flightdeck/protocol";
import { hasFeature } from "../../lib/version.ts";
import type { Platform } from "../../platform/types.ts";
import { type ApprovalCore, ask, daemonOf, isDecline, refused, sha256Hex } from "./core.ts";
import { ApprovalDevices } from "./devices.ts";
import type {
  BypassBody,
  BypassPayload,
  HarnessBody,
  HarnessPayload,
  MarketplacePayload,
  MergeBody,
  MergePayload,
  PluginBody,
  PluginPayload,
  ResumePayload,
  RootsPayload,
  SnippetTrustPayload,
  TrustPayload,
} from "./payloads.ts";
import { type UncheckedCommand, uncheckedCommandsOf } from "./unchecked.ts";

/** The feature a host announces for each command it guards (#3453). */
const COMMAND_FEATURE: Partial<Record<ProofCommand, string>> = {
  "card.pr.merge": FEATURE_APPROVAL_COMMAND,
  "project.trust.set": FEATURE_APPROVAL_TRUST,
  "host.bypass": FEATURE_APPROVAL_BYPASS,
  "autoapprove.resume": FEATURE_APPROVAL_RESUME,
  "roots.add": FEATURE_APPROVAL_ROOTS,
  "project.harness.apply": FEATURE_APPROVAL_HARNESS,
  "plugins.install": FEATURE_APPROVAL_PLUGINS,
  "plugins.update": FEATURE_APPROVAL_PLUGINS,
  "plugins.marketplaceAdd": FEATURE_APPROVAL_MARKETPLACE,
  "snippets.trust": FEATURE_APPROVAL_SNIPPETS,
  "vault.rules.set": FEATURE_APPROVAL_VAULT_RULES,
};

export type { UncheckedCommand };

/** This device's key for one host, as the proof paths use it. */
interface Signer {
  keys: NonNullable<Platform["approvalKeys"]>;
  daemonId: string;
  local: { keyId: string };
}

/** What the proof path found: nothing to prove, a proof to send, or the person declined the system's dialog. */
export type ProofResult =
  | { kind: "none" }
  | { kind: "proof"; proof: ApprovalProof }
  | { kind: "declined" };

/** The answer a proof covers: what `permission.respond` carries beside the decision. */
export interface ProofAnswer {
  requestId: string;
  decision: "allow" | "deny";
  updatedPermissions?: PermissionUpdate[];
  updatedInput?: Record<string, unknown>;
  message?: string;
}

/**
 * The proofs the devices that approve for the person sign (#3439): for a high-risk allow, a vault grant
 * and each command that moves code or trust. The devices themselves are `devices`. The key never leaves
 * the shell: it signs after a system dialog the person answers.
 */
export class ApprovalSlice {
  readonly devices: ApprovalDevices;

  constructor(private readonly core: ApprovalCore) {
    this.devices = new ApprovalDevices(core);
  }

  /** The commands the host does not guard with a proof (see `uncheckedCommandsOf`). */
  uncheckedCommands(hostId: string): UncheckedCommand[] {
    return uncheckedCommandsOf(this.core.host(hostId)?.features);
  }

  /** This app can hold a key (it runs in the shell) and the host checks proofs. */
  supported(hostId: string, feature: string = FEATURE_APPROVAL_PROOF): boolean {
    const host = this.core.host(hostId);
    return (
      this.core.keys() !== undefined &&
      !!host?.daemonId &&
      hasFeature(host.features, feature, false)
    );
  }

  /**
   * The proof an allow needs, or none when it needs none (a deny, a host that does not check proofs, a
   * host with no key enrolled, a low-risk allow that saves no rule). It throws, with the person's text,
   * when a proof is needed and cannot be made.
   */
  async prove(
    hostId: string,
    answer: ProofAnswer,
    risk: RiskLevel | undefined,
  ): Promise<ProofResult> {
    // A risk the app could not read is treated as high: on a protected host that asks for the proof.
    if (
      answer.decision !== "allow" ||
      !needsApprovalProof(risk ?? "high", answer.updatedPermissions)
    ) {
      return { kind: "none" };
    }
    const signer = await this.signer(hostId, FEATURE_APPROVAL_PROOF);
    if (!signer) return { kind: "none" };
    const challenge = await ask(this.core, hostId, "approval.challenge", {
      purpose: "approve",
      requestId: answer.requestId,
    });
    // What the host hashes is the parsed payload, so the device hashes the parsed one too.
    const parsed = PermissionRespondPayload.parse(answer);
    const digests = approvalDigests(parsed);
    const message = approvalMessage({
      keyId: signer.local.keyId,
      daemonId: challenge.daemonId,
      requestId: answer.requestId,
      nonce: challenge.nonce,
      permissionsHash: await sha256Hex(digests.permissions),
      inputHash: await sha256Hex(digests.input),
      messageHash: await sha256Hex(digests.message),
    });
    return await this.signed(signer, challenge.nonce, message);
  }

  /**
   * The proof of a prod or high-risk secret use (#3452): the device's signature over this request and
   * the scope approved. The same results as `prove`; none when the host takes the hold instead.
   */
  async proveVault(
    hostId: string,
    requestId: string,
    scope: "once" | "session",
  ): Promise<ProofResult> {
    const signer = await this.signer(hostId, FEATURE_APPROVAL_VAULT);
    if (!signer) return { kind: "none" };
    const challenge = await ask(this.core, hostId, "approval.challenge", {
      purpose: "approve",
      requestId,
    });
    const message = vaultApproveMessage({
      keyId: signer.local.keyId,
      daemonId: challenge.daemonId,
      requestId,
      nonce: challenge.nonce,
      scope,
    });
    return await this.signed(signer, challenge.nonce, message);
  }

  /**
   * The proof of a command that moves code or trust (#3453): the device's signature over the command and a
   * hash of the payload it sends. The shell gets that payload too, to say in its dialog what the command
   * does; it signs only when the payload is the one the hash is of. The same results as `prove`.
   */
  async proveCommand(
    hostId: string,
    command: ProofCommand,
    payload: Record<string, unknown>,
  ): Promise<ProofResult> {
    // A command no host guards yet (it has no feature) is never proved.
    const feature = COMMAND_FEATURE[command];
    const signer = feature === undefined ? null : await this.signer(hostId, feature);
    if (!signer) return { kind: "none" };
    const challenge = await ask(this.core, hostId, "approval.challenge", {
      purpose: "command",
      command,
    });
    const digest = commandDigest(payload);
    const message = commandMessage({
      keyId: signer.local.keyId,
      daemonId: challenge.daemonId,
      command,
      nonce: challenge.nonce,
      payloadHash: await sha256Hex(digest),
    });
    return await this.signed(signer, challenge.nonce, message, digest);
  }

  /**
   * The payload of `card.pr.merge` for a host that binds a merge (#3453): the pull request and head commit
   * read now, and the device's proof over them when a device is enrolled. A host from before the feature
   * gets the plain payload. `declined`: the person said no in the system's dialog.
   */
  async mergePayload(
    hostId: string,
    cardId: string,
    method: "merge" | "squash",
  ): Promise<MergePayload> {
    const plain: MergeBody = { cardId, method, confirm: true };
    if (!this.supported(hostId, FEATURE_APPROVAL_COMMAND))
      return { kind: "payload", payload: plain };
    const result = await this.core.request(hostId, "card.pr.head", { cardId });
    if (!result.ok) throw new Error(refused(this.core, result));
    const bound: MergeBody = { ...plain, ...result.data };
    const proof = await this.proveCommand(hostId, "card.pr.merge", { ...bound });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...bound, proof: proof.proof } : bound,
    };
  }

  /**
   * The payload that turns bypass on (#3507), with the device's proof over it when the host checks it and has
   * a device enrolled; a host from before the feature gets the plain payload. Turning it off is open and has
   * no payload here. `declined`: the person said no in the system's dialog.
   */
  async bypassPayload(hostId: string): Promise<BypassPayload> {
    const plain: BypassBody = { allow: true, confirm: true };
    const proof = await this.proveCommand(hostId, "host.bypass", { ...plain });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /**
   * The payload that adds the allowed folder `path` (#3507), with the device's proof over it when the host
   * checks it and has a device enrolled; a host from before the feature gets the plain payload. The host
   * stores the folder `path` resolves to and refuses a proof for another one, so `path` is the folder to show.
   * `declined`: the person said no in the system's dialog.
   */
  async rootsPayload(hostId: string, path: string): Promise<RootsPayload> {
    const plain = { path, confirm: true } as const;
    const proof = await this.proveCommand(hostId, "roots.add", { ...plain });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /**
   * The payload that writes a project's Claude Code setup (#3507), with the device's proof over the whole
   * request when the host checks it and has a device enrolled; a host from before the feature gets the plain
   * payload. `declined`: the person said no in the system's dialog.
   */
  async harnessPayload(hostId: string, body: HarnessBody): Promise<HarnessPayload> {
    const proof = await this.proveCommand(hostId, "project.harness.apply", { ...body });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...body, proof: proof.proof } : body,
    };
  }

  /**
   * The payload of `plugins.install` (#3516), with the device's proof over the whole request when the host
   * checks it and has a device enrolled; a host from before the feature gets the plain payload. The host
   * installs the folder `dir` resolves to and refuses a proof for another one. A re-send that carries
   * `acceptCommand` is a request of its own, so it is signed again. `declined`: the person said no.
   */
  async pluginInstallPayload(hostId: string, body: PluginBody): Promise<PluginPayload> {
    return await this.pluginPayload(hostId, "plugins.install", body);
  }

  /**
   * The payload of `plugins.marketplaceAdd` (#3516), with the device's proof over the whole request when the host
   * checks it and has a device enrolled; a host from before the feature gets the plain payload. The signer shows
   * the source and refuses one it cannot show whole, so that refusal reaches the caller as an error.
   * `declined`: the person said no in the system's dialog.
   */
  async marketplaceAddPayload(
    hostId: string,
    body: { source: string; scope?: "user" | "project" | "local" },
  ): Promise<MarketplacePayload> {
    const plain = { ...body, confirm: true } as const;
    const proof = await this.proveCommand(hostId, "plugins.marketplaceAdd", { ...plain });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /**
   * The payload of `snippets.trust` (#3647), with the device's proof over the folder and the file's hash when the
   * host checks it and has a device enrolled; a host from before the feature gets the plain payload.
   * `declined`: the person said no in the system's dialog.
   */
  async snippetTrustPayload(
    hostId: string,
    projectPath: string,
    hash: string,
  ): Promise<SnippetTrustPayload> {
    const plain = { projectPath, hash };
    const proof = await this.proveCommand(hostId, "snippets.trust", { ...plain });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /** The payload of `plugins.update` (#3516), as `pluginInstallPayload`. */
  async pluginUpdatePayload(
    hostId: string,
    body: PluginBody & { plugin: string },
  ): Promise<PluginPayload<PluginBody & { plugin: string }>> {
    return await this.pluginPayload(hostId, "plugins.update", body);
  }

  private async pluginPayload<B extends PluginBody>(
    hostId: string,
    command: "plugins.install" | "plugins.update",
    body: B,
  ): Promise<PluginPayload<B>> {
    const proof = await this.proveCommand(hostId, command, { ...(body as PluginBody) });
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...body, proof: proof.proof } : body,
    };
  }

  /**
   * The payload that trusts `path`, signed by the device when the host checks it and a device is enrolled
   * (#3453). `path` is the folder the host reports for the project, which is the folder it will trust.
   * `declined`: the person said no in the system's dialog.
   */
  async trustPayload(hostId: string, path: string): Promise<TrustPayload> {
    const plain = { path, trusted: true };
    const proof = await this.proveCommand(hostId, "project.trust.set", plain);
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /**
   * The payload that resumes the automatic approver of a session, signed by the device when the host checks
   * it and a device is enrolled (#3453). `declined`: the person said no in the system's dialog.
   */
  async resumePayload(hostId: string, sessionKey: string): Promise<ResumePayload> {
    const plain = { sessionKey, confirm: true };
    const proof = await this.proveCommand(hostId, "autoapprove.resume", plain);
    if (proof.kind === "declined") return proof;
    return {
      kind: "payload",
      payload: proof.kind === "proof" ? { ...plain, proof: proof.proof } : plain,
    };
  }

  /**
   * This device's key for a host that checks proofs for `feature` and has a device enrolled, or null
   * when nothing needs proving (no key port, a host that does not check, protection off). It throws,
   * with the person's text, when the host asks for a proof this device has no key for.
   */
  private async signer(hostId: string, feature: string): Promise<Signer | null> {
    const keys = this.core.keys();
    if (!keys || !this.supported(hostId, feature)) return null;
    const list = await ask(this.core, hostId, "approval.list", {});
    if (list.protectionOff) return null;
    const daemonId = daemonOf(this.core, hostId);
    const local = await keys.get(daemonId);
    if (!local || !list.keys.some((key) => key.keyId === local.keyId)) {
      throw new Error(this.core.t()("approvalDevices.noKeyHere"));
    }
    return { keys, daemonId, local };
  }

  /** The device signs `message` in its own dialog; a no from the person is `declined`, not an error. */
  private async signed(
    signer: Signer,
    nonce: string,
    message: string,
    payload?: string,
  ): Promise<ProofResult> {
    try {
      const signature = await signer.keys.sign(signer.daemonId, message, this.core.lang(), payload);
      return { kind: "proof", proof: { keyId: signer.local.keyId, nonce, signature } };
    } catch (error) {
      if (isDecline(error)) return { kind: "declined" };
      throw error;
    }
  }
}
