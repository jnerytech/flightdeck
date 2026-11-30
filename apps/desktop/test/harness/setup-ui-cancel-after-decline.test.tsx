import { afterEach, describe, expect, test } from "bun:test";
import { settleMaybe } from "../wait.ts";
import { act, cleanup, click, fireEvent, open, render, screen, setup } from "./setup-ui-setup.tsx";

afterEach(cleanup);

/** The dialog is still there once the device said no: the person asked to apply, nothing was sent. */
async function declined() {
  const t = setup({ proof: "declined" });
  await act(async () => {
    render(t.view);
  });
  await open();
  await click("Apply the setup", true);
  await settleMaybe(() => t.signed.length === 1);
  return t;
}
const closed = () => settleMaybe(() => screen.queryByRole("alertdialog") === null);

/**
 * Issue #5421: a confirmation that leaves the dialog open (the device declined the signing) must not
 * keep the dialog marked as confirmed, or Cancel and Esc close nothing.
 */
describe("setup-ui-cancel-after-decline: the dialog can be left after a declined signing", () => {
  test("Cancel closes the dialog", async () => {
    const t = await declined();
    expect(screen.queryByRole("alertdialog") !== null).toBe(true);
    await click(/^Cancel/, true);
    expect([await closed(), t.count("project.harness.apply")]).toEqual([true, 0]);
  });

  test("Esc closes the dialog", async () => {
    const t = await declined();
    expect(screen.queryByRole("alertdialog") !== null).toBe(true);
    const dialog = screen.queryByRole("alertdialog") as HTMLElement;
    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });
    expect([await closed(), t.count("project.harness.apply")]).toEqual([true, 0]);
  });
});
