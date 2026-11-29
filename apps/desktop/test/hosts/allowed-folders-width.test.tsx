import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { AllowedFolders } = await import("../../src/features/hosts/allowed-folders.tsx");

afterEach(cleanup);

const FIELD = { en: "Folder to allow", "pt-BR": "Pasta a permitir" } as const;

describe.each(["en", "pt-BR"] as const)(
  "allowed folders: the folder field at 360 px (%s, #4967)",
  (lang) => {
    // happy-dom has no layout: the rule is read from the classes and the stylesheet (as the other wrap tests do).
    test("it is 20 rem wide when there is room and never wider than its row", () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      const host = {
        id: "h",
        name: "alfa",
        url: "ws://10.0.0.2:1/v1/ws",
        status: "online",
        sessions: [],
      } as never;
      render(
        <TContext.Provider value={translator(lang)}>
          <AllowedFolders store={store} host={host} />
        </TContext.Provider>,
      );
      const classes = screen.getByRole("textbox", { name: FIELD[lang] }).className.split(" ");
      const css = readStyles(join(import.meta.dir, "../../src/styles.css"));
      const at = css.indexOf("@utility field-folder");
      const rule = at < 0 ? "" : css.slice(at, css.indexOf("\n}", at));
      expect({
        named: classes.includes("field-folder"),
        capped: /max-width:\s*100%/.test(rule),
        width: /(?<![-\w])width:\s*20rem/.test(rule),
      }).toEqual({ named: true, capped: true, width: true });
    });
  },
);
