import type { ApprovalProof, RiskLevel } from "@flightdeck/protocol";
import type { ProofAnswer, ProofResult } from "@/features/approval/index.ts";
import { RequestError } from "@/features/hosts/index.ts";
import { parseRequestLink } from "@/features/inbox/index.ts";
import { codeLine } from "../../i18n/errors.ts";
import type { T } from "../../i18n/index.ts";
import { endMeasure, startMeasure } from "../../lib/measures.ts";
import type { TrayAction } from "../../platform/types.ts";
import type { Answer, PendingItem } from "../needs-you/index.ts";
import type { SessionState } from "../sessions/index.ts";

/** The `permission.respond` request of an answer: only what the person gave goes in, and `held` rides on an allow only. */
function permissionResponse(requestId: string, decision: "allow" | "deny", answer: Answer) {
  const { updatedPermissions, message, updatedInput, held } = answer;
  return {
    requestId,
    decision,
    ...(updatedPermissions ? { updatedPermissions } : {}),
    ...(message ? { message } : {}),
    ...(updatedInput ? { updatedInput } : {}),
    ...(decision === "allow" && held ? { held: true } : {}),
  };
}

/** What an answer came to: done, or not, with the reason the send gave. */
type AnswerResult = { ok: true } | { ok: false; reason: string };

type PermissionResponse = ReturnType<typeof permissionResponse> & { proof?: ApprovalProof };

/** What the proof step came to: the answer to send, the person's decline (silent), or a failure. */
type Signed =
  | { kind: "send"; response: PermissionResponse }
  | { kind: "declined" }
  | { kind: "failed"; reason: string };

/** What answering a request reads and asks through the app's store. */
export interface PermissionsCore {
  /** The requests waiting for an answer, worded in the current language. */
  needsYou(): PendingItem[];
  sessions(): Record<string, SessionState>;
  /** The host of the session open in the window, if any. */
  selectedHostId(): string | undefined;
  /** A request of the vault is answered in its own queue: true when it was one. The only approval given here is once, from the app. */
  settleVault(requestId: string, answer: { scope: "once"; via: "app" } | null): boolean;
  /** Sends the answer on a host's connection; nothing when the host is not connected. */
  sendOn(hostId: string, response: PermissionResponse): Promise<unknown> | undefined;
  /** Sends the answer on the open session's host; a refusal goes to the banner. */
  sendSelected(response: PermissionResponse): Promise<void>;
  fail(error: unknown, text?: string): void;
  t(): T;
  /** Brings the app's window up. */
  showWindow(): void;
  /** Answers a request as the tray's menu does. */
  act(action: TrayAction): void;
  /**
   * The proof of this device an allow needs (#3439); none for a host that checks none. A throw reaches
   * the banner. Absent where no device key is kept.
   */
  prove?(hostId: string, answer: ProofAnswer, risk: RiskLevel | undefined): Promise<ProofResult>;
}

/**
 * Answering a permission request (#245, #1596: a slice of the store): from the "needs you" queue
 * on whichever host it lives, or from the open session. An allow of a high-risk request that was
 * not held is refused here, below every screen.
 */
export class PermissionsSlice {
  private readonly openListeners = new Set<(item: PendingItem) => void>();

  constructor(private readonly core: PermissionsCore) {}

  /** Told when a request is to be opened in the window (a notification, the tray, the palette). */
  onOpen(listener: (item: PendingItem) => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  /** Brings the window up on a request. */
  open(item: PendingItem): void {
    this.core.showWindow();
    for (const listener of this.openListeners) listener(item);
  }

  /**
   * A `flightdeck://request` link (a notification click): brings the window up on the request.
   * False for any other link, which the caller handles (pairing).
   */
  openLink(url: string): boolean {
    const link = parseRequestLink(url);
    if (!link) return false;
    const item = this.core
      .needsYou()
      .find((i) => i.hostId === link.hostId && i.requestId === link.requestId);
    // Already answered: the window still comes up.
    if (item) this.open(item);
    else this.core.showWindow();
    return true;
  }

  /**
   * Approves or denies the oldest waiting request; a high-risk one is opened, as in the tray.
   * `shown` is the `host/request` the command named: when that one has gone in between, the one
   * now oldest is opened to be seen, never answered unseen (#245).
   */
  decideOldest(decision: "approve" | "deny", shown: string): void {
    const item = this.core.needsYou()[0];
    if (!item) return;
    if (`${item.hostId}/${item.requestId}` !== shown) {
      this.open(item);
      return;
    }
    // A gate or a vault request is opened to be seen, never answered blind (issue #187); the
    // palette is not the tray, so a vault grant is never logged as the tray's.
    if (item.gate || item.vault || item.waiting) this.open(item);
    else this.core.act({ key: `${item.hostId}/${item.requestId}`, action: decision });
  }

  /**
   * Answers a request from the "Precisa de você" queue, on whichever host it lives. A failed send is
   * shown as a notice and also returned, so a screen that has its own place for it can say it there.
   */
  async respondTo(
    hostId: string,
    requestId: string,
    decision: "allow" | "deny",
    answer: Answer = {},
  ): Promise<AnswerResult> {
    if (this.unheld(hostId, requestId, decision, answer)) return { ok: true };
    if (decision === "allow") startMeasure("approve");
    // A request of the vault is answered in its own queue; any other goes to the host.
    const vaultAnswer = decision === "allow" ? ({ scope: "once", via: "app" } as const) : null;
    let result: AnswerResult = { ok: true };
    if (!this.core.settleVault(requestId, vaultAnswer)) {
      const signed = await this.signed(hostId, requestId, decision, answer);
      if (signed.kind === "failed") result = { ok: false, reason: signed.reason };
      try {
        if (signed.kind === "send") await this.core.sendOn(hostId, signed.response);
      } catch (error) {
        this.core.fail(error);
        result = { ok: false, reason: this.reasonOf(error) };
      }
    }
    if (decision === "allow") endMeasure("approve");
    return result;
  }

  /** Why an answer was not sent, for the row that asked: a refusal the app has a text for is worded in its language (#4886). */
  private reasonOf(error: unknown): string {
    if (error instanceof RequestError) return codeLine(error.code, error.message, this.core.t());
    return error instanceof Error ? error.message : String(error);
  }

  /** Answers a request of the session open in the window. */
  async respond(requestId: string, decision: "allow" | "deny", answer: Answer = {}): Promise<void> {
    const hostId = this.core.selectedHostId();
    if (hostId && this.unheld(hostId, requestId, decision, answer)) return;
    const signed: Signed = hostId
      ? await this.signed(hostId, requestId, decision, answer)
      : { kind: "send", response: permissionResponse(requestId, decision, answer) };
    if (signed.kind === "send") await this.core.sendSelected(signed.response);
  }

  /**
   * The request of an answer with this device's proof when the host needs one (#3439). Nothing is
   * sent when the person declined the system's dialog (silent), or the proof could not be made: the
   * banner says why, and the reason is returned so a row can say it too (#4201).
   */
  private async signed(
    hostId: string,
    requestId: string,
    decision: "allow" | "deny",
    answer: Answer,
  ): Promise<Signed> {
    const response = permissionResponse(requestId, decision, answer);
    if (decision !== "allow" || !this.core.prove) return { kind: "send", response };
    try {
      const { updatedPermissions, updatedInput, message } = response;
      const outcome = await this.core.prove(
        hostId,
        { requestId, decision, updatedPermissions, updatedInput, message },
        this.riskOf(hostId, requestId),
      );
      if (outcome.kind === "declined") return { kind: "declined" };
      return {
        kind: "send",
        response: outcome.kind === "proof" ? { ...response, proof: outcome.proof } : response,
      };
    } catch (error) {
      this.core.fail(error);
      return { kind: "failed", reason: this.reasonOf(error) };
    }
  }

  /** The daemon's risk of a waiting request: its queue entry, else the session item it is. */
  private riskOf(hostId: string, requestId: string): RiskLevel | undefined {
    const queued = this.core
      .needsYou()
      .find((item) => item.hostId === hostId && item.requestId === requestId);
    if (queued?.risk) return queued.risk;
    for (const [key, session] of Object.entries(this.core.sessions())) {
      if (!key.startsWith(`${hostId}/`)) continue;
      const item = session.items.find((i) => i.kind === "permission" && i.requestId === requestId);
      if (item?.kind === "permission" && item.risk) return item.risk;
    }
    return undefined;
  }

  /**
   * An allow of a high-risk request that was not held is refused here, below every screen, and
   * the person is told why (#245). Deny never needs a hold.
   */
  private unheld(hostId: string, requestId: string, decision: "allow" | "deny", answer: Answer) {
    if (decision !== "allow" || answer.held || this.riskOf(hostId, requestId) !== "high") {
      return false;
    }
    const text = this.core.t()("approval.holdRequired");
    this.core.fail(new Error(text), text);
    return true;
  }
}
