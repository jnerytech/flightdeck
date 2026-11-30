import {
  type ApprovalEnrolled,
  type ApprovalKeyInfo,
  type ApprovalRevoked,
  enrollAddMessage,
  enrollFirstMessage,
  revokeMessage,
} from "@flightdeck/protocol";
import type { T } from "../../i18n/index.ts";
import { decodeAdd, encodeAdd, fingerprintOf, isDeviceName, keyIdOf } from "./add-text.ts";
import { type ApprovalCore, ask, daemonOf, isDecline, keyStore, sha256Hex } from "./core.ts";

/** What a host says about its approval devices, and which key is this device's. */
export interface ApprovalStatus {
  /** No key is enrolled: a high-risk allow needs only the hold. */
  protectionOff: boolean;
  keys: ApprovalKeyInfo[];
  /** This device's key id for this host, when it has made one. */
  thisKeyId: string | null;
}

/** What a new device shows for an enrolled one to add it. */
export interface AddRequest {
  text: string;
  fingerprint: string;
}

/** What an enrolled device read from that text, to show the person before it signs. */
export interface AddOffer {
  name: string;
  publicKey: string;
  fingerprint: string;
  /** The first 8 characters of the host's id, as the system's dialog names it. */
  host: string;
}

/** A change a host announced about its devices that this app did not make (#3477). */
export interface ApprovalHeard {
  kind: "enrolled" | "revoked";
  /** The name the new device gave; set for "enrolled". */
  name?: string;
  /** The key is this device's own. */
  own: boolean;
}

/** A name the host sent, as plain text: control and bidirectional characters out, at most 64 long. */
function deviceName(name: string | undefined): string {
  return (name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 64);
}

/** The one line a change is told in, on the host's page and in a notice. */
export function heardText(t: T, heard: ApprovalHeard, host: string): string {
  if (heard.kind === "enrolled") {
    return t("approvalDevices.heardEnrolled", { name: deviceName(heard.name), host });
  }
  return t(heard.own ? "approvalDevices.heardRevokedOwn" : "approvalDevices.heardRevoked", {
    host,
  });
}

/** How loud a change is told: a device nobody here made, or this device's own key gone, is an alert. */
export function heardTone(heard: ApprovalHeard): "error" | "info" {
  return heard.kind === "enrolled" || heard.own ? "error" : "info";
}

/**
 * The devices that approve for the person (#3439): the key this device holds for a host, and enrolling,
 * adding and revoking from the host's page. The key never leaves the shell: it signs after a system
 * dialog the person answers.
 */
export class ApprovalDevices {
  private readonly listeners = new Map<string, Set<(heard: ApprovalHeard) => void>>();
  /** Keys (as `host/keyId`) this app is revoking right now: the host's announcement of them is its own doing. */
  private readonly revoking = new Set<string>();
  /** The same for a device this app is adding with the person's agreement (#3478). */
  private readonly adding = new Set<string>();

  constructor(private readonly core: ApprovalCore) {}

  /** Calls `listener` with each change a host announces (the host's page shows it); returns the way to stop. */
  subscribe(hostId: string, listener: (heard: ApprovalHeard) => void): () => void {
    const watchers = this.listeners.get(hostId) ?? new Set();
    this.listeners.set(hostId, watchers);
    watchers.add(listener);
    return () => {
      watchers.delete(listener);
      if (watchers.size === 0) this.listeners.delete(hostId);
    };
  }

  /**
   * A host announced a device enrolled or revoked (#3477). This device's own enrollment, a device this
   * app is adding and a revoke this app is making are the person's own doing and stay quiet. The rest goes to the page that
   * watches the host, or, with none open, to a notice: an alert for a device nobody here made or for
   * this device's own key revoked, a quiet one for another device's.
   */
  async onChange(hostId: string, change: ApprovalEnrolled | ApprovalRevoked): Promise<void> {
    // Before the first await: the revoke's answer may follow the announcement closely.
    if (change.type === "approval.revoked" && this.revoking.has(`${hostId}/${change.keyId}`))
      return;
    const added =
      change.type === "approval.enrolled" && this.adding.has(`${hostId}/${change.keyId}`);
    const host = this.core.host(hostId);
    const own = (await this.localKeyId(host?.daemonId)) === change.keyId;
    const heard: ApprovalHeard =
      change.type === "approval.enrolled"
        ? { kind: "enrolled", name: change.name, own: own || added }
        : { kind: "revoked", own };
    // Made here, by this device or by the person's agreement: no news, but a watching page reads the list again.
    if (heard.kind === "enrolled" && heard.own) {
      this.tell(hostId, heard);
      return;
    }
    if (this.tell(hostId, heard)) return;
    const text = heardText(this.core.t(), heard, host?.name ?? hostId);
    if (heard.kind === "revoked" && !heard.own) this.core.success(text);
    else this.core.fail(text);
  }

  /** Gives the change to each page watching the host; false when none is. */
  private tell(hostId: string, heard: ApprovalHeard): boolean {
    const watchers = this.listeners.get(hostId);
    if (!watchers?.size) return false;
    for (const listener of [...watchers]) listener(heard); // NOSONAR: the copy lets a listener unsubscribe as it runs
    return true;
  }

  private async localKeyId(daemonId: string | undefined): Promise<string | null> {
    const keys = this.core.keys();
    if (!keys || !daemonId) return null;
    try {
      return (await keys.get(daemonId))?.keyId ?? null;
    } catch {
      return null;
    }
  }

  async status(hostId: string): Promise<ApprovalStatus> {
    const list = await ask(this.core, hostId, "approval.list", {});
    const local = await keyStore(this.core).get(daemonOf(this.core, hostId));
    return { protectionOff: list.protectionOff, keys: list.keys, thisKeyId: local?.keyId ?? null };
  }

  /**
   * Makes this device's key for the host and enrolls it with the code the host's terminal printed.
   * "declined" is the person saying no to the system's dialog: nothing was sent and the key is dropped.
   */
  async enroll(hostId: string, name: string, code: string): Promise<"done" | "declined"> {
    const keys = keyStore(this.core);
    const daemonId = daemonOf(this.core, hostId);
    const listed = await ask(this.core, hostId, "approval.list", {});
    const existing = await keys.get(daemonId);
    if (existing) {
      if (listed.keys.some((key) => key.keyId === existing.keyId)) {
        throw new Error(this.core.t()("approvalDevices.hasKeyHere"));
      }
      // A key the host does not list is left over (a reset at the host): replace it.
      await keys.delete(daemonId);
    }
    const key = await keys.create(daemonId);
    try {
      const challenge = await ask(this.core, hostId, "approval.challenge", { purpose: "enroll" });
      const message = enrollFirstMessage({
        daemonId: challenge.daemonId,
        nonce: challenge.nonce,
        publicKey: key.publicKey,
        codeHash: await sha256Hex(code),
      });
      const signature = await keys.sign(daemonId, message, this.core.lang());
      await ask(this.core, hostId, "approval.enroll", {
        publicKey: key.publicKey,
        name,
        nonce: challenge.nonce,
        signature,
        code,
      });
      return "done";
    } catch (error) {
      // A decline sent nothing, so the key goes. Any other error can come after the host took the key
      // (a timeout, a dropped socket): dropping the private half then would lock the person out of
      // high-risk approvals, so it stays when the host lists it, or when that cannot be told.
      const declined = isDecline(error);
      if (declined || !(await this.hostTrusts(hostId, key.keyId))) await keys.delete(daemonId);
      if (declined) return "declined";
      throw error;
    }
  }

  /**
   * A new device's side of adding it (#3478): its key for the host, and the text to carry to an enrolled
   * device. A key the host does not list is the one waiting to be added, so it is reused.
   */
  async requestAdd(hostId: string, name: string): Promise<AddRequest> {
    const t = this.core.t();
    if (!isDeviceName(name)) throw new Error(t("approvalDevices.addBadName"));
    const keys = keyStore(this.core);
    const daemonId = daemonOf(this.core, hostId);
    const listed = await ask(this.core, hostId, "approval.list", {});
    const existing = await keys.get(daemonId);
    if (existing && listed.keys.some((key) => key.keyId === existing.keyId)) {
      throw new Error(t("approvalDevices.hasKeyHere"));
    }
    const key = existing ?? (await keys.create(daemonId));
    return {
      text: encodeAdd({ daemonId, publicKey: key.publicKey, name: name.trim() }),
      fingerprint: await fingerprintOf(key.publicKey),
    };
  }

  /** An enrolled device's side: reads the text, checks it is fit for this host, and says what it would add. */
  async readAdd(hostId: string, text: string): Promise<AddOffer> {
    const t = this.core.t();
    const keys = keyStore(this.core);
    const daemonId = daemonOf(this.core, hostId);
    const read = decodeAdd(text);
    if (!read) throw new Error(t("approvalDevices.addBadText"));
    if (read.daemonId !== daemonId) throw new Error(t("approvalDevices.addOtherHost"));
    const listed = await ask(this.core, hostId, "approval.list", {});
    const local = await keys.get(daemonId);
    if (!local || !listed.keys.some((key) => key.keyId === local.keyId)) {
      throw new Error(t("approvalDevices.noKeyHere"));
    }
    if (read.publicKey === local.publicKey) throw new Error(t("approvalDevices.addAlready"));
    const fingerprint = await fingerprintOf(read.publicKey);
    // The list names keys by id, not by public key: the id is what the new key would be listed under.
    const newId = await keyIdOf(read.publicKey);
    if (listed.keys.some((key) => key.keyId === newId))
      throw new Error(t("approvalDevices.addAlready"));
    return { name: read.name, publicKey: read.publicKey, fingerprint, host: daemonId.slice(0, 8) };
  }

  /** Signs the add of what `readAdd` showed, after the system's dialog, and sends it. */
  async confirmAdd(hostId: string, offer: AddOffer): Promise<"done" | "declined"> {
    const keys = keyStore(this.core);
    const daemonId = daemonOf(this.core, hostId);
    const local = await keys.get(daemonId);
    if (!local) throw new Error(this.core.t()("approvalDevices.noKeyHere"));
    const challenge = await ask(this.core, hostId, "approval.challenge", { purpose: "enroll" });
    const message = enrollAddMessage({
      keyId: local.keyId,
      daemonId: challenge.daemonId,
      nonce: challenge.nonce,
      newPublicKey: offer.publicKey,
    });
    let signature: string;
    try {
      signature = await keys.sign(daemonId, message, this.core.lang());
    } catch (error) {
      if (isDecline(error)) return "declined";
      throw error;
    }
    // The host announces the add before it answers: the person just agreed to it, so it is not news.
    const adding = `${hostId}/${await keyIdOf(offer.publicKey)}`;
    this.adding.add(adding);
    try {
      await ask(this.core, hostId, "approval.enroll", {
        publicKey: offer.publicKey,
        name: offer.name,
        nonce: challenge.nonce,
        signature,
        signerKeyId: local.keyId,
      });
    } finally {
      this.adding.delete(adding);
    }
    return "done";
  }

  /** Removes `targetKeyId` from the host, signed by this device's key. "declined": the person said no. */
  async revoke(hostId: string, targetKeyId: string): Promise<"done" | "declined"> {
    const keys = keyStore(this.core);
    const daemonId = daemonOf(this.core, hostId);
    const local = await keys.get(daemonId);
    if (!local) throw new Error(this.core.t()("approvalDevices.noKeyHere"));
    const challenge = await ask(this.core, hostId, "approval.challenge", { purpose: "revoke" });
    const message = revokeMessage({
      keyId: local.keyId,
      daemonId: challenge.daemonId,
      nonce: challenge.nonce,
      targetKeyId,
    });
    let signature: string;
    try {
      signature = await keys.sign(daemonId, message, this.core.lang());
    } catch (error) {
      if (isDecline(error)) return "declined";
      throw error;
    }
    // The host announces the revoke before it answers: it is this app's own, so it is not news.
    const revoke = `${hostId}/${targetKeyId}`;
    this.revoking.add(revoke);
    try {
      await ask(this.core, hostId, "approval.revoke", {
        targetKeyId,
        signerKeyId: local.keyId,
        nonce: challenge.nonce,
        signature,
      });
    } finally {
      this.revoking.delete(revoke);
    }
    return "done";
  }

  /** Forgets this device's key for the host; the host keeps it listed until another device revokes it. */
  async removeLocalKey(hostId: string): Promise<void> {
    await keyStore(this.core).delete(daemonOf(this.core, hostId));
  }

  /** The host lists `keyId`, or its list cannot be read (then the key is kept, never guessed gone). */
  private async hostTrusts(hostId: string, keyId: string): Promise<boolean> {
    try {
      const listed = await ask(this.core, hostId, "approval.list", {});
      return listed.keys.some((key) => key.keyId === keyId);
    } catch {
      return true;
    }
  }
}
