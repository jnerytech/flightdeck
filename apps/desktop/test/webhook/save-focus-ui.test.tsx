import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { WebhooksSection } = await import("../../src/features/webhook/webhooks-section.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const URL_OF_HOOK = "https://hooks.slack.com/services/T000/B000/XXXXSECRETXXXX";

const WORDS = {
  en: {
    name: "Name",
    url: "Webhook URL",
    needs: "Needs you",
    save: "Save webhook",
    cancel: "Cancel",
    discard: "Discard",
    edit: (name: string) => `Edit ${name}`,
    saved: (name: string) => `${name} saved`,
    notSaved: "Could not save Team. Try again.",
    invalid: "That is not a valid URL.",
  },
  "pt-BR": {
    name: "Nome",
    url: "URL do webhook",
    needs: "Precisa de você",
    save: "Salvar webhook",
    cancel: "Cancelar",
    discard: "Descartar",
    edit: (name: string) => `Editar ${name}`,
    saved: (name: string) => `${name} salvo`,
    notSaved: "Não foi possível salvar Team. Tente de novo.",
    invalid: "Essa URL não é válida.",
  },
} as const;

/** The Webhooks section over a store with no host: nothing here sends. */
function open(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  store.i18n.start();
  render(
    <TContext.Provider value={store.i18n.t}>
      <WebhooksSection store={store} />
    </TContext.Provider>,
  );
  return { store, words: WORDS[lang] };
}

const fill = async (label: string, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
};
const click = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const fillTeam = async (words: (typeof WORDS)[Lang]) => {
  await fill(words.name, "Team");
  await fill(words.url, URL_OF_HOOK);
  await act(async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: words.needs }));
  });
};
const addTeam = async (words: (typeof WORDS)[Lang]) => {
  await fillTeam(words);
  await click(words.save);
  await settleMaybe(() => screen.queryByRole("button", { name: words.edit("Team") }) !== null);
};

/** A boolean: a failed diff of two DOM nodes can take gigabytes. */
const hasFocus = (el: HTMLElement) => document.activeElement === el;
const nameField = (words: (typeof WORDS)[Lang]) => screen.getByLabelText(words.name);
const said = (text: string) => screen.queryByText(text)?.tagName === "OUTPUT";
const alertText = () => screen.queryByRole("alert")?.textContent ?? "";

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Settings > Webhooks: a save and a cancel keep the person's place (${lang})`, () => {
    test("a save that fails for a reason other than the address says it could not save, and keeps what was typed (#4697)", async () => {
      const { store, words } = open(lang);
      store.webhooks.targets.add = () => Promise.reject(new Error("vault locked"));
      await fillTeam(words);
      await click(words.save);
      await settleMaybe(() => alertText() !== "");
      expect(alertText()).toBe(words.notSaved);
      expect(alertText().includes(words.invalid)).toBe(false);
      expect((nameField(words) as HTMLInputElement).value).toBe("Team");
      expect((screen.getByLabelText(words.url) as HTMLInputElement).value).toBe(URL_OF_HOOK);
    });

    test("Cancel on an edit returns the focus to that row's Edit button (#4698)", async () => {
      const { words } = open(lang);
      await addTeam(words);
      await click(words.edit("Team"));
      await click(words.cancel);
      const edit = screen.getByRole("button", { name: words.edit("Team") });
      await settleMaybe(() => hasFocus(edit));
      expect(hasFocus(edit)).toBe(true);
    });

    test("Cancel then Discard on an edit with a changed field returns the focus to that row's Edit button (#4698)", async () => {
      const { words } = open(lang);
      await addTeam(words);
      await click(words.edit("Team"));
      await fill(words.name, "Renamed");
      await click(words.cancel);
      const dialog = await screen.findByRole("alertdialog");
      await act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: words.discard }));
      });
      const edit = screen.getByRole("button", { name: words.edit("Team") });
      await settleMaybe(() => hasFocus(edit));
      expect(hasFocus(edit)).toBe(true);
    });

    test("an Add says which webhook was saved and leaves the focus in the first field (#4699)", async () => {
      const { words } = open(lang);
      await addTeam(words);
      await settleMaybe(() => said(words.saved("Team")));
      expect(said(words.saved("Team"))).toBe(true);
      await settleMaybe(() => hasFocus(nameField(words)));
      expect(hasFocus(nameField(words))).toBe(true);
    });
  });
}
