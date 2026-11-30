/**
 * Part of the print table (scripts/demo-shots.ts): Settings > Connections, the SSH destinos (#5314).
 */
import type { Page } from "playwright-core";
import { type Shot, toastSettled } from "./shot.ts";

/** Connections, once its destinos are in the list. */
async function listed(page: Page): Promise<void> {
  await page.getByRole("list", { name: /^(Destinations|Destinos)$/ }).waitFor();
}

/** #4335: Connections with one fake destino's row, and the step that follows its button (`verb` is the button's label). */
function targetRow(
  verb: "Connect" | "Edit" | "Remove",
  name: string,
  then: NonNullable<Shot["prepare"]>,
): NonNullable<Shot["prepare"]> {
  const labels = { Connect: "Conectar", Edit: "Editar", Remove: "Remover" };
  return async (page) => {
    await listed(page);
    await page
      .getByRole("button", { name: new RegExp(`^(${verb}|${labels[verb]}) ${name}$`) })
      .click();
    await then(page);
  };
}

/** The form of a destino that is open, once the button that saves it shows. */
const formOpen = async (page: Page): Promise<void> => {
  await page.getByRole("button", { name: /^(Save destination|Salvar destino)$/ }).waitFor();
};

/** The destino's form with its authentication changed to `auth`: the field that follows shows. */
const authAs =
  (auth: "key-file" | "vault-key", field: RegExp): NonNullable<Shot["prepare"]> =>
  async (page) => {
    await formOpen(page);
    await page.getByLabel(/^(Authentication|Autenticação)$/).selectOption(auth);
    await page.getByLabel(field).first().waitFor();
  };

/** The form's "Test connection" pressed, and the line that tells how it went. */
const testShown =
  (line: RegExp): NonNullable<Shot["prepare"]> =>
  async (page) => {
    await formOpen(page);
    await page.getByRole("button", { name: /^(Test connection|Testar conexão)$/ }).click();
    await page.getByText(line).waitFor();
  };

/** The server key dialog a connection stops at. */
const keyDialog: NonNullable<Shot["prepare"]> = async (page) => {
  await page.getByRole("alertdialog").waitFor();
};

const KEY_ONE = "SHA256:printkeyone";

export function sshShots(): Shot[] {
  return [
    // #3943: SSH Connections. The hosts' answers are replaced in the page (`sshScript`): the demo's real
    // daemons would show the machine's own ssh config and never ask for a password.
    {
      name: "ssh-destinos",
      route: { name: "connections" },
      ssh: true,
      prepare: listed,
    },
    {
      name: "ssh-novo",
      route: { name: "connections" },
      ssh: true,
      prepare: async (page) => {
        await listed(page);
        await page.getByRole("button", { name: /^(New destination|Novo destino)$/ }).click();
        await page.getByRole("button", { name: /^(Save destination|Salvar destino)$/ }).waitFor();
      },
    },
    {
      name: "ssh-importar",
      route: { name: "connections" },
      ssh: true,
      prepare: async (page) => {
        await listed(page);
        await page
          .getByRole("button", { name: /^(Import from SSH config|Importar do SSH config)$/ })
          .click();
        await page.getByRole("checkbox", { name: "lab-box" }).waitFor();
      },
    },
    {
      name: "ssh-askpass",
      route: { name: "connections" },
      ssh: true,
      askpass: true,
      prepare: async (page) => {
        // The open dialog hides the list from the accessibility tree: its rows are found by their text.
        await page.getByText("docs-site", { exact: true }).waitFor();
        await page.getByRole("alertdialog").waitFor();
      },
    },
    // #4335: the form's variants, its test result, the server key dialogs and the two confirms. The demo's
    // hosts do not keep the fake destinos, so the commands that name one are answered in the page.
    {
      name: "ssh-editar",
      route: { name: "connections" },
      ssh: true,
      prepare: targetRow("Edit", "build-server", async (page) => {
        await page
          .getByRole("button", { name: /^(Forget server key|Esquecer chave do servidor)$/ })
          .waitFor();
      }),
    },
    {
      name: "ssh-editar-arquivo",
      route: { name: "connections" },
      ssh: true,
      prepare: targetRow(
        "Edit",
        "staging",
        authAs("key-file", /^(Key file path|Arquivo de chave)/),
      ),
    },
    {
      name: "ssh-editar-cofre",
      route: { name: "connections" },
      ssh: true,
      secrets: true,
      prepare: targetRow("Edit", "staging", authAs("vault-key", /^(Vault key|Chave do cofre)/)),
    },
    {
      name: "ssh-teste-ok",
      route: { name: "connections" },
      ssh: true,
      sshReplies: { "ssh.test": { ok: true, error: null } },
      prepare: targetRow("Edit", "build-server", testShown(/^(Connection ok\.|Conexão ok\.)$/)),
    },
    {
      name: "ssh-teste-falhou",
      route: { name: "connections" },
      ssh: true,
      sshReplies: {
        "ssh.test": { ok: false, error: "authentication refused", reason: "ssh_test_auth" },
      },
      prepare: targetRow(
        "Edit",
        "build-server",
        testShown(/^(The server refused the authentication|O servidor recusou a autenticação)/),
      ),
    },
    {
      name: "ssh-chave-nova",
      route: { name: "connections" },
      ssh: true,
      sshReplies: {
        "ssh.hostkey.check": { status: "unknown", fingerprint: "SHA256:printkeynew", pinned: null },
      },
      prepare: targetRow("Connect", "docs-site", keyDialog),
    },
    {
      name: "ssh-chave-mudou",
      route: { name: "connections" },
      ssh: true,
      sshReplies: {
        "ssh.hostkey.check": {
          status: "changed",
          fingerprint: "SHA256:printkeytwo",
          pinned: KEY_ONE,
        },
      },
      prepare: targetRow("Connect", "build-server", keyDialog),
    },
    {
      name: "ssh-remover",
      route: { name: "connections" },
      ssh: true,
      prepare: targetRow("Remove", "staging", keyDialog),
    },
    {
      name: "ssh-agente",
      route: { name: "connections" },
      ssh: true,
      prepare: async (page) => {
        await listed(page);
        await page.getByRole("button", { name: /^(New destination|Novo destino)$/ }).click();
        await formOpen(page);
        // The forwarding sits under the advanced options once the form folds them (#4333).
        const fold = page.getByText(/^(Advanced options|Opções avançadas)$/);
        if ((await fold.count()) > 0) await fold.click();
        await page.getByText(/^(Forward the agent|Encaminhar o agente)/).click();
        await page.getByRole("alertdialog").waitFor();
      },
    },
    // #4335: the list's own states. The first two keep the fake destinos; the others are the page's answers
    // changed (`wire`), so they cannot share the socket rewriter that fakes the destinos.
    {
      name: "ssh-sem-resultado",
      route: { name: "connections" },
      ssh: true,
      prepare: async (page) => {
        await listed(page);
        await page.getByLabel(/^(Search destination|Buscar destino)$/).fill("no-such-destination");
        await page
          .getByText(
            /^(No destination matches the filters\.|Nenhum destino corresponde aos filtros\.)$/,
          )
          .waitFor();
      },
    },
    {
      name: "ssh-importar-vazio",
      route: { name: "connections" },
      ssh: true,
      sshReplies: { "ssh.import.preview": { entries: [] } },
      prepare: async (page) => {
        await listed(page);
        await page
          .getByRole("button", { name: /^(Import from SSH config|Importar do SSH config)$/ })
          .click();
        await page.getByText(/^(Nothing to import\.|Nada para importar\.)$/).waitFor();
      },
    },
    {
      name: "ssh-sem-host",
      route: { name: "connections" },
      wire: [{ command: "host.info", without: { features: ["ssh"] } }],
      prepare: async (page) => {
        await page
          .getByText(/^(No connected host supports SSH|Nenhum host conectado oferece SSH)/)
          .waitFor({ timeout: 15_000 });
      },
    },
    {
      name: "ssh-lista-falhou",
      route: { name: "connections" },
      wire: [{ command: "ssh.list", refuse: "The destinations could not be read." }],
      prepare: async (page) => {
        await page
          .getByRole("button", { name: /^(Try again|Tentar de novo)$/ })
          .waitFor({ timeout: 15_000 });
        await toastSettled(page);
      },
    },
    {
      // The list is never heard: the page stays on its loading line.
      name: "ssh-lista-carregando",
      route: { name: "connections" },
      wire: [{ command: "ssh.list", hold: true }],
      prepare: async (page) => {
        await page
          .getByText(/^(Loading the destinations…|Carregando os destinos…)$/)
          .waitFor({ timeout: 15_000 });
      },
    },
  ];
}
