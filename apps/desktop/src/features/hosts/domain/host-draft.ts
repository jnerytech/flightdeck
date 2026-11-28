import type { HostDraft } from "../../../lib/router.ts";

/** The fields filled in by hand, in the order the form shows them. */
export const FIELDS = ["name", "address", "port", "token"] as const;
export type FieldName = (typeof FIELDS)[number];

export const emptyDraft = (): HostDraft => ({ name: "", address: "", port: "7420", token: "" });

/** `ws://<address>:<port>/v1/ws`, with IPv6 addresses in brackets. */
export function draftUrl(draft: HostDraft): string {
  const host = draft.address.includes(":") ? `[${draft.address}]` : draft.address;
  return `ws://${host}:${draft.port}/v1/ws`;
}

/** The address as typed, trimmed, without the brackets an IPv6 address is often written in. */
export function bareAddress(address: string): string {
  return address.trim().replace(/^\[(.*)\]$/, "$1");
}

/**
 * Whether `address` is a host alone: a name or an IP, with no port, scheme, path or space. A typed
 * `100.64.0.1:7420` would be read as an IPv6 literal and make `new WebSocket` throw (#4546).
 */
export function addressIsHost(address: string): boolean {
  const text = bareAddress(address);
  if (/[\s/?#@\\]/.test(text)) return false;
  try {
    new URL(draftUrl({ ...emptyDraft(), address: text }));
    return true;
  } catch {
    return false;
  }
}

/** Fields of a parsed pairing link, ready for the form. */
export function draftFromLink(url: string, name: string, token: string): HostDraft {
  const parsed = new URL(url.replace("ws://", "http://"));
  return { name, address: parsed.hostname.replace(/^\[|\]$/g, ""), port: parsed.port, token };
}
