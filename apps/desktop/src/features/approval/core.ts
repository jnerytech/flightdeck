import type { ApprovalResults, CommandPayload } from "@flightdeck/protocol";
import { refusalText } from "../../i18n/errors.ts";
import type { T } from "../../i18n/index.ts";
import type { AppKernel, HostResult } from "../../lib/kernel.ts";
import type { Platform } from "../../platform/types.ts";

/** What the approval devices read and ask through the app's store. */
export interface ApprovalCore {
  /** The device's key store; none outside the desktop shell. */
  keys(): Platform["approvalKeys"];
  /** What the host announced at connect. */
  host(
    hostId: string,
  ): { features?: readonly string[]; daemonId?: string; name?: string } | undefined;
  /** A short notice, already translated: `fail` is the loud one (an alert), `success` a quiet one. */
  success(text: string): void;
  fail(text: string): void;
  request: AppKernel<object>["hostRequest"];
  /** The app's language ("pt-BR" or "en"), for the system's dialog. */
  lang(): string;
  t(): T;
}

type ApprovalCommand =
  | "approval.list"
  | "approval.challenge"
  | "approval.enroll"
  | "approval.revoke";

/** Lowercase hex SHA-256, as the daemon hashes the same text. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The system's dialog said no: the shell rejects with this word. */
export function isDecline(error: unknown): boolean {
  return error === "declined" || (error instanceof Error && error.message === "declined");
}

/** This device's key store; it throws, with the person's text, outside the shell (no key port). */
export function keyStore(core: ApprovalCore): NonNullable<Platform["approvalKeys"]> {
  const keys = core.keys();
  if (!keys) throw new Error(core.t()("approvalDevices.noKeyHere"));
  return keys;
}

/** The host's daemon id, which names its key in the store. */
export function daemonOf(core: ApprovalCore, hostId: string): string {
  const daemonId = core.host(hostId)?.daemonId;
  if (!daemonId) throw new Error(core.t()("approvalDevices.loadFailed"));
  return daemonId;
}

/** One approval command to the host; a refusal becomes an error with the person's text. */
export async function ask<C extends ApprovalCommand>(
  core: ApprovalCore,
  hostId: string,
  type: C,
  payload: CommandPayload<C>,
): Promise<ApprovalResults[C]> {
  const result = await core.request(hostId, type, payload);
  if (result.ok) return result.data as ApprovalResults[C];
  throw new Error(refused(core, result));
}

/** The person's text for a refusal. */
export function refused(
  core: ApprovalCore,
  result: Extract<HostResult<unknown>, { ok: false }>,
): string {
  const why = {
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.params ? { params: result.params } : {}),
  };
  return refusalText(result.code, result.message, core.t(), why);
}
