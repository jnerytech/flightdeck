/** Part of the print table (scripts/demo-shots.ts), in print order. */
import { formatPairingLink } from "@flightdeck/protocol";
import type { Page } from "playwright-core";
import type { DemoIds } from "../../demo-seed.ts";
import { DEMO_CARD_TEMPLATE } from "../demo/card-templates.ts";
import { DEMO_PR_CARD, DEMO_PR_URL } from "../e2e/journeys.ts";

import { ALFA, openHostSettings, type Shot, showSection, showToast } from "./shot.ts";

/** Opens the command palette and types a query into its input (#4052). */
async function askPalette(page: Page, query: string): Promise<void> {
  await page.keyboard.press("Control+K");
  await page.locator("dialog[open]").getByRole("combobox").fill(query);
}

const SIMULATE = /^(Simulate|Simular)$/;
// The labels before and after #3996 (PR #4003) renamed them: whichever main has when the print runs.
const CLEAN = /^(Clean|Limpar|Clean up old data|Limpar dados antigos)$/;
const BACKUP =
  /^(Back up now|Fazer backup agora|Back up this host's database|Fazer backup do banco deste host)$/;

/** The panel's outcome line once it says something: other `<output>` elements (counters) are on the page. */
const outcomeLine = (page: Page) =>
  page
    .getByRole("region", { name: /^(Maintenance|Manutenção)$/ })
    .getByRole("status")
    .filter({ hasText: /\S/ });

/** The host's Maintenance panel, then the step that brings one of its states up. */
function maintenancePanel(then?: NonNullable<Shot["prepare"]>): NonNullable<Shot["prepare"]> {
  return async (page) => {
    await openHostSettings(page);
    await showSection(/^(Maintenance|Manutenção)$/)(page);
    await then?.(page);
  };
}

const SUBMIT = /^(Test and add|Testar e adicionar)$/;

/** The address of a host the demo's daemon refuses: only that host is kept, with a token it does not know (#4413). */
const REFUSED_QUERY = { hosts: ALFA, refused: ALFA };
const PAIR_AGAIN = /^(Pair again|Parear de novo)$/;
const pairField = (page: Page) =>
  page.getByLabel(/^(New pairing link or token|Novo link de pareamento ou token)$/);
/** The first demo host's own link with a token its daemon does not know. */
const wrongLink = (ids: DemoIds): string =>
  formatPairingLink({ ...ids.alfaPairing, name: "orange-pi", token: "wrong-token" });

export function hostShots(ids: DemoIds): Shot[] {
  return [
    {
      // The host's Health & dependencies section, scrolled into view so its colors can be judged.
      name: "host-saude",
      route: { name: "host", host: ALFA },
      prepare: showSection(/^(Health & dependencies|Saúde e dependências)$/),
    },
    {
      // #1501: the Compare hosts table opened on alfa's page, with the demo's other hosts beside it.
      // #1520: alfa and beta agree and gama differs (Start at boot), so a cell is marked.
      name: "host-comparar",
      route: { name: "host", host: ALFA },
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Mostrar comparação|Show comparison)$/ }).click();
        await page.waitForTimeout(1500);
        await showSection(/^(Compare hosts|Comparar hosts)$/)(page);
      },
    },
    {
      name: "host-manutencao",
      route: { name: "host", host: ALFA },
      prepare: async (page) => {
        await openHostSettings(page);
        await showSection(/^(Maintenance|Manutenção)$/)(page);
      },
    },
    // #4001: the Maintenance panel's other states. The hosts' answers are replaced in the page
    // (`maintenanceScript`): the demo's real daemons read the machine's own database.
    {
      name: "host-manutencao-recusado",
      route: { name: "host", host: ALFA },
      maintenance: { refuseStatus: true },
      prepare: maintenancePanel(),
    },
    {
      name: "host-manutencao-simulado",
      route: { name: "host", host: ALFA },
      maintenance: {},
      prepare: maintenancePanel(async (page) => {
        await page.getByRole("button", { name: SIMULATE }).click();
        await outcomeLine(page).waitFor();
      }),
    },
    {
      // Clean asks first: the confirmation warns that deleted data does not come back.
      name: "host-manutencao-limpar",
      route: { name: "host", host: ALFA },
      maintenance: {},
      prepare: maintenancePanel(async (page) => {
        await page.getByRole("button", { name: CLEAN }).click();
        await page.getByRole("alertdialog").waitFor();
      }),
    },
    {
      // The cleanup is never answered: Clean stays busy.
      name: "host-manutencao-limpando",
      route: { name: "host", host: ALFA },
      maintenance: { holdClean: true },
      prepare: maintenancePanel(async (page) => {
        await page.getByRole("button", { name: CLEAN }).click();
        await page.getByRole("alertdialog").getByRole("button", { name: CLEAN }).click();
        await page
          .getByRole("button", { name: CLEAN })
          .and(page.locator("[aria-busy=true]"))
          .waitFor();
      }),
    },
    {
      name: "host-manutencao-backup",
      route: { name: "host", host: ALFA },
      maintenance: {},
      prepare: maintenancePanel(async (page) => {
        await page.getByRole("button", { name: BACKUP }).click();
        await outcomeLine(page).waitFor();
      }),
    },
    // Phase 29: the clients' screen, the switcher open, Sessões for one client, and Custos by client.
    { name: "clientes", route: { name: "clients" }, clients: {} },
    {
      name: "seletor-de-clientes",
      route: { name: "hub" },
      clients: {},
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Cliente|Client): / }).click();
        await page.waitForTimeout(400);
      },
    },
    { name: "sessoes-do-cliente", route: { name: "hub" }, clients: { selected: "acme" } },
    {
      name: "custos-por-cliente",
      route: { name: "costs" },
      clients: {},
      // The data scope is every host by default (#126), so this is the all-hosts view as it opens.
      prepare: async (page) => {
        await page.waitForTimeout(1500);
      },
    },
    { name: "simples-inicio", route: { name: "hub" }, simple: true },
    {
      name: "simples-tarefa-espera",
      route: { name: "hub" },
      simple: true,
      prepare: async (page) => {
        await page
          .getByRole("button", { name: /Testes do backend/ })
          .first()
          .click();
        // The pointer stays where the click was, over the new screen's button: its hover color
        // is not the one the print (and the contrast check) should see.
        await page.mouse.move(1000, 700);
        await page.waitForTimeout(800);
      },
    },
    {
      name: "simples-tarefa-pronta",
      route: { name: "hub" },
      simple: true,
      prepare: async (page) => {
        await page
          .getByRole("button", { name: /Revisão do PR 128/ })
          .first()
          .click();
        // The pointer stays where the click was, over the new screen's button: its hover color
        // is not the one the print (and the contrast check) should see.
        await page.mouse.move(1000, 700);
        await page.waitForTimeout(800);
      },
    },
    {
      name: "paleta",
      route: { name: "hub" },
      prepare: async (page) => {
        await page.keyboard.press("Control+K");
        await page.waitForTimeout(800);
      },
    },
    {
      // #4052: a query that matches rows (the demo host's name is the same in both languages): the status region counts them out of sight.
      name: "paleta-busca",
      route: { name: "hub" },
      prepare: async (page) => {
        await askPalette(page, "alfa");
        await page.locator("dialog[open]").getByRole("option").first().waitFor();
        await page.waitForTimeout(400);
      },
    },
    {
      // #4052: a query that matches nothing: the line below the input says so and offers the history.
      // It needs the demo to have more than one online project; with one, a Start row would match any text.
      name: "paleta-sem-resultado",
      route: { name: "hub" },
      prepare: async (page) => {
        await askPalette(page, "zzqxw");
        await page.getByText(/^(Nothing matches|Nada corresponde a) /).waitFor();
        await page.waitForTimeout(400);
      },
    },
    {
      // #4052: Enter searches the history: the hits, and "no answer" for the host that is offline.
      name: "paleta-historico",
      route: { name: "hub" },
      prepare: async (page) => {
        await askPalette(page, "revisão do arquivo");
        await page.keyboard.press("Enter");
        await page.locator('dialog[open] [id$="-hits"] button').first().waitFor({ timeout: 8000 });
        await page
          .getByText(/(no answer|sem resposta)$/)
          .first()
          .waitFor();
        // A host that is slow keeps its "searching" line until it answers: the print waits for it to go.
        await page
          .getByText(/(searching|buscando)…$/)
          .first()
          .waitFor({ state: "hidden" });
        await page.waitForTimeout(400);
      },
    },
    // The hard states.
    { name: "host-offline", route: { name: "host", host: "demo-offline" } },
    { name: "host-reconectando", route: { name: "host", host: "demo-slow" } },
    { name: "host-incompativel", route: { name: "host", host: "demo-old" } },
    // #4413: a host whose token the daemon refuses (`?refused=`): the banner's Pair again form, idle, being tried and refused.
    {
      name: "host-nao-autorizado",
      route: { name: "host", host: ALFA },
      query: REFUSED_QUERY,
      prepare: async (page) => {
        await pairField(page).waitFor({ timeout: 15_000 });
        await page.mouse.move(1000, 700);
      },
    },
    {
      // The try is under way: the page's sockets never open, so "Testing…" stays up for the print.
      name: "host-nao-autorizado-testando",
      route: { name: "host", host: ALFA },
      query: REFUSED_QUERY,
      prepare: async (page) => {
        await pairField(page).waitFor({ timeout: 15_000 });
        await page.evaluate(() => {
          window.WebSocket = class extends EventTarget {
            static readonly CONNECTING = 0;
            static readonly OPEN = 1;
            static readonly CLOSING = 2;
            static readonly CLOSED = 3;
            readyState = 0;
            send() {
              // A socket that never opens: nothing to send.
            }
            close() {
              // Nothing was opened, so nothing closes.
            }
          } as unknown as typeof WebSocket;
          // The probe gives up after 8 s: the resizes and the axe run after this step take longer, so the timer is dropped.
          const real = window.setTimeout.bind(window);
          window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) =>
            ms === 8000 ? 0 : real(fn, ms, ...rest)) as typeof window.setTimeout;
        });
        await pairField(page).fill(wrongLink(ids));
        await page.getByRole("button", { name: PAIR_AGAIN }).click();
        await page.getByRole("button", { name: /^(Testing…|Testando…)$/ }).waitFor();
        await page.mouse.move(1000, 700);
      },
    },
    {
      // The daemon refuses the link's token: the error line under the form.
      name: "host-nao-autorizado-recusado",
      route: { name: "host", host: ALFA },
      query: REFUSED_QUERY,
      prepare: async (page) => {
        await pairField(page).waitFor({ timeout: 15_000 });
        await pairField(page).fill(wrongLink(ids));
        await page.getByRole("button", { name: PAIR_AGAIN }).click();
        await page
          .getByRole("alert")
          .filter({ hasText: /^(Token refused|Token recusado):/ })
          .waitFor({ timeout: 15_000 });
        await page.mouse.move(1000, 700);
      },
    },
    {
      // Issue #105: the project page with its session tiles; it fails if no tile shows.
      name: "projeto-blocos",
      route: { name: "project", host: ALFA, projectId: ids.project },
      prepare: async (page) => {
        await page.locator("[data-slot='session-tile']").first().waitFor({ timeout: 15_000 });
      },
    },
    {
      // Issue #669: the Board screen of a host, its projects as cards with their counts.
      name: "board-projetos",
      route: { name: "projects", host: ALFA, focus: "board" },
      prepare: async (page) => {
        await page.locator("[data-slot='board-card']").first().waitFor({ timeout: 15_000 });
      },
    },
    {
      name: "projeto-vazio",
      route: { name: "board", host: ALFA, projectId: ids.emptyProject },
    },
    {
      name: "lista-longa-fim",
      route: { name: "hub" },
      prepare: async (page) => {
        // Every scrolling box to its end: the last row must show.
        await page.evaluate(() => {
          for (const el of document.querySelectorAll<HTMLElement>("*")) {
            if (el.scrollHeight > el.clientHeight + 4) el.scrollTop = el.scrollHeight;
          }
        });
        await page.waitForTimeout(300);
      },
    },
    // #168: the screens shipped on 2026-11-06 and 07, in both themes and languages, with axe and the
    // layout guards (the narrow ones in NARROW_SHOTS).
    // #1052: the onboarding journey as a new person meets it: the first run (no host stored yet) and
    // Add host once a host exists. Both wait for their title, so a print never shows the screen before.
    {
      name: "primeira-execucao",
      route: { name: "add-host" },
      query: { hosts: "none" },
      async prepare(page) {
        await page
          .getByRole("heading", { name: /^(Connect your first host|Conecte seu primeiro host)$/ })
          .waitFor();
      },
    },
    {
      name: "host-novo",
      route: { name: "add-host" },
      async prepare(page) {
        await page.getByRole("heading", { name: /^(Add a host|Adicionar um host)$/ }).waitFor();
      },
    },
    {
      // #3886: Test and add pressed on the empty form: each empty field says what it needs, the first has the focus.
      name: "host-novo-campos",
      route: { name: "add-host" },
      async prepare(page) {
        await page.getByRole("button", { name: SUBMIT }).click();
        await page.getByText(/^(Fill in the name\.|Preencha o nome\.)$/).waitFor();
      },
    },
    {
      // #3886: the first demo host's own link with a wrong token, on the first-run page (no host listed, so the
      // address is not a duplicate): the daemon refuses it and the page says to run `flightdeckd pair` again.
      name: "host-novo-recusado",
      route: { name: "add-host" },
      query: { hosts: "none" },
      async prepare(page) {
        const link = formatPairingLink({
          ...ids.alfaPairing,
          name: "orange-pi",
          token: "wrong-token",
        });
        await page.getByLabel(/^(Pairing link|Link de pareamento)$/).fill(link);
        await page.getByRole("button", { name: SUBMIT }).click();
        await page.getByText(/^(Token refused|Token recusado):/).waitFor({ timeout: 15_000 });
      },
    },
    {
      // #931: New project on the Projects page, open.
      name: "projetos-novo",
      route: { name: "all-projects" },
      async prepare(page) {
        await page.getByRole("button", { name: /^(New project|Novo projeto)$/ }).click();
        // The page shows the switcher's host (#948): one host opens its form, several ask which first.
        await page.getByRole("menu").or(page.getByRole("dialog")).first().waitFor();
      },
    },
    {
      // #1271: New action, the longest Form dialog; narrow, its buttons rest on the sheet's bottom.
      name: "acoes-nova",
      route: {
        name: "actions",
        host: ALFA,
        projectId: ids.knowledgeProject,
        projectName: "design-system",
      },
      async prepare(page) {
        await page
          .getByRole("button", { name: /^(New action|Nova ação)$/ })
          .first()
          .click();
        await page.getByRole("dialog", { name: /^(New action|Nova ação)$/ }).waitFor();
      },
    },
    {
      // #1249: New card on the design-system board with the project's card template picked: the
      // picker and what the template starts the card with (workflow, persona, pin, spec).
      name: "card-novo-modelo",
      route: { name: "board", host: ALFA, projectId: ids.knowledgeProject },
      async prepare(page) {
        await page.getByRole("button", { name: /^(New card|Novo card)$/ }).click();
        const dialog = page.getByRole("dialog", { name: /^(New card|Novo card)$/ });
        await dialog
          .getByLabel(/^(From a template|A partir de um modelo)$/)
          .selectOption({ label: DEMO_CARD_TEMPLATE });
        await dialog.getByText(/^(Starts with|Começa com): /).waitFor();
      },
    },
    {
      // #1244: Merge PR on the card with an open PR asks first: the PR, its checks, how to merge.
      name: "card-merge-pr",
      route: { name: "board", host: ALFA, projectId: ids.project },
      async prepare(page) {
        await page
          .locator(`li[aria-label$="${DEMO_PR_CARD}"]`)
          .getByRole("button", { name: DEMO_PR_CARD, exact: true })
          .click();
        await page.getByRole("button", { name: /^(Merge PR|Fazer merge do PR)$/ }).click();
        await page.getByRole("alertdialog").getByText(DEMO_PR_URL, { exact: true }).waitFor();
      },
    },
    {
      // #76: the project's knowledge panel, scrolled into view on its page. The design-system
      // project has the demo's library (one document of each status), so the print shows the
      // filters, the statuses and the pickers, not the empty panel (#168, round 3).
      name: "projeto-conhecimento",
      route: { name: "project", host: ALFA, projectId: ids.knowledgeProject },
      async prepare(page) {
        const panel = page.getByRole("region", {
          name: /^(Project knowledge|Conhecimento do projeto)$/,
        });
        await panel.waitFor({ timeout: 15_000 });
        await panel.getByText(/^(Design tokens come from one file)$/).waitFor({ timeout: 15_000 });
        await panel.scrollIntoViewIfNeeded();
      },
    },
    {
      // #75: Set up Claude Code's preview on the empty project: what it would add, before anything
      // is written (the preview writes nothing, so the other prints see the same project).
      name: "claude-code-preparar",
      route: { name: "project", host: ALFA, projectId: ids.emptyProject },
      async prepare(page) {
        await page
          .getByRole("button", { name: /^(Set up Claude Code|Configurar o Claude Code)$/ })
          .click();
        await page
          .getByRole("alertdialog")
          .getByRole("button", { name: /^(Apply the setup|Aplicar a configuração)$/ })
          .waitFor({ timeout: 15_000 });
      },
    },
    {
      // #76: a card's pinned documents, scrolled into view on the card's page, with the picker of
      // the project's library (nothing pinned: pinning would change the demo for the next prints).
      name: "card-fixados",
      route: {
        name: "card",
        host: ALFA,
        projectId: ids.knowledgeProject,
        cardId: ids.contractCard,
      },
      async prepare(page) {
        const panel = page.getByRole("region", { name: /^(Pinned documents|Documentos fixados)$/ });
        await panel.waitFor({ timeout: 15_000 });
        await panel.scrollIntoViewIfNeeded();
      },
    },
    {
      // #978: Workflows' "Add from a template", its dialog open.
      name: "workflows-modelos",
      route: {
        name: "workflows",
        host: ALFA,
        projectId: ids.project,
        projectName: ids.projectName,
      },
      async prepare(page) {
        await page
          .getByRole("button", { name: /^(Add from a template|Adicionar de um modelo)$/ })
          .click();
        await page.getByRole("dialog").waitFor();
      },
    },
    {
      // #78: moving a card to Review without a PR asks first, and says what it lacks.
      name: "board-contrato",
      route: { name: "board", host: ALFA, projectId: ids.project },
      async prepare(page) {
        // The open menu hides the rest of the page, its trigger too: the trigger is found hidden.
        const actions = page.getByRole("button", {
          name: /^(Actions for|Ações de) Documentar a API pública$/,
          includeHidden: true,
        });
        await actions.click();
        const menuId = await actions.getAttribute("aria-controls", { timeout: 5000 });
        await page
          .getByRole("menuitem", { name: /^(Move to|Mover para) .*(eview|evisão)/ })
          .click();
        await page.getByRole("alertdialog").or(page.getByRole("dialog")).first().waitFor();
        // #1005: when the confirm shows, the card's actions menu is still on its way out (closed,
        // its exit animation running, gone some 50 ms later). The print turns animations off,
        // which drew that closing menu whole under the confirm: the print waits until it is gone.
        // A menu that stays only shows in the print; it does not end the job.
        if (menuId) {
          await page
            .locator(`[id="${menuId}"]`)
            .waitFor({ state: "detached", timeout: 5000 })
            .catch(() => undefined);
        }
      },
    },
    {
      // #961: the session's permission mode chip, its menu open.
      name: "sessao-modo",
      route: { name: "session", host: ALFA, id: ids.idleSession },
      async prepare(page) {
        await page.getByRole("button", { name: /^(Permission mode|Modo de permissão): / }).click();
        await page.getByRole("menu").waitFor();
      },
    },
    // #994: on a session page a toast sits above the message box, never on Send or the mode chip.
    {
      name: "sessao-aviso",
      route: { name: "session", host: ALFA, id: ids.idleSession },
      prepare: showToast,
    },
    {
      name: "erro",
      route: { name: "reader", target: { hostId: ALFA, claudeSessionId: "nao-existe" } },
    },
  ];
}
