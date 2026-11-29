import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { createBackup } from "../../src/features/backup/backup-bundle.ts";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { BackupAllPanel } = await import("../../src/features/backup/backup-all-panel.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * A host name with no space in it runs past the panel on a 360 px window, as a conflict entry or a
 * file name did before (#2655). happy-dom has no layout, so the test reads the classes that let it break.
 */
const PASS = "correct horse battery";
const LONG = `workstation-${"very-long-host-name-".repeat(5)}end`;
const BREAKS = /\b(?:break-words|wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;

async function backupText(): Promise<string> {
  const { platform } = memoryPlatform(false, "en");
  platform.storage.setItem(
    "flightdeck.hosts",
    JSON.stringify([{ id: "h1", name: LONG, url: "ws://10.0.0.1:7777" }]),
  );
  await platform.secrets.set("h1", "host-token-ONE");
  return createBackup(platform, PASS, PASS, { workFactor: 4 });
}

describe.each([
  ["en", "File passphrase", "Read backup", "New hosts"],
  ["pt-BR", "Frase-senha do arquivo", "Ler backup", "Hosts novos"],
] as const)("backup-long-text (%s)", (lang, passLabel, readLabel, listLabel) => {
  test("the new hosts of a preview let a long name break", async () => {
    const text = await backupText();
    const { platform } = memoryPlatform(false, lang);
    // The fixture is the web platform, which has no file dialog; this test stands in for the desktop.
    platform.vault.canPick = true;
    platform.vault.pickFile = async () => ({ path: "backup.fdbackup", text });
    const store = new AppStore(platform, { baseDelayMs: 600_000, vaultWorkFactor: 4 });
    store.i18n.start();
    render(
      <TContext.Provider value={store.i18n.t}>
        <BackupAllPanel store={store} />
      </TContext.Provider>,
    );
    const input = screen.getByLabelText(passLabel) as HTMLInputElement;
    await act(async () => fireEvent.change(input, { target: { value: PASS } }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: readLabel })));
    const listed = await settleMaybe(
      () => screen.queryByRole("list", { name: listLabel }) !== null,
      3000,
    );
    const item = screen.queryByRole("list", { name: listLabel })?.querySelector("li");
    expect({
      listed,
      named: item?.textContent?.includes(LONG) === true,
      breaks: BREAKS.test(item?.getAttribute("class") ?? ""),
    }).toEqual({ listed: true, named: true, breaks: true });
  });
});
