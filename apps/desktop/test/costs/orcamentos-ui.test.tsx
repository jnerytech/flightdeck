import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Budgets } from "../../../daemon/src/costs/budgets.ts";
import { git } from "../../../daemon/test/support/board-helpers.ts";
import { chooseFromAccountMenu } from "../account/menu.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { sidebarNav } from "../sidebar/helpers.ts";
import { uiIdle, waiter } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const sidebar = sidebarNav({ act, fireEvent, screen });
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(20_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);

const click = async (name: string | RegExp) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  await act(async () => {
    fireEvent.click(button as HTMLElement);
  });
};

const choose = async (label: string, value: string) => {
  const field = screen.queryByLabelText(label) as HTMLInputElement | HTMLSelectElement | null;
  expect(field).not.toBeNull();
  await act(async () => {
    fireEvent.change(field as HTMLElement, { target: { value } });
  });
};

const TODAY = "2026-10-15";
const START = Date.UTC(2026, 9, 15, 12);
let seq = 0;

/** A daemon with costs and budgets on a fixed day, US$ 6 spent on it, and the app on it. */
async function online(withSpend = true) {
  let budgets: Budgets | null = null;
  const d = makeDaemon(cleanups, {
    costs: true,
    budgets: (db) => {
      budgets = new Budgets({ db, now: () => START, day: () => TODAY });
      return budgets;
    },
  });
  const spend = (cost: number, key = "kA") =>
    d.eventStore.db
      .query(
        `INSERT INTO usage_entries (message_id, claude_session_id, at, day, project_key, model, origin,
           speed, input, output, cache_read, cache_write_5m, cache_write_1h, cost_usd)
         VALUES (?, 's', ?, ?, ?, 'claude-opus-5-5', 'terminal', 'standard', 1, 1, 0, 0, 0, ?)`,
      )
      .run(`b${++seq}`, `${TODAY}T12:00:00.000Z`, TODAY, key, cost);
  if (withSpend) spend(6);
  const server = d.listen();
  const mem = memoryPlatform(false);
  const store = new AppStore(mem.platform, {
    baseDelayMs: 60_000,
    now: () => START,
    day: () => TODAY,
  });
  render(<App store={store} />);
  await act(async () => {
    await store.roster.add({ name: "alfa", url: server.url, token: TOKEN });
  });
  await settle(() => store.getState().hosts[0]?.hostInfo !== null);
  return { d, mem, store, spend, budgets: budgets as unknown as Budgets };
}

const section = () => screen.queryByRole("region", { name: "Orçamentos de alfa" });
const rows = () =>
  [...(section()?.querySelectorAll("li [data-row-title]") ?? [])].map((title) => title.textContent);
const form = () => section()?.querySelector("form") as HTMLFormElement;
const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement;
const saveButton = (name = "Criar orçamento") =>
  screen.getByRole("button", { name }) as HTMLButtonElement;
const projectOptions = () =>
  [...((field("Projeto do orçamento") as HTMLSelectElement).options ?? [])].map((o) => o.text);

describe("orcamentos-ui", () => {
  test("criar, editar e remover orçamento, com o percentual atual", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    expect(section()).not.toBeNull();
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(rows()).toEqual(["orçamento do host (dia) · notificar · US$ 6,00 de US$ 10,00 (60%)"]);
    await click("Editar orçamento do host (dia)");
    await choose("Limite (US$)", "20");
    await choose("Ao passar do limite", "queue");
    await click("Salvar orçamento");
    await settle(() => rows()[0]?.includes("(30%)") === true);
    expect(rows()).toEqual([
      "orçamento do host (dia) · segurar cards novos · US$ 6,00 de US$ 20,00 (30%)",
    ]);
    await choose("Escopo", "project");
    await settle(() => projectOptions().includes("kA"));
    await choose("Projeto do orçamento", "kA");
    await choose("Período", "month");
    await choose("Limite (US$)", "100");
    await click("Criar orçamento");
    await settle(() => rows().length === 2);
    expect(rows()[1]).toBe("orçamento de kA (mês) · notificar · US$ 6,00 de US$ 100,00 (6%)");
    await click("Remover orçamento do host (dia)");
    // The confirmation comes first: Cancelar removes nothing.
    await click("Cancelar");
    expect(rows()).toHaveLength(2);
    await click("Remover orçamento do host (dia)");
    await click("Remover orçamento");
    await settle(() => rows().length === 1);
    expect(rows()).toEqual(["orçamento de kA (mês) · notificar · US$ 6,00 de US$ 100,00 (6%)"]);
  });

  test("o formulário tem rótulos, diz o que cada ação faz e só salva com um limite", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    expect(form().getAttribute("aria-label")).toBe("Novo orçamento em alfa");
    for (const label of ["Escopo", "Período", "Limite (US$)", "Ao passar do limite"]) {
      expect(field(label).labels?.length).toBe(1);
    }
    const action = field("Ao passar do limite");
    const help = () => document.getElementById(action.getAttribute("aria-describedby") ?? "");
    expect(help()?.textContent).toBe("Avisa ao chegar a 50%, 80% e 100% do limite.");
    await choose("Ao passar do limite", "queue");
    expect(help()?.textContent).toBe(
      "Avisa e segura os cards novos do escopo ao chegar a 100% do limite.",
    );
    expect(saveButton().disabled).toBe(true);
    expect(
      within(section() as HTMLElement).queryByText("Informe um limite maior que zero."),
    ).not.toBeNull();
    await choose("Limite (US$)", "0");
    expect(saveButton().disabled).toBe(true);
    await choose("Limite (US$)", "10");
    expect(saveButton().disabled).toBe(false);
    expect(
      within(section() as HTMLElement).queryByText("Informe um limite maior que zero."),
    ).toBeNull();
    await choose("Escopo", "project");
    expect(saveButton().disabled).toBe(true);
    expect(
      within(section() as HTMLElement).queryByText("Informe o projeto do orçamento."),
    ).not.toBeNull();
  });

  test("Enter no limite salva o orçamento", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    expect(saveButton().type).toBe("submit");
    await choose("Limite (US$)", "10");
    await act(async () => {
      fireEvent.submit(form());
    });
    await settle(() => rows().length === 1);
    expect(rows()).toHaveLength(1);
    expect((field("Limite (US$)") as HTMLInputElement).value).toBe("");
  });

  test("sem orçamentos diz Nenhum orçamento; editar abre o formulário com Cancelar", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    expect(within(section() as HTMLElement).queryByText("Nenhum orçamento ainda.")).not.toBeNull();
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(within(section() as HTMLElement).queryByText("Nenhum orçamento ainda.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar edição" })).toBeNull();
    await click("Editar orçamento do host (dia)");
    expect(form().getAttribute("aria-label")).toBe("Editar orçamento do host (dia) em alfa");
    expect((field("Limite (US$)") as HTMLInputElement).value).toBe("10");
    await click("Cancelar edição");
    expect(form().getAttribute("aria-label")).toBe("Novo orçamento em alfa");
    expect((field("Limite (US$)") as HTMLInputElement).value).toBe("");
    expect(rows()).toHaveLength(1);
  });

  test("um orçamento de projeto mostra o nome do projeto e deixa o caminho inteiro no title", async () => {
    const { spend } = await online();
    spend(1, "/srv/work/flightdeck-web");
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await settle(() => projectOptions().includes("flightdeck-web"));
    await choose("Projeto do orçamento", "/srv/work/flightdeck-web");
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(rows()).toEqual([
      "orçamento de flightdeck-web (dia) · notificar · US$ 1,00 de US$ 10,00 (10%)",
    ]);
    const title = section()?.querySelector("li [data-row-title] span") as HTMLElement;
    expect(title.title).toBe("/srv/work/flightdeck-web");
    await click("Editar orçamento de flightdeck-web (dia)");
    expect((field("Projeto do orçamento") as HTMLInputElement).value).toBe(
      "/srv/work/flightdeck-web",
    );
  });

  test("o projeto do orçamento é uma lista dos projetos conhecidos, com o nome por rótulo e a chave por valor", async () => {
    const { spend } = await online();
    spend(1, "github.com/acme/app");
    spend(1, "github.com/acme/web");
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await settle(() => projectOptions().length > 1);
    expect(projectOptions()).toEqual(["Escolha um projeto", "app", "kA", "web", "Outro projeto…"]);
    expect(saveButton().disabled).toBe(true);
    await choose("Limite (US$)", "10");
    expect(saveButton().disabled).toBe(true);
    expect(
      within(section() as HTMLElement).queryByText("Informe o projeto do orçamento."),
    ).not.toBeNull();
    await choose("Projeto do orçamento", "github.com/acme/web");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(rows()[0]).toContain("orçamento de web (dia)");
  });

  test("Outro projeto… mostra o campo da chave, com a ajuda, para um projeto sem uso recente", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await settle(() => projectOptions().length > 1);
    expect(screen.queryByLabelText("Chave do projeto")).toBeNull();
    await choose("Projeto do orçamento", "__other__");
    const key = field("Chave do projeto") as HTMLInputElement;
    const help = document.getElementById(key.getAttribute("aria-describedby") ?? "");
    expect(help?.textContent).toBe(
      "A chave é o endereço do repositório sem https:// (github.com/acme/app); sem repositório, host:<id>:<pasta>.",
    );
    await choose("Limite (US$)", "10");
    expect(saveButton().disabled).toBe(true);
    expect(
      within(section() as HTMLElement).queryByText("Informe o projeto do orçamento."),
    ).not.toBeNull();
    await choose("Chave do projeto", "github.com/acme/novo");
    expect(saveButton().disabled).toBe(false);
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(rows()[0]).toContain("orçamento de novo (dia)");
    expect(screen.queryByLabelText("Chave do projeto")).toBeNull();
    await choose("Escopo", "project");
    expect(projectOptions()).toContain("novo");
  });

  test("dois projetos com o mesmo nome mostram a chave ao lado do nome", async () => {
    const { spend } = await online();
    spend(1, "github.com/acme/app");
    spend(1, "github.com/other/app");
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await settle(() => projectOptions().length > 1);
    expect(projectOptions()).toEqual([
      "Escolha um projeto",
      "app · github.com/acme/app",
      "app · github.com/other/app",
      "kA",
      "Outro projeto…",
    ]);
  });

  test("sem projetos conhecidos o projeto é um campo de texto", async () => {
    await online(false);
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await uiIdle();
    const project = field("Projeto do orçamento");
    expect(project.tagName).toBe("INPUT");
    await choose("Projeto do orçamento", "/work/solo");
    expect(field("Projeto do orçamento").value).toBe("/work/solo");
    await choose("Limite (US$)", "5");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    expect(rows()[0]).toContain("orçamento de solo");
  });

  test("sem projetos conhecidos o campo do projeto traz a ajuda do formato da chave (#3911)", async () => {
    await online(false);
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await uiIdle();
    const project = field("Projeto do orçamento");
    expect(project.tagName).toBe("INPUT");
    const help = document.getElementById(project.getAttribute("aria-describedby") ?? "");
    expect(help?.textContent).toBe(
      "A chave é o endereço do repositório sem https:// (github.com/acme/app); sem repositório, host:<id>:<pasta>.",
    );
  });

  test("dois orçamentos de projetos com o mesmo nome mostram a chave de cada um na linha; um nome único não (#3911)", async () => {
    const { spend } = await online();
    spend(1, "github.com/acme/app");
    spend(1, "github.com/other/app");
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Escopo", "project");
    await settle(() => projectOptions().length > 1);
    await choose("Projeto do orçamento", "github.com/acme/app");
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    // One budget on "app": the row reads as before, with no key.
    expect(rows()[0]).toBe("orçamento de app (dia) · notificar · US$ 1,00 de US$ 10,00 (10%)");
    await choose("Escopo", "project");
    await choose("Projeto do orçamento", "github.com/other/app");
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 2);
    const text = rows().join("\n");
    expect(text).toContain("github.com/acme/app");
    expect(text).toContain("github.com/other/app");
    // The buttons and bars of those rows name the key too, so a screen reader can tell them apart.
    for (const key of ["github.com/acme/app", "github.com/other/app"]) {
      for (const verb of ["Editar", "Remover"]) {
        expect(
          screen.queryByRole("button", { name: `${verb} orçamento de app (dia) (${key})` }),
        ).not.toBeNull();
      }
    }
  });

  test("cada orçamento tem uma barra com o percentual, vermelha ao passar de 80%", async () => {
    const { spend } = await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    const bar = () => section()?.querySelector("li meter") as HTMLMeterElement | null;
    expect(bar()?.getAttribute("aria-label")).toBe("orçamento do host (dia): 60% do limite");
    expect(bar()?.value).toBeCloseTo(0.6);
    expect(bar()?.max).toBe(1);
    expect(bar()?.dataset.hot).toBe("false");
    spend(3);
    await click("Editar orçamento do host (dia)");
    await click("Salvar orçamento");
    await settle(() => bar()?.dataset.hot === "true");
    expect(bar()?.getAttribute("aria-label")).toBe("orçamento do host (dia): 90% do limite");
    expect(bar()?.value).toBeCloseTo(0.9);
  });

  test("o botão diz Criar num orçamento novo e Salvar ao editar um", async () => {
    await online();
    await chooseFromAccountMenu("Configurações");
    await settle(() => section() !== null);
    expect(screen.queryByRole("button", { name: "Salvar orçamento" })).toBeNull();
    await choose("Limite (US$)", "10");
    await click("Criar orçamento");
    await settle(() => rows().length === 1);
    await click("Editar orçamento do host (dia)");
    expect(screen.queryByRole("button", { name: "Criar orçamento" })).toBeNull();
    expect(saveButton("Salvar orçamento")).not.toBeNull();
  });

  test("limiar cruzado notifica e aparece em Precisa de você; o alerta abre os orçamentos", async () => {
    const { store, mem, spend, budgets } = await online();
    await act(async () => {
      budgets.set({ scope: "host", period: "day", limitUsd: 10, action: "notify" });
    });
    await settle(() => mem.notifications.length > 0);
    expect(mem.notifications).toEqual([
      { title: "Orçamento", body: "alfa: orçamento do host (dia) em 50% de US$ 10,00" },
    ]);
    const alert = "alfa · orçamento do host (dia): 60% de US$ 10,00";
    await sidebar.openQueue();
    await settle(() => screen.queryByRole("button", { name: alert }) !== null);
    expect(screen.queryByRole("heading", { name: "Precisa de você" })).not.toBeNull();
    spend(3);
    await act(async () => budgets.evaluate());
    await settle(() => mem.notifications.length > 1);
    expect(mem.notifications[1]?.body).toBe("alfa: orçamento do host (dia) em 80% de US$ 10,00");
    await sidebar.queueItem("alfa · orçamento do host (dia): 90% de US$ 10,00");
    await settle(() => section() !== null);
    expect(section()).not.toBeNull();
    // The alert opens Settings on the budgets, not at the top (issue #190, J7), on the host whose budget crossed (#3912).
    expect(store.router.current).toEqual({
      name: "settings",
      section: "budgets",
      host: store.getState().hosts[0]?.id,
    });
    await settle(() => document.activeElement?.id === "settings-budgets");
    expect(document.activeElement?.id).toBe("settings-budgets");
  });

  test("the project page's Custos tile keeps the project: Custos opens filtered on it", async () => {
    const { d, store } = await online();
    const repo = join(d.root, "repo");
    mkdirSync(repo);
    git(repo, "init", "-q", "-b", "main");
    git(repo, "config", "commit.gpgsign", "false");
    writeFileSync(join(repo, "README.md"), "# repo\n");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "inicial");
    const hostId = store.getState().hosts[0]?.id ?? "";
    const project = await store.hostCommand(hostId, "project.add", { path: repo });
    await store.projectList.load(hostId);
    await act(async () => {
      store.router.push({ name: "project", host: hostId, projectId: project?.id ?? "" });
    });
    const tile = () => within(screen.getByRole("main")).queryByRole("button", { name: /^Custos/ });
    await settle(() => tile() !== null);
    await act(async () => {
      fireEvent.click(tile() as HTMLElement);
    });
    const route = store.router.current;
    expect(route).toMatchObject({ name: "costs", host: hostId });
    const key = store.projectList.keyOf(hostId, store.getState().projects[hostId]?.[0] as never);
    expect(route.name === "costs" ? route.projectKey : "").toBe(key);
  });

  test("Settings takes a section and opens on it", async () => {
    const { store } = await online();
    await act(async () => {
      store.router.push({ name: "settings", section: "budgets" });
    });
    await settle(() => document.activeElement?.id === "settings-budgets");
    expect(document.activeElement?.id).toBe("settings-budgets");
  });

  test("typing in the Settings search does not pull the view back to the section it opened on", async () => {
    const { store } = await online();
    await act(async () => {
      store.router.push({ name: "settings", section: "budgets" });
    });
    await settle(() => document.activeElement?.id === "settings-budgets");
    const search = screen.getByLabelText("Buscar nas configurações") as HTMLInputElement;
    search.focus();
    await act(async () => {
      fireEvent.change(search, { target: { value: "orçamentos" } });
    });
    expect(document.activeElement === search).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("Custos offers to set a budget, and the link opens the budgets", async () => {
    const { store } = await online();
    await act(async () => {
      store.router.push({ name: "costs" });
    });
    await settle(() => screen.queryByRole("button", { name: "Definir um orçamento" }) !== null);
    await click("Definir um orçamento");
    // The only host is the one being read: the route names it (#3912).
    expect(store.router.current).toEqual({
      name: "settings",
      section: "budgets",
      host: store.getState().hosts[0]?.id,
    });
  });

  test("a notificação de um orçamento de projeto diz o nome do projeto, não a chave", async () => {
    const { mem, spend, budgets } = await online();
    spend(6, "github.com/acme/repo");
    await act(async () => {
      budgets.set({
        scope: "project",
        projectKey: "github.com/acme/repo",
        period: "day",
        limitUsd: 10,
        action: "notify",
      });
    });
    await settle(() => mem.notifications.length > 0);
    expect(mem.notifications).toEqual([
      { title: "Orçamento", body: "alfa: orçamento de repo (dia) em 50% de US$ 10,00" },
    ]);
  });

  /** Issue #3613: a change to the budget list says what happened and leaves the focus on the page. */
  describe("a change to the list is announced and keeps the focus (#3613)", () => {
    // The region is always in the page and empty when there is no line (#5391).
    const status = () => section()?.querySelector("output")?.textContent || null;
    const focusedOn = (element: Element | null) =>
      element !== null && document.activeElement === element;
    const editButton = (label: string) => screen.queryByRole("button", { name: `Editar ${label}` });
    const create = async (limit: string) => {
      await choose("Limite (US$)", limit);
      await click("Criar orçamento");
      await uiIdle();
    };

    test("Editar leva o foco ao primeiro campo do formulário", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      await click("Editar orçamento do host (dia)");
      await uiIdle();
      expect(focusedOn(field("Escopo"))).toBe(true);
    });

    test("criar diz o que aconteceu e o foco fica no primeiro campo, para o próximo orçamento", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      expect(status()).toBe("Orçamento criado: orçamento do host (dia)");
      expect(focusedOn(field("Escopo"))).toBe(true);
    });

    test("salvar uma edição diz o que aconteceu e o foco vai ao botão Editar da linha", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      await click("Editar orçamento do host (dia)");
      await choose("Limite (US$)", "20");
      await click("Salvar orçamento");
      await uiIdle();
      expect(status()).toBe("Orçamento salvo: orçamento do host (dia)");
      expect(focusedOn(editButton("orçamento do host (dia)"))).toBe(true);
    });

    const rowOf = (label: string) =>
      [...document.querySelectorAll("[data-budget]")].find((row) =>
        row.textContent?.includes(label),
      ) ?? null;
    const NAME = "Editar orçamento do host (dia) em alfa";

    test("editar mostra um título visível e marca a linha; cancelar e salvar os tiram (#3913)", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      expect(within(form()).queryByText(NAME)).toBeNull();
      expect(rowOf("orçamento do host")?.getAttribute("aria-current")).toBeNull();
      await click("Editar orçamento do host (dia)");
      expect(within(form()).queryByText(NAME)).not.toBeNull();
      expect(rowOf("orçamento do host")?.getAttribute("aria-current")).toBe("true");
      await click("Cancelar edição");
      expect(within(form()).queryByText(NAME)).toBeNull();
      expect(rowOf("orçamento do host")?.getAttribute("aria-current")).toBeNull();
      await click("Editar orçamento do host (dia)");
      await click("Salvar orçamento");
      await uiIdle();
      expect(within(form()).queryByText(NAME)).toBeNull();
      expect(rowOf("orçamento do host")?.getAttribute("aria-current")).toBeNull();
    });

    test("a confirmação fica enquanto nada mais começou, e some ao mudar um campo (#3913)", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      expect(status()).toBe("Orçamento criado: orçamento do host (dia)");
      await uiIdle();
      expect(status()).toBe("Orçamento criado: orçamento do host (dia)");
      await choose("Limite (US$)", "20");
      expect(status()).toBeNull();
    });

    test("apertar Editar tira a confirmação da última mudança (#3913)", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      expect(status()).not.toBeNull();
      await click("Editar orçamento do host (dia)");
      expect(status()).toBeNull();
    });

    test("remover o orçamento que está em edição esvazia o formulário (#3913)", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      await click("Editar orçamento do host (dia)");
      expect((field("Limite (US$)") as HTMLInputElement).value).toBe("10");
      await click("Remover orçamento do host (dia)");
      await click("Remover orçamento");
      await settle(() => rows().length === 0);
      await uiIdle();
      expect((field("Limite (US$)") as HTMLInputElement).value).toBe("");
      expect(form().getAttribute("aria-label")).toBe("Novo orçamento em alfa");
    });

    test("remover diz que o orçamento saiu e o foco vai ao botão Editar da linha seguinte", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      await choose("Escopo", "project");
      await settle(() => projectOptions().includes("kA"));
      await choose("Projeto do orçamento", "kA");
      await choose("Limite (US$)", "100");
      await click("Criar orçamento");
      await settle(() => rows().length === 2);
      await click("Remover orçamento do host (dia)");
      await click("Remover orçamento");
      await settle(() => rows().length === 1);
      await uiIdle();
      expect(status()).toBe("Orçamento removido: orçamento do host (dia)");
      expect(focusedOn(editButton("orçamento de kA (dia)"))).toBe(true);
    });

    test("remover o último orçamento leva o foco ao primeiro campo do formulário", async () => {
      await online();
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await create("10");
      await click("Remover orçamento do host (dia)");
      await click("Remover orçamento");
      await settle(() => rows().length === 0);
      await uiIdle();
      expect(status()).toBe("Orçamento removido: orçamento do host (dia)");
      expect(focusedOn(field("Escopo"))).toBe(true);
    });

    test("uma consulta dos projetos que falha avisa, com o motivo do host", async () => {
      const { store } = await online();
      const ask = store.hostRequest.bind(store);
      store.hostRequest = ((hostId: string, type: string, payload: unknown) =>
        type === "costs.summary"
          ? Promise.resolve({ ok: false, code: "internal", message: "o host não respondeu" })
          : ask(hostId, type as never, payload as never)) as typeof store.hostRequest;
      await chooseFromAccountMenu("Configurações");
      await settle(() => section() !== null);
      await uiIdle();
      const alert = section()?.querySelector("[role=alert]")?.textContent ?? "";
      expect(alert.startsWith("Não foi possível listar os projetos")).toBe(true);
      expect(alert.includes("o host não respondeu")).toBe(true);
    });
  });

  test("host sem costs: sem orçamentos e sem banner de erro", async () => {
    const legacy = legacyDaemon(cleanups);
    const mem = memoryPlatform(false);
    const store = new AppStore(mem.platform, { baseDelayMs: 60_000, now: () => START });
    render(<App store={store} />);
    await act(async () => {
      await store.roster.add({ name: "alfa", url: legacy.url, token: TOKEN });
    });
    await settle(() => store.getState().hosts[0]?.status === "online");
    await uiIdle();
    await chooseFromAccountMenu("Configurações");
    expect(section()).toBeNull();
    expect(legacy.asked.some((t) => t === "budget.list")).toBe(false);
    expect(store.getState().error).toBeNull();
  });

  // Issue #4686: a project key with no space ran past the budget row on a narrow screen. happy-dom
  // has no layout: the test reads the class that lets the name wrap.
  test("the row of a budget wraps a long project name", async () => {
    const { budgets } = await online();
    const key = `github.com/acme/${"a-very-long-project-name-with-no-space-".repeat(3)}`;
    await act(async () => {
      budgets.set({
        scope: "project",
        projectKey: key,
        period: "day",
        limitUsd: 10,
        action: "notify",
      });
    });
    await chooseFromAccountMenu("Configurações");
    await settle(() => section()?.querySelector("[data-budget]") != null);
    const name = section()?.querySelector("[data-budget] span[title]");
    expect(name?.classList.contains("wrap-anywhere")).toBe(true);
    // The title is a wrapping item: it is not clipped, and the row's buttons drop to their own line.
    const title = section()?.querySelector("[data-budget] [data-row-title]");
    expect(title?.classList.contains("truncate")).toBe(false);
  });
});
