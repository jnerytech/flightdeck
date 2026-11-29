import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { fakeHostStore, onWire } from "../fake-host.ts";
import { seedHosts } from "../fixtures.ts";

registerDom();
// Loaded after the DOM exists: the store reads it on import.
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);

describe("a history search a host refuses is told apart from one it never answered (#4649)", () => {
  test("a host that answers with a refusal is silent and refused; a host with no connection is only silent", async () => {
    const { store, hostId } = await fakeHostStore({
      "history.search": onWire(async () => new RequestError("unavailable", "index is rebuilding")),
    });
    seedHosts(store, [
      { id: hostId, name: "alfa" },
      { id: "gone", name: "beta" },
    ]);
    await store.history.search("flamingo");
    const search = store.getState().search;
    expect({
      silent: [...(search?.silent ?? [])].sort(),
      refused: [...(search?.refused ?? [])],
    }).toEqual({ silent: [hostId, "gone"].sort(), refused: [hostId] });
  });
});
