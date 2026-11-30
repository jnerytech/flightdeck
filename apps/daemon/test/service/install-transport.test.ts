import { afterEach, describe, expect, test } from "bun:test";
import { startServer } from "../../src/server.ts";
import { newManager, workspace } from "../support/helpers.ts";
import { FrameClient } from "../support/history-helpers.ts";

const TOKEN = "service-transport-token-0123456789";
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

/** A server whose peer is `peer` and whose installer only records that it ran. */
async function serve(peer: string) {
  const { root } = workspace();
  const installs: boolean[] = [];
  const server = startServer({
    manager: newManager({ allowedRoots: [root] }).manager,
    hostName: "h",
    bind: "127.0.0.1",
    port: 0,
    token: TOKEN,
    allowedRoots: [root],
    allowedNetworks: ["0.0.0.0/0", "::/0"],
    peerOf: () => peer,
    serviceInstall: async (confirm) => {
      installs.push(confirm);
      return { startsAt: "logon", lingerOff: false, user: "u" };
    },
  });
  cleanups.push(() => server.stop());
  const client = new FrameClient(server.url);
  cleanups.push(() => client.close());
  await client.request("hello", { token: TOKEN, client: "t" });
  return { client, installs };
}

describe("service.install from beyond loopback and Tailscale (#5333)", () => {
  test("a peer beyond loopback and Tailscale is refused, and the installer is not called", async () => {
    const far = await serve("8.8.8.8");
    const refused = await far.client.request("service.install", { confirm: true });
    expect([refused.ok, (refused.error as { reason?: string } | undefined)?.reason]).toEqual([
      false,
      "transport_refused",
    ]);
    expect(far.installs).toEqual([]);
  });

  test("a Tailscale peer still installs the service", async () => {
    const near = await serve("100.64.0.7");
    const done = await near.client.data<{ startsAt: string }>("service.install", {
      confirm: true,
    });
    expect([done?.startsAt, near.installs]).toEqual(["logon", [true]]);
  });
});
