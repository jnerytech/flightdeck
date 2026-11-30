import { afterEach, describe, expect, test } from "bun:test";
import type { CostsStatus } from "@flightdeck/protocol";
import type { AppStore } from "../../src/lib/app-store.ts";
import { registerDom } from "../dom.ts";

registerDom();
const { act, cleanup, renderHook } = await import("@testing-library/react");
const { useCostsStatus } = await import("../../src/features/costs/use-costs-page.ts");

afterEach(cleanup);

const statusOf = (model: string): CostsStatus => ({
  initialLoad: { state: "done", filesDone: 1, filesTotal: 1 },
  pricingDate: "2026-11-01",
  unpriced: [{ model } as CostsStatus["unpriced"][number]],
  divergences: [],
  telemetryDivergences: [],
});

/** Answers `costs.status` by hand, one pending promise per host. */
function fakeStore() {
  const open = new Map<string, (status: CostsStatus) => void>();
  const store = {
    hostCommand: (hostId: string) =>
      new Promise<CostsStatus>((resolve) => {
        open.set(hostId, resolve);
      }),
  } as unknown as AppStore;
  return { store, answer: (hostId: string, status: CostsStatus) => open.get(hostId)?.(status) };
}

const unpricedOf = (status: CostsStatus | null) => status?.unpriced.map((u) => u.model) ?? [];

describe("costs-status: the answer of a host that is no longer in view", () => {
  test("a slow answer of the host left behind does not replace the host now in view", async () => {
    const { store, answer } = fakeStore();
    const { result, rerender } = renderHook(({ hostId }) => useCostsStatus(store, hostId, false), {
      initialProps: { hostId: "a" },
    });
    rerender({ hostId: "b" });
    await act(async () => answer("b", statusOf("model-of-b")));
    await act(async () => answer("a", statusOf("model-of-a")));
    expect(unpricedOf(result.current)).toEqual(["model-of-b"]);
  });

  test("a slow answer that lands after the page turned to every host shows nothing", async () => {
    const { store, answer } = fakeStore();
    const { result, rerender } = renderHook(({ across }) => useCostsStatus(store, "a", across), {
      initialProps: { across: false },
    });
    rerender({ across: true });
    await act(async () => answer("a", statusOf("model-of-a")));
    expect(unpricedOf(result.current)).toEqual([]);
  });

  test("while the host now in view has not answered, the one left behind shows nothing", async () => {
    const { store, answer } = fakeStore();
    const { result, rerender } = renderHook(({ hostId }) => useCostsStatus(store, hostId, false), {
      initialProps: { hostId: "a" },
    });
    await act(async () => answer("a", statusOf("model-of-a")));
    rerender({ hostId: "b" });
    expect(unpricedOf(result.current)).toEqual([]);
  });
});
