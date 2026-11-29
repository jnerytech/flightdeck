import { afterEach, describe, expect, test } from "bun:test";
import type { Card, Issue, IssuesConfig, Project } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { settle, settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const { useState } = await import("react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { IssuesPanel } = await import("../../src/features/issues/issues-panel.tsx");

afterEach(cleanup);

const issue = (n: number): Issue => ({
  ref: `github:Acme/App#${n}`,
  id: String(n),
  title: `Issue number ${n}`,
  body: "",
  url: `https://github.com/Acme/App/issues/${n}`,
  author: "ana",
  labels: [],
  external: false,
  createdAt: "2026-10-01T10:00:00Z",
});

type Answer = { ok: true; data: unknown } | { ok: false; [key: string]: unknown };
const listed = (...numbers: number[]): Answer => ({
  ok: true,
  data: { issues: numbers.map(issue) },
});
const refused: Answer = {
  ok: false,
  code: "invalid_state",
  message: "gh issue list failed: To get started with GitHub CLI, please run: gh auth login",
  reason: "command_failed",
  params: {
    what: "gh issue list",
    output: "To get started with GitHub CLI, please run: gh auth login",
  },
};

/** A host whose answers come from queues; a function answer is awaited, so a test can hold one back. */
function host(queues: {
  list: Array<Answer | (() => Promise<Answer>)>;
  update?: Answer[];
  create?: Array<Answer | (() => Promise<Answer>)>;
}) {
  const sent: Array<[string, unknown]> = [];
  const next = async (queue: Array<Answer | (() => Promise<Answer>)>): Promise<Answer> => {
    const item = queue.length > 1 ? queue.shift() : queue[0];
    return typeof item === "function" ? await item() : (item as Answer);
  };
  const request = async (_host: string, type: string, payload: unknown) => {
    sent.push([type, payload]);
    if (type === "issues.createCard") return next(queues.create ?? []);
    return next(type === "issues.list" ? queues.list : (queues.update ?? []));
  };
  const store = (lang: "en" | "pt-BR") =>
    ({
      i18n: { t: translator(lang) },
      hostRequest: request,
      hostCommand: async (host_: string, type: string, payload: unknown) => {
        const answer = await request(host_, type, payload);
        return answer.ok ? answer.data : null;
      },
      openLink: () => undefined,
    }) as never;
  const count = (kind: string) => sent.filter(([type]) => type === kind).length;
  return {
    store,
    sent,
    lists: () => count("issues.list"),
    creates: () => count("issues.createCard"),
  };
}

const project = (id: string, issues: Omit<IssuesConfig, "commentOnPr"> | null): Project =>
  ({ id, name: id, issues: issues && { commentOnPr: false, ...issues } }) as never;

function Harness(props: Readonly<{ store: never; lang: "en" | "pt-BR"; start: Project }>) {
  const [current, setCurrent] = useState(props.start);
  return (
    <TContext.Provider value={translator(props.lang)}>
      <IssuesPanel
        store={props.store}
        hostId="h1"
        project={current}
        cards={[]}
        onClose={() => undefined}
        onProject={setCurrent}
        onOpenCard={() => undefined}
      />
    </TContext.Provider>
  );
}

/** The panel with the project held in state, so a saved project comes back to it as the page would. */
const show = (store: never, lang: "en" | "pt-BR", start: Project) =>
  render(<Harness store={store} lang={lang} start={start} />);

/** The panel with the project from its props: a rerender with another id is a switch of project. */
function Switch(props: Readonly<{ store: never; id: string; cards?: Card[] }>) {
  return (
    <TContext.Provider value={translator("en")}>
      <IssuesPanel
        store={props.store}
        hostId="h1"
        project={project(props.id, { provider: "github" })}
        cards={props.cards ?? []}
        onClose={() => undefined}
        onProject={() => undefined}
        onOpenCard={() => undefined}
      />
    </TContext.Provider>
  );
}

const LANGS = [
  {
    lang: "en",
    title: "Issues",
    configure: "Configure issues",
    save: "Save",
    refresh: "Refresh",
    query: "Issues search",
    provider: "Issues provider",
    filter: "Filter issues",
    clearFilter: "Clear filter",
    none: "No issues found",
    noMatch: (text: string) => `No issue matches "${text}"`,
    count: (n: number) => `${n} issues`,
    countOf: (shown: number, n: number) => `${shown} of ${n} issues`,
    githubHint: "label:bug",
    azureHint: "WIQL",
    loading: "Loading issues",
    failed: "Could not list the issues",
    retry: "Try again",
    cardCreated: "Card created",
    createFor: (n: number) => `Create card for Acme/App#${n}`,
    openFor: (n: number) => `Open card of Acme/App#${n}`,
    seal: "External author",
    sealWhy: "Third-party content: automatic approval stays suspended on the card",
    cut: (n: number) => `Showing the first ${n} issues. Narrow the search under Configure issues.`,
  },
  {
    lang: "pt-BR",
    title: "Issues",
    configure: "Configurar issues",
    save: "Salvar",
    refresh: "Atualizar",
    query: "Busca de issues",
    provider: "Provedor de issues",
    filter: "Filtrar issues",
    clearFilter: "Limpar filtro",
    none: "Nenhuma issue encontrada",
    noMatch: (text: string) => `Nenhuma issue corresponde a "${text}"`,
    count: (n: number) => `${n} issues`,
    countOf: (shown: number, n: number) => `${shown} de ${n} issues`,
    githubHint: "label:bug",
    azureHint: "WIQL",
    loading: "Carregando issues",
    failed: "Não consegui listar as issues",
    retry: "Tentar de novo",
    cardCreated: "Card criado",
    createFor: (n: number) => `Criar card de Acme/App#${n}`,
    openFor: (n: number) => `Abrir card de Acme/App#${n}`,
    seal: "Autor externo",
    sealWhy: "Conteúdo de terceiro: a aprovação automática fica suspensa no card",
    cut: (n: number) =>
      `Mostrando as primeiras ${n} issues. Restrinja a busca em Configurar issues.`,
  },
] as const;

const panel = () => screen.getByRole("dialog", { name: "Issues" });
const rows = () => within(panel()).queryAllByRole("listitem").length;
const button = (name: string) => within(panel()).queryByRole("button", { name });
const press = async (name: string) => {
  const target = button(name);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.click(target as HTMLElement);
  });
};
const alertText = () => within(panel()).queryByRole("alert")?.textContent ?? "";

describe.each(LANGS)("issues panel ($lang)", (words) => {
  test("Save on a connected project closes the form, asks for the list again and puts the focus on Configure", async () => {
    const h = host({
      list: [listed(1, 2), listed(3)],
      update: [{ ok: true, data: project("p1", { provider: "github", query: "label:x" }) }],
    });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    expect(button(words.configure)?.getAttribute("aria-expanded")).toBe("false");
    await press(words.configure);
    expect(button(words.configure)?.getAttribute("aria-expanded")).toBe("true");
    await act(async () => {
      fireEvent.change(within(panel()).getByLabelText(words.query), {
        target: { value: "label:x" },
      });
    });
    await press(words.save);
    await settle(() => rows() === 1);
    expect(within(panel()).queryByRole("status", { name: words.loading })).toBeNull();
    expect(h.lists()).toBe(2);
    expect(button(words.configure)?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button(words.configure));
  });

  test("a refused save keeps the form and what was typed, and says why inside the panel", async () => {
    const h = host({ list: [listed(1)], update: [refused] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 1);
    await press(words.configure);
    await act(async () => {
      fireEvent.change(within(panel()).getByLabelText(words.query), {
        target: { value: "label:x" },
      });
    });
    await press(words.save);
    await settle(() => alertText() !== "");
    expect(alertText()).toContain("gh auth login");
    expect((within(panel()).getByLabelText(words.query) as HTMLInputElement).value).toBe("label:x");
    expect(button(words.save)).not.toBeNull();
  });

  test("a refused list says why, with a way to try again, and a retry lists", async () => {
    const h = host({ list: [refused, listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => alertText() !== "");
    expect(alertText()).toContain(words.failed);
    expect(alertText()).toContain("gh auth login");
    await press(words.retry);
    await settle(() => rows() === 2);
    expect(alertText()).toBe("");
  });

  // #4794: the pressed Try again leaves the page once the host answers, so the focus must not fall to the body.
  test("after a retry lists, the focus is on the list's first button, not the body", async () => {
    const h = host({ list: [refused, listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => alertText() !== "");
    const retry = button(words.retry) as HTMLElement;
    await act(async () => {
      retry.focus();
      fireEvent.click(retry);
    });
    await settle(() => rows() === 2);
    const first = within(panel()).queryAllByRole("listitem")[0]?.querySelector("button");
    expect(first).not.toBeNull();
    expect(await settleMaybe(() => document.activeElement === first, 1000)).toBe(true);
  });

  test("after a retry lists nothing, the result area holds the focus, not the body", async () => {
    const h = host({ list: [refused, listed()] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => alertText() !== "");
    const retry = button(words.retry) as HTMLElement;
    await act(async () => {
      retry.focus();
      fireEvent.click(retry);
    });
    await settle(() => within(panel()).queryByText(words.none) !== null);
    expect(
      await settleMaybe(
        () =>
          // A browser focuses a plain div only with a tabindex; happy-dom focuses any element.
          document.activeElement?.getAttribute("tabindex") === "-1" &&
          (document.activeElement?.textContent ?? "").includes(words.none),
        1000,
      ),
    ).toBe(true);
  });

  test("a retry takes the old error off the screen while the host answers", async () => {
    let release: (answer: Answer) => void = () => undefined;
    const held = () => new Promise<Answer>((resolve) => (release = resolve));
    const h = host({ list: [refused, held] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => alertText() !== "");
    await press(words.retry);
    expect(alertText()).toBe("");
    expect(within(panel()).queryByRole("status", { name: words.loading })).not.toBeNull();
    expect(alertText()).toBe("");
    await act(async () => release(listed(1)));
    await settle(() => rows() === 1);
  });

  test("a form opened again does not show the refusal of an earlier save", async () => {
    const h = host({ list: [listed(1)], update: [refused] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 1);
    await press(words.configure);
    await press(words.save);
    await settle(() => alertText() !== "");
    await press(words.configure);
    await press(words.configure);
    expect(alertText()).toBe("");
  });

  test("a refused Refresh shows the error and not the old list", async () => {
    const h = host({ list: [listed(1, 2), refused, listed(3)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    await press(words.refresh);
    await settle(() => alertText() !== "");
    expect(rows()).toBe(0);
    await press(words.retry);
    await settle(() => rows() === 1);
  });

  test("Refresh is busy until the host answers, and a second press sends nothing", async () => {
    let release: (answer: Answer) => void = () => undefined;
    const held = () => new Promise<Answer>((resolve) => (release = resolve));
    const h = host({ list: [listed(1), held] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 1);
    await press(words.refresh);
    expect(button(words.refresh)?.getAttribute("aria-busy")).toBe("true");
    await press(words.refresh);
    expect(h.lists()).toBe(2);
    await act(async () => release(listed(1, 2)));
    await settle(() => rows() === 2);
    expect(button(words.refresh)?.getAttribute("aria-busy")).toBeNull();
  });
});

describe("issues panel: a late answer", () => {
  test("a slow answer for the project just left does not replace the list of the new one", async () => {
    let release: (answer: Answer) => void = () => undefined;
    const slow = () => new Promise<Answer>((resolve) => (release = resolve));
    const h = host({ list: [slow, listed(7)] });
    const store = h.store("en");
    const view = render(<Switch store={store} id="p1" />);
    await settle(() => h.lists() === 1);
    view.rerender(<Switch store={store} id="p2" />);
    await settle(() => rows() === 1);
    await act(async () => release(listed(1, 2, 3)));
    await act(async () => {
      await Promise.resolve();
    });
    expect(rows()).toBe(1);
    expect(within(panel()).queryByText("Issue number 7")).not.toBeNull();
  });
});

describe.each(LANGS)("issues panel: a cut list ($lang)", (words) => {
  test("a list the host says was cut shows a note, and a complete one does not (#4255)", async () => {
    const cut: Answer = { ok: true, data: { issues: [issue(1), issue(2)], truncated: true } };
    const h = host({ list: [cut, listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    expect(within(panel()).queryByText(words.cut(2))).not.toBeNull();
    await press(words.refresh);
    await settle(() => within(panel()).queryByText(words.cut(2)) === null);
    expect(rows()).toBe(2);
  });

  test("an older host's answer, with no such field, shows no note (#4255)", async () => {
    const h = host({ list: [listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    expect(within(panel()).queryByText(words.cut(2))).toBeNull();
  });
});

const card = (n: number): Card => ({ id: `c${n}`, issueRef: `github:Acme/App#${n}` }) as never;
const created: Answer = { ok: true, data: { id: "c1" } };

describe.each(LANGS)("issues panel rows ($lang)", (words) => {
  test("a long title with no space wraps inside its row instead of running past the sheet (#4258)", async () => {
    const path = `src/${"deeply/".repeat(17)}file.ts`;
    const long: Answer = { ok: true, data: { issues: [{ ...issue(1), title: path }] } };
    const h = host({ list: [long] });
    render(<Switch store={h.store(words.lang)} id="p1" />);
    await settle(() => rows() === 1);
    const title = within(panel()).queryByText(path);
    expect(title).not.toBeNull();
    expect(title?.className.split(" ")).toContain("break-words");
  });

  test("the external seal carries its reason as text a screen reader reads with it, in one node (#4258)", async () => {
    const outside: Answer = { ok: true, data: { issues: [{ ...issue(1), external: true }] } };
    const h = host({ list: [outside] });
    render(<Switch store={h.store(words.lang)} id="p1" />);
    await settle(() => rows() === 1);
    const seal = within(panel()).queryByText(words.seal);
    expect(seal).not.toBeNull();
    expect(seal?.textContent).toContain(words.sealWhy);
    expect(seal?.getAttribute("aria-describedby")).toBeNull();
    expect(seal?.querySelector(".sr-only")?.textContent).toContain(words.sealWhy);
  });

  test("each row's create and open buttons name their issue", async () => {
    const h = host({ list: [listed(1, 2)] });
    render(<Switch store={h.store(words.lang)} id="p1" cards={[card(2)]} />);
    await settle(() => rows() === 2);
    expect(button(words.createFor(1))).not.toBeNull();
    expect(button(words.openFor(2))).not.toBeNull();
  });

  test("Create card is busy until the host answers, and a second press sends nothing", async () => {
    let release: (answer: Answer) => void = () => undefined;
    const held = () => new Promise<Answer>((resolve) => (release = resolve));
    const h = host({ list: [listed(1)], create: [held] });
    render(<Switch store={h.store(words.lang)} id="p1" />);
    await settle(() => rows() === 1);
    await press(words.createFor(1));
    expect(button(words.createFor(1))?.getAttribute("aria-busy")).toBe("true");
    await press(words.createFor(1));
    expect(h.creates()).toBe(1);
    await act(async () => release(created));
  });

  test("a refused create says why in its row and the button works again", async () => {
    const h = host({ list: [listed(1, 2)], create: [refused, created] });
    render(<Switch store={h.store(words.lang)} id="p1" />);
    await settle(() => rows() === 2);
    await press(words.createFor(1));
    await settle(() => alertText() !== "");
    const row = within(panel()).getAllByRole("listitem")[0] as HTMLElement;
    expect(within(row).queryByRole("alert")?.textContent ?? "").toContain("gh auth login");
    expect(within(panel()).getAllByRole("alert")).toHaveLength(1);
    expect(button(words.createFor(1))?.getAttribute("aria-busy")).toBeNull();
    await press(words.createFor(1));
    expect(h.creates()).toBe(2);
    expect(alertText()).toBe("");
  });

  test("a card made but not arrived yet says so and leaves no Create card to press", async () => {
    const h = host({ list: [listed(1)], create: [created] });
    render(<Switch store={h.store(words.lang)} id="p1" />);
    await settle(() => rows() === 1);
    await press(words.createFor(1));
    await settle(() => button(words.createFor(1)) === null);
    expect(within(panel()).queryByText(words.cardCreated)).not.toBeNull();
    expect(h.creates()).toBe(1);
  });

  test("a refusal does not outlive the card, which may arrive by another route", async () => {
    const h = host({ list: [listed(1)], create: [refused] });
    const store = h.store(words.lang);
    const view = render(<Switch store={store} id="p1" />);
    await settle(() => rows() === 1);
    await press(words.createFor(1));
    await settle(() => alertText() !== "");
    await act(async () => {
      view.rerender(<Switch store={store} id="p1" cards={[card(1)]} />);
    });
    expect(alertText()).toBe("");
  });

  test("the focus stays where the person moved while the card was being made", async () => {
    let release: (answer: Answer) => void = () => undefined;
    const held = () => new Promise<Answer>((resolve) => (release = resolve));
    const h = host({ list: [listed(1)], create: [held] });
    const store = h.store(words.lang);
    const view = render(<Switch store={store} id="p1" />);
    await settle(() => rows() === 1);
    button(words.createFor(1))?.focus();
    await press(words.createFor(1));
    const filter = within(panel()).getByRole("textbox") as HTMLInputElement;
    filter.focus();
    await act(async () => release(created));
    await act(async () => {
      view.rerender(<Switch store={store} id="p1" cards={[card(1)]} />);
    });
    await settle(() => button(words.openFor(1)) !== null);
    expect(document.activeElement).toBe(filter);
  });

  test("after a create, the focus goes to that row's Open card once the card arrives", async () => {
    const h = host({ list: [listed(1)], create: [created] });
    const store = h.store(words.lang);
    const view = render(<Switch store={store} id="p1" />);
    await settle(() => rows() === 1);
    // A press with the mouse or the keyboard leaves the focus on the button.
    button(words.createFor(1))?.focus();
    await press(words.createFor(1));
    await act(async () => {
      view.rerender(<Switch store={store} id="p1" cards={[card(1)]} />);
    });
    await settle(() => button(words.openFor(1)) !== null);
    expect(document.activeElement).toBe(button(words.openFor(1)));
  });
});

const typeIn = async (label: string, value: string) => {
  await act(async () => {
    fireEvent.change(within(panel()).getByLabelText(label), { target: { value } });
  });
};
/** The element that says `text`: an `output` is a live region (role status) by itself. */
const statusLine = (text: string) => within(panel()).queryByText(text)?.tagName.toLowerCase();

describe.each(LANGS)("issues panel filter ($lang)", (words) => {
  test("a filter that matches nothing names the filter, and Clear filter brings the list and the focus back", async () => {
    const h = host({ list: [listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    await typeIn(words.filter, "zzz");
    expect(rows()).toBe(0);
    expect(within(panel()).queryByText(words.noMatch("zzz"))).not.toBeNull();
    expect(within(panel()).queryByText(words.none)).toBeNull();
    await press(words.clearFilter);
    expect(rows()).toBe(2);
    expect(document.activeElement).toBe(within(panel()).getByLabelText(words.filter));
  });

  test("a project with no issues and no filter says there are none", async () => {
    const h = host({ list: [listed()] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => within(panel()).queryByText(words.none) !== null);
    expect(button(words.clearFilter)).toBeNull();
  });

  test("the field has a clear control only while it holds text and the list is not empty", async () => {
    const h = host({ list: [listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    expect(button(words.clearFilter)).toBeNull();
    await typeIn(words.filter, "Issue number 1");
    expect(button(words.clearFilter)).not.toBeNull();
    await press(words.clearFilter);
    expect(rows()).toBe(2);
    expect(button(words.clearFilter)).toBeNull();
    expect(document.activeElement).toBe(within(panel()).getByLabelText(words.filter));
  });

  test("a live count line says how many issues the list holds and how many the filter keeps", async () => {
    const h = host({ list: [listed(1, 2)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 2);
    expect(statusLine(words.count(2))).toBe("output");
    await typeIn(words.filter, "Issue number 1");
    expect(statusLine(words.countOf(1, 2))).toBe("output");
  });
});

describe.each(LANGS)("issues panel configuration ($lang)", (words) => {
  test("Configure names the form it opens and moves the focus to its first field, and closing returns the focus", async () => {
    const h = host({ list: [listed(1)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 1);
    button(words.configure)?.focus();
    await press(words.configure);
    const form = button(words.configure)?.getAttribute("aria-controls") ?? "";
    expect(form).not.toBe("");
    expect(
      panel()
        .querySelector(`#${CSS.escape(form)}`)
        ?.contains(document.activeElement),
    ).toBe(true);
    expect(document.activeElement).toBe(within(panel()).getByLabelText(words.provider));
    await press(words.configure);
    expect(document.activeElement).toBe(button(words.configure));
  });

  test("a project not connected yet shows its form without taking the focus", async () => {
    const h = host({ list: [] });
    show(h.store(words.lang), words.lang, project("p1", null));
    await settle(() => within(panel()).queryByLabelText(words.query) !== null);
    expect(document.activeElement).not.toBe(within(panel()).getByLabelText(words.provider));
  });

  test("the search field is described by a hint that stays while typing and follows the provider", async () => {
    const h = host({ list: [listed(1)] });
    show(h.store(words.lang), words.lang, project("p1", { provider: "github" }));
    await settle(() => rows() === 1);
    await press(words.configure);
    const hint = () => {
      const id = within(panel()).getByLabelText(words.query).getAttribute("aria-describedby");
      return (id && document.getElementById(id)?.textContent) ?? "";
    };
    expect(hint()).toContain(words.githubHint);
    await typeIn(words.query, "label:x");
    expect(hint()).toContain(words.githubHint);
    await act(async () => {
      fireEvent.change(within(panel()).getByLabelText(words.provider), {
        target: { value: "azure" },
      });
    });
    expect(hint()).toContain(words.azureHint);
    expect(hint()).not.toContain(words.githubHint);
  });
});
