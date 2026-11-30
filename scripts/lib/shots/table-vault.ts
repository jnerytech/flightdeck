/** Part of the print table (scripts/demo-shots.ts): the Vault's secrets (#5314). */
import type { Shot } from "./shot.ts";

/** Opens one of the vault's tabs and waits for its panel to settle. */
function vaultTab(name: string | RegExp): NonNullable<Shot["prepare"]> {
  return async (page) => {
    await page.getByRole("tab", { name }).click();
    await page.getByRole("tabpanel").waitFor();
  };
}

export function vaultShots(): Shot[] {
  return [
    // #3602: the vault's views. The seeded list has no values (the web build keeps them in memory).
    { name: "cofre-segredos", route: { name: "vault" }, secrets: true },
    // No secret stored: the empty state with its action.
    { name: "cofre-vazio", route: { name: "vault" } },
    {
      name: "cofre-novo",
      route: { name: "vault" },
      secrets: true,
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(New secret|Novo segredo)$/ }).click();
        await page.getByRole("textbox").first().waitFor();
      },
    },
    {
      // The typed confirmation, its word field empty and the Reveal button off.
      name: "cofre-revelar",
      route: { name: "vault" },
      secrets: true,
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Reveal|Revelar) github-deploy$/ }).click();
        await page.getByRole("alertdialog").waitFor();
      },
    },
    {
      // #3944: a value to copy. The seeded list has none (the web build keeps values in memory), so the
      // print stores one, then copies it; the toast says "Copied". The clipboard is the page's to write.
      name: "cofre-copiar",
      route: { name: "vault" },
      prepare: async (page) => {
        const context = page.context();
        await context.grantPermissions(["clipboard-read", "clipboard-write"]);
        try {
          await page.getByRole("button", { name: /^(New secret|Novo segredo)$/ }).click();
          await page.getByLabel(/^(Name|Nome)$/).fill("demo-token");
          await page.getByLabel(/^(Value|Valor)$/).fill("demo-not-a-real-token");
          await page.getByRole("button", { name: /^(Save|Guardar)$/ }).click();
          await page.getByRole("button", { name: /^(Copy|Copiar) demo-token$/ }).click();
          await page.getByText(/^(Copied|Copiado)$/).waitFor();
          // timing: sonner's enter animation (400 ms) ends before the shot.
          await page.waitForTimeout(500);
        } finally {
          // The permission was for the copy: the context's later prints do not keep it.
          await context.clearPermissions();
        }
      },
    },
    {
      // #3944: Edit opens the secret's name, description, tags and hosts.
      name: "cofre-editar",
      route: { name: "vault" },
      secrets: true,
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Edit|Editar) github-deploy$/ }).click();
        await page.getByLabel(/^(Name|Nome)$/).waitFor();
      },
    },
    {
      // #3944: the Rules editor of a secret, with its first rule empty.
      name: "cofre-regras",
      route: { name: "vault" },
      secrets: true,
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Rules of|Regras de) github-deploy$/ }).click();
        await page.getByRole("heading", { name: /^(Rules of|Regras de) github-deploy$/ }).waitFor();
      },
    },
    {
      // #3944: Remove asks for the secret's name, typed, and the button stays off until it matches.
      name: "cofre-remover",
      route: { name: "vault" },
      secrets: true,
      prepare: async (page) => {
        await page.getByRole("button", { name: /^(Remove|Remover) github-deploy$/ }).click();
        await page.getByRole("alertdialog").waitFor();
      },
    },
    {
      name: "cofre-uso",
      route: { name: "vault" },
      secrets: true,
      vaultUsage: true,
      prepare: vaultTab(/^(Usage|Uso)$/),
    },
    { name: "cofre-backup", route: { name: "vault" }, prepare: vaultTab("Backup") },
    {
      name: "cofre-relatorio",
      route: { name: "vault" },
      prepare: vaultTab(/^(Report|Relatório)$/),
    },
  ];
}
