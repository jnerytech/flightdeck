import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { loadSchedule, saveSchedule } from "../../src/features/backup/backup-schedule.ts";
import { formatDateTime } from "../../src/i18n/format.ts";
import { registerDom } from "../dom.ts";
import { memoryPlatform, waitFor } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { BackupSchedulePanel } = await import("../../src/features/backup/backup-schedule-panel.tsx");

setDefaultTimeout(30_000);
/**
 * Issue #1264: Settings > Backup schedule. Off, daily or weekly; a folder from the dialog; how many
 * files to keep; the passphrase asked once per start and held in memory; a run that was owed and did
 * not go says why.
 */
afterEach(cleanup);

const PASS = "correct horse battery";

function open(
  options: {
    desktop?: boolean;
    language?: string;
    failWrite?: boolean;
    /** The folder dialog itself fails (the shell refuses to open it). */
    failPick?: boolean;
    /** A schedule saved before the app starts, as an earlier run left it. */
    saved?: Partial<ReturnType<typeof loadSchedule>>;
  } = {},
) {
  const { platform } = memoryPlatform(false, options.language ?? "en");
  if (options.saved)
    saveSchedule(platform.storage, { ...loadSchedule(platform.storage), ...options.saved });
  const files = new Map<string, string>();
  if (options.desktop !== false) {
    platform.backupFolder = {
      pick: async () => {
        if (options.failPick) throw new Error("no dialog");
        return "/backups";
      },
      current: async () => "/backups",
      write: async (name, text) => {
        if (options.failWrite) throw new Error("disk full");
        files.set(name, text);
      },
      list: async () => [...files.keys()],
      remove: async (name) => {
        files.delete(name);
      },
    };
  }
  const store = new AppStore(platform, { baseDelayMs: 600_000, vaultWorkFactor: 4 });
  store.i18n.start();
  render(
    <TContext.Provider value={store.i18n.t}>
      <BackupSchedulePanel store={store} />
    </TContext.Provider>,
  );
  return { platform, store, files };
}

const field = (label: string) => screen.queryByLabelText(label) as HTMLInputElement | null;
async function type(label: string, value: string) {
  const input = field(label);
  if (input) await act(async () => fireEvent.change(input, { target: { value } }));
  return input !== null;
}
async function click(name: string) {
  const button = screen.queryByRole("button", { name }) ?? screen.queryByLabelText(name);
  if (button) await act(async () => fireEvent.click(button));
  return button !== null;
}
const shown = (text: string) => screen.queryByText(text, { exact: false }) !== null;
const said = (text: string) =>
  screen.queryAllByRole("status").some((box) => (box.textContent ?? "").includes(text)) ||
  screen.queryAllByRole("alert").some((box) => (box.textContent ?? "").includes(text));

describe("backup-schedule-ui: Settings > Backup schedule (#1264)", () => {
  test("the web build shows nothing: a browser cannot write to a folder", () => {
    open({ desktop: false });
    expect([shown("Scheduled backups"), shown("Choose folder")]).toEqual([false, false]);
  });

  test("it starts off, with no folder and five files to keep", () => {
    open();
    expect([
      shown("Scheduled backups"),
      (field("Off") as HTMLInputElement | null)?.checked,
      shown("No folder chosen"),
      field("Files to keep")?.value,
    ]).toEqual([true, true, true, "5"]);
  });

  test("choosing a folder shows it and saves it; the cadence and the number to keep are saved", async () => {
    const { platform } = open();
    await click("Choose folder");
    await click("Every week");
    await type("Files to keep", "3");
    const saved = loadSchedule(platform.storage);
    expect([shown("/backups"), saved.cadence, saved.folder, saved.keep]).toEqual([
      true,
      "weekly",
      "/backups",
      3,
    ]);
  });

  test("a schedule that is on with no passphrase says the backup is waiting, and asks for it", async () => {
    open();
    await click("Choose folder");
    await click("Every day");
    expect([said("passphrase"), field("Passphrase for this session") !== null]).toEqual([
      true,
      true,
    ]);
  });

  // The print of #1328 met axe's target-size: a bare radio is under 24 px, and three stacked ones
  // leave no room around them. Each is a 24 px target, like the other radios of the app.
  test("each cadence radio is a target of at least 24 px", () => {
    open();
    const radios = ["Off", "Every day", "Every week"].map(
      (name) => screen.queryByRole("radio", { name }) as HTMLInputElement | null,
    );
    expect(radios.map((radio) => radio?.className.split(" ").includes("hit-control"))).toEqual([
      true,
      true,
      true,
    ]);
  });

  // The print of #1328 showed "Type it below" under the passphrase field: the notice comes first.
  test("the notice of a waiting backup comes before the passphrase field it points to", async () => {
    open();
    await click("Choose folder");
    await click("Every day");
    const notice = screen.queryByText(
      "A backup is due, but it waits for the passphrase. Type it below.",
    );
    const input = field("Passphrase for this session");
    expect(
      notice !== null &&
        input !== null &&
        (notice.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
  });

  test("a short passphrase is not accepted; a good one runs the backup, then the field goes away", async () => {
    const { files, platform, store } = open();
    await click("Choose folder");
    await click("Every day");
    await type("Passphrase for this session", "short");
    await click("Set passphrase");
    const shortKept = store.backupScheduler.hasPassphrase;
    await type("Passphrase for this session", PASS);
    await click("Set passphrase");
    await waitFor(() => files.size === 1 || undefined, "the backup file").catch(() => null);
    expect([
      shortKept,
      files.size,
      field("Passphrase for this session"),
      shown("Passphrase set"),
      shown("Last backup:"),
      loadSchedule(platform.storage).lastRunAt !== null,
    ]).toEqual([false, 1, null, true, true, true]);
  });

  // #1329: an invalid number snapped back to the saved one on blur, and nothing said why. Now the
  // field keeps what was typed and says, tied to it, what it takes and how many files are still kept.
  test("a number to keep that is not valid says why and what is still kept, after the field is left too; a valid one clears it", async () => {
    const { platform } = open();
    const input = field("Files to keep") as HTMLInputElement;
    const error = "Type a whole number from 1. The saved number (5) stays.";
    const says = () => {
      const line = screen.queryByText(error);
      return (
        line !== null &&
        input.getAttribute("aria-invalid") === "true" &&
        (input.getAttribute("aria-describedby") ?? "").split(" ").includes(line.id)
      );
    };
    await type("Files to keep", "0");
    await act(async () => fireEvent.blur(input));
    const afterZero = [says(), input.value, loadSchedule(platform.storage).keep];
    await type("Files to keep", "2.5");
    const afterFraction = says();
    await type("Files to keep", "3");
    const afterThree = [
      screen.queryByText(error) === null,
      input.hasAttribute("aria-invalid"),
      loadSchedule(platform.storage).keep,
    ];
    // What the number field takes as a whole number is saved and clears the message: one rule for both.
    await type("Files to keep", "2.0");
    expect([
      ...afterZero,
      afterFraction,
      ...afterThree,
      input.hasAttribute("aria-invalid"),
      loadSchedule(platform.storage).keep,
    ]).toEqual([true, "0", 5, true, true, false, 3, false, 2]);
  });

  test("a write that fails is shown, not hidden", async () => {
    open({ failWrite: true });
    await click("Choose folder");
    await click("Every day");
    await type("Passphrase for this session", PASS);
    await click("Set passphrase");
    expect(said("could not be saved")).toBe(true);
  });

  // #4000: the button said "Use it", a name that means nothing in a list of buttons; and a schedule
  // that is on said when it last ran, never when it runs next or why it cannot.
  test.each([
    ["en", "Set passphrase"],
    ["pt-BR", "Definir frase-senha"],
  ])("the passphrase form's button is named by what it does (%s)", async (language, name) => {
    open({ language });
    await click(language === "en" ? "Choose folder" : "Escolher pasta");
    await click(language === "en" ? "Every day" : "Todo dia");
    expect(screen.queryByRole("button", { name })).not.toBeNull();
  });

  test("a schedule that is on says when the next backup is due, from the last run and the cadence", async () => {
    const last = Date.now() - 3 * 3_600_000;
    const { store } = open({ saved: { cadence: "daily", folder: "/backups", lastRunAt: last } });
    await click("Choose folder");
    await type("Passphrase for this session", PASS);
    await click("Set passphrase");
    await waitFor(() => store.backupScheduler.hasPassphrase || undefined, "the passphrase");
    const due = formatDateTime(new Date(last + 24 * 3_600_000).toISOString(), "en");
    expect(shown(`Next backup: ${due}`)).toBe(true);
  });

  test("a schedule that cannot run says what it waits for, not a time", async () => {
    open({ saved: { cadence: "daily", lastRunAt: Date.now() - 3_600_000 } });
    const noFolder = shown("Next backup: waiting for a folder.");
    await click("Choose folder");
    expect([noFolder, shown("Next backup: waiting for the passphrase.")]).toEqual([true, true]);
  });

  // The scheduler falls back to the folder in a build with no Google client: so does the line.
  test("a saved Drive target in a build without Google is read as the folder it runs in", () => {
    open({ saved: { cadence: "daily", target: "drive", lastRunAt: Date.now() - 3_600_000 } });
    expect([shown("Next backup: waiting for a folder."), shown("sign in to Google Drive")]).toEqual(
      [true, false],
    );
  });

  test("a schedule that is off shows no next-backup line", () => {
    open();
    expect(shown("Next backup")).toBe(false);
  });

  test("the next-backup line is in pt-BR too", async () => {
    open({ language: "pt-BR", saved: { cadence: "weekly", lastRunAt: Date.now() - 3_600_000 } });
    await click("Escolher pasta");
    expect(shown("Próximo backup: aguardando a frase-senha.")).toBe(true);
  });

  test("the texts are in pt-BR too", () => {
    open({ language: "pt-BR" });
    expect([shown("Backups agendados"), shown("Escolher pasta")]).toEqual([true, true]);
  });

  test("in pt-BR an invalid number to keep says why too (#1329)", async () => {
    open({ language: "pt-BR" });
    await type("Arquivos a manter", "0");
    expect(
      shown("Digite um número inteiro a partir de 1. O número salvo (5) continua valendo."),
    ).toBe(true);
  });

  // #4735: the busy guard swallows a rejection, so a failed dialog came back with no word.
  test.each([
    ["en", "Choose folder", "folder dialog could not open"],
    ["pt-BR", "Escolher pasta", "janela de pastas"],
  ])(
    "a folder dialog that fails says so, and a later pick clears it (%s)",
    async (language, button, words) => {
      const { platform } = open({ failPick: true, language });
      await click(button);
      const alert = await settleMaybe(() =>
        screen.queryAllByRole("alert").some((box) => (box.textContent ?? "").includes(words)),
      );
      expect(alert).toBe(true);
      if (platform.backupFolder) platform.backupFolder.pick = async () => "/elsewhere";
      await click(button);
      const cleared = await settleMaybe(() => screen.queryAllByRole("alert").length === 0);
      expect(cleared).toBe(true);
    },
  );
});
