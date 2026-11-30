import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { NewSecretForm } = await import("../../src/features/vault/new-secret-form.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * #5190: Generate SSH key clears the Name field, which turns Generate and Import off, so the pressed button
 * turned itself off and the focus fell to the page body, far from the public key it had just made.
 */
function mount(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  const t = translator(language);
  let finish: () => void = () => {};
  let made = 0;
  store.secrets.generateKey = (() =>
    new Promise((resolve) => {
      made += 1;
      const publicKey = `ssh-ed25519 placeholder-public-key-${made}`;
      finish = () => resolve({ meta: { name: "deploy" }, publicKey });
    })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <NewSecretForm store={store} onSaved={() => {}} onClose={() => {}} />
    </TContext.Provider>,
  );
  return { t, finish: () => finish() };
}

describe.each(["en", "pt-BR"] as const)(
  "vault New secret: focus after Generate SSH key (%s)",
  (language) => {
    test("the focus goes to Copy public key once the key is made", async () => {
      const { t, finish } = mount(language);
      await act(async () => {
        fireEvent.change(screen.getByLabelText(t("vault.name")), { target: { value: "deploy" } });
      });
      const generate = screen.queryByRole("button", { name: t("vault.generate") });
      expect(generate).not.toBeNull();
      generate?.focus();
      await act(async () => {
        fireEvent.click(generate as HTMLElement);
      });
      await act(async () => finish());
      const copy = () => screen.queryByRole("button", { name: t("vault.copyPublicKey") });
      const landed = await settleMaybe(
        () => copy() !== null && document.activeElement === copy(),
        1000,
      );
      expect(landed).toBe(true);
    });

    test("a second key made in the same form takes the focus too", async () => {
      const { t, finish } = mount(language);
      const copy = () => screen.queryByRole("button", { name: t("vault.copyPublicKey") });
      const generateOnce = async () => {
        await act(async () => {
          fireEvent.change(screen.getByLabelText(t("vault.name")), { target: { value: "deploy" } });
        });
        const generate = screen.queryByRole("button", { name: t("vault.generate") });
        generate?.focus();
        await act(async () => {
          fireEvent.click(generate as HTMLElement);
        });
        await act(async () => finish());
      };
      await generateOnce();
      await settleMaybe(() => document.activeElement === copy(), 1000);
      await generateOnce();
      const landed = await settleMaybe(
        () => copy() !== null && document.activeElement === copy(),
        1000,
      );
      expect(landed).toBe(true);
    });

    test("a focus the person moved elsewhere meanwhile stays where it is", async () => {
      const { t, finish } = mount(language);
      await act(async () => {
        fireEvent.change(screen.getByLabelText(t("vault.name")), { target: { value: "deploy" } });
      });
      const generate = screen.queryByRole("button", { name: t("vault.generate") });
      generate?.focus();
      await act(async () => {
        fireEvent.click(generate as HTMLElement);
      });
      const tags = screen.getByLabelText(t("vault.tags")) as HTMLInputElement;
      tags.focus();
      await act(async () => finish());
      const copy = await settleMaybe(
        () => screen.queryByRole("button", { name: t("vault.copyPublicKey") }) !== null,
        1000,
      );
      expect(copy).toBe(true);
      expect(document.activeElement === tags).toBe(true);
    });
  },
);
