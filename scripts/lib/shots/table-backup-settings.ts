/** Part of the print table (scripts/demo-shots.ts): Settings > Backup, the schedule and the export and import of a backup (#5314). */
import type { Page } from "playwright-core";
import { backedUpThenEdited, fillExport, KEEP, RESTORE, readBackup } from "./backup-steps.ts";
import { failFolderWrites } from "./folder-fail.ts";
import { keepSaves } from "./save-file.ts";
import { type Shot, showSection } from "./shot.ts";

const FOLDER_KEY = "flightdeck.demoBackupFolder";
const EVERY_DAY = /^(Every day|Todo dia)$/;
const CHOOSE_FOLDER = /^(Choose folder|Escolher pasta)$/;
const SCHEDULE = /^(Scheduled backups|Backups agendados)$/;

/** Settings > Backup > Scheduled backups: the session's passphrase typed and set, so a due run goes (#4001). */
async function setSchedulePassphrase(page: Page): Promise<void> {
  await page
    .getByLabel(/^(Passphrase for this session|Frase-senha desta sessão)$/)
    .fill("a long enough passphrase");
  await page.getByRole("button", { name: /^(Set passphrase|Definir frase-senha)$/ }).click();
}

export function backupSettingsShots(): Shot[] {
  return [
    {
      // #1328: Settings > Backup schedule, with the demo's folder (#1309): every day, the folder
      // chosen, and the run that is due waiting for the passphrase. The web build has no folder.
      name: "configuracoes-backup-agenda",
      route: { name: "settings", section: "backup" },
      query: { backupFolder: "demo" },
      prepare: async (page) => {
        await page.getByRole("radio", { name: /^(Every day|Todo dia)$/ }).check();
        await page.getByRole("button", { name: /^(Choose folder|Escolher pasta)$/ }).click();
        await page.getByText("/demo/backups").first().waitFor();
        await showSection(/^(Scheduled backups|Backups agendados)$/)(page);
      },
    },
    {
      // #4001: the schedule on, the folder chosen and the passphrase set: the due run goes, and the
      // panel shows the passphrase line, the last backup and the next one.
      name: "configuracoes-agenda-feito",
      route: { name: "settings", section: "backup" },
      query: { backupFolder: "demo" },
      prepare: async (page) => {
        await page.getByRole("radio", { name: EVERY_DAY }).check();
        await page.getByRole("button", { name: CHOOSE_FOLDER }).click();
        await page.getByText("/demo/backups").first().waitFor();
        await setSchedulePassphrase(page);
        // The run encrypts with the default scrypt cost, slow on a CI runner.
        await page.getByText(/^(Last backup|Último backup):/).waitFor({ timeout: 60_000 });
        await showSection(SCHEDULE)(page);
      },
    },
    {
      // #4001: the schedule on with no folder chosen: the notice that a backup is due and has nowhere to go.
      name: "configuracoes-agenda-sem-pasta",
      route: { name: "settings", section: "backup" },
      query: { backupFolder: "demo" },
      prepare: async (page) => {
        await page.getByRole("radio", { name: EVERY_DAY }).check();
        await page
          .getByText(/^(A backup is due, but no folder|Há um backup a fazer, mas nenhuma pasta)/)
          .waitFor();
        await showSection(SCHEDULE)(page);
      },
    },
    {
      // #4001: the folder refuses the write (`failFolderWrites`): the notice that the last backup was not saved.
      name: "configuracoes-agenda-falhou",
      route: { name: "settings", section: "backup" },
      query: { backupFolder: "demo" },
      prepare: async (page) => {
        await page.getByRole("radio", { name: EVERY_DAY }).check();
        await page.getByRole("button", { name: CHOOSE_FOLDER }).click();
        await page.getByText("/demo/backups").first().waitFor();
        await page.evaluate(
          `(${failFolderWrites.toString()})(window, ${JSON.stringify(FOLDER_KEY)})`,
        );
        await setSchedulePassphrase(page);
        await page
          .getByText(/^(The last backup could not be saved|O último backup não pôde ser salvo)/)
          .waitFor({ timeout: 60_000 });
        await showSection(SCHEDULE)(page);
      },
    },
    {
      // #4001: Back up everything, the passphrase typed and repeated, so Back up now is on.
      name: "configuracoes-backup-exportar",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await fillExport(page);
        await showSection(/^(Back up everything|Backup de tudo)$/)(page);
      },
    },
    {
      // #4001: the same form after Back up now: the page keeps the file the save dialog would take
      // (`keepSaves`), and the panel says the backup was saved.
      name: "configuracoes-backup-salvo",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await page.evaluate(`(${keepSaves.toString()})(window)`);
        await fillExport(page);
        await page.getByRole("button", { name: /^(Back up now|Fazer backup agora)$/ }).click();
        await page.getByText(/^(Backup saved|Backup salvo)/).waitFor();
        await showSection(/^(Back up everything|Backup de tudo)$/)(page);
      },
    },
    {
      // #4001: Restore a backup after Read backup: what is new here, what differs, Keep chosen.
      name: "configuracoes-backup-ler",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await backedUpThenEdited(page);
        await readBackup(page);
        await page.getByRole("radio", { name: KEEP }).waitFor();
        await showSection(/^(Restore a backup|Restaurar um backup)$/)(page);
      },
    },
    {
      // #4001: Replace chosen and Restore pressed: the dialog that says what is lost.
      name: "configuracoes-backup-substituir",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await backedUpThenEdited(page);
        await readBackup(page);
        await page
          .getByRole("radio", { name: /^(Replace with the backup|Substituir pelo backup)$/ })
          .check();
        await page.getByRole("button", { name: RESTORE }).click();
        await page.getByRole("button", { name: /^(Replace|Substituir)$/ }).waitFor();
      },
    },
    {
      // #4001: Keep chosen and Restore pressed: the line with what came back and what was kept.
      name: "configuracoes-backup-restaurado",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await backedUpThenEdited(page);
        await readBackup(page);
        await page.getByRole("button", { name: RESTORE }).click();
        await page.getByText(/^(Restored|Restaurado):/).waitFor();
        await showSection(/^(Restore a backup|Restaurar um backup)$/)(page);
      },
    },
    {
      // #4001: a wrong passphrase: the error line, and nothing read.
      name: "configuracoes-backup-ler-erro",
      route: { name: "settings", section: "backup" },
      prepare: async (page) => {
        await backedUpThenEdited(page);
        await readBackup(page, "not the passphrase at all");
        await page
          .getByText(/^(The file could not be read|Não foi possível ler o arquivo)/)
          .waitFor();
        await showSection(/^(Restore a backup|Restaurar um backup)$/)(page);
      },
    },
  ];
}
