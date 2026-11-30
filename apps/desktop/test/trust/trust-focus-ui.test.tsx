import { afterEach, describe, expect, test } from "bun:test";
import { settle, settleMaybe } from "../wait.ts";
import {
  act,
  cleanup,
  fireEvent,
  mountProject,
  ready,
  screen,
  WORDS,
  within,
} from "./trust-setup.tsx";

afterEach(cleanup);

/** The person presses Trust, confirms in the dialog; the host answers once `answer` resolves. */
async function trustIt(language: "en" | "pt-BR", hold?: Promise<void>) {
  const w = WORDS[language];
  mountProject({ language, hold });
  await ready(w.trust);
  const opener = screen.getByRole("button", { name: w.trust });
  opener.focus();
  await act(async () => {
    fireEvent.click(opener);
  });
  const dialog = screen.getByRole("alertdialog");
  await act(async () => {
    fireEvent.click(within(dialog).getByRole("button", { name: w.trust }));
  });
  return w;
}

describe.each(["en", "pt-BR"] as const)(
  "trust-focus-ui: the focus after Trust is confirmed and accepted (#5309, %s)",
  (language) => {
    test("the focus is on the button that now offers Revoke, not on the page", async () => {
      const w = await trustIt(language);
      await settle(() => screen.queryByRole("button", { name: w.revoke }) !== null);
      await settleMaybe(
        () => document.activeElement === screen.queryByRole("button", { name: w.revoke }),
        1000,
      );
      const revoke = screen.queryByRole("button", { name: w.revoke });
      expect({
        revokeShown: revoke !== null,
        focusOnIt: document.activeElement === revoke,
      }).toEqual({
        revokeShown: true,
        focusOnIt: true,
      });
    });

    test("a person who moved the focus while the host answered keeps it where they put it", async () => {
      let answer = () => {};
      const w = await trustIt(
        language,
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
      );
      const elsewhere = document.createElement("input");
      document.body.append(elsewhere);
      elsewhere.focus();
      await act(async () => {
        answer();
      });
      await settle(() => screen.queryByRole("button", { name: w.revoke }) !== null);
      expect(document.activeElement === elsewhere).toBe(true);
      elsewhere.remove();
    });
  },
);
