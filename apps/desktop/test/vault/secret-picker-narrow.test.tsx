import { afterEach, expect, test } from "bun:test";
import type { SecretMeta } from "../../src/features/vault/vault.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SecretPicker } = await import("../../src/features/vault/secret-picker.tsx");

afterEach(cleanup);

/**
 * #4993: in a row of a form the picker is as wide as its longest option, so a secret with a long name
 * pushes the row past the dialog at 360 px. A select may shrink below that width with `min-w-0`.
 */
test("the picker may shrink below its longest option", () => {
  const long = `long-${"x".repeat(80)}`;
  const secrets = [
    { id: "a1", name: long, type: "token", tags: ["prod"] },
  ] as unknown as SecretMeta[];
  render(<SecretPicker label="Secret" secrets={secrets} value="" onChange={() => {}} />);
  const picker = screen.queryByRole("combobox", { name: "Secret" });
  expect(picker).not.toBeNull();
  expect(/\bmin-w-0\b/.test(picker?.className ?? "")).toBe(true);
});
