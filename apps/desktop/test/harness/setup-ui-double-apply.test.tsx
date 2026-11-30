import { describe, expect, test } from "bun:test";
import { settleMaybe } from "../wait.ts";
import { act, cleanup, click, open, render, setup } from "./setup-ui-setup.tsx";

/**
 * Issue #5420: Apply asks an enrolled device to sign the request before the dialog closes. While the
 * device waits for the person, a second press must not ask it again.
 */
describe("setup-ui-double-apply: one press of Apply makes one request", () => {
  test("a second press while the device has not answered asks it once, and the host gets one apply", async () => {
    const t = setup({ proof: "signed" });
    let sign = () => {};
    const held = new Promise<void>((resolve) => {
      sign = resolve;
    });
    const signing = t.store.approval.harnessPayload;
    t.store.approval.harnessPayload = (async (...args: Parameters<typeof signing>) => {
      await held;
      return signing(...args);
    }) as never;
    await act(async () => {
      render(t.view);
    });
    await open();
    await click("Apply the setup", true);
    await click("Apply the setup", true);
    sign();
    await settleMaybe(() => t.count("project.harness.apply") >= 1);
    expect([t.signed.length, t.count("project.harness.apply")]).toEqual([1, 1]);
    cleanup();
  });
});
