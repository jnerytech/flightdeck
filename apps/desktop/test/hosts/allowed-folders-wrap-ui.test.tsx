import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { AllowedFolders } = await import("../../src/features/hosts/allowed-folders.tsx");

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const LONG = `/srv/${"deep-directory-name/".repeat(8)}api`;

describe.each(["en", "pt-BR"] as const)(
  "allowed-folders-wrap-ui: a long folder path breaks inside the list (#5311, %s)",
  (language) => {
    test("each allowed folder has a break class", () => {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
      const host = {
        id: "h",
        name: "alfa",
        url: "ws://10.0.0.2:1/v1/ws",
        status: "online",
        sessions: [],
        info: { allowedRoots: [LONG] },
      } as never;
      render(
        <TContext.Provider value={translator(language)}>
          <AllowedFolders store={store} host={host} />
        </TContext.Provider>,
      );
      const item = [...document.querySelectorAll("li")].find((li) => li.textContent === LONG);
      expect({
        shown: item !== undefined,
        breaks: /\b(?:wrap-anywhere|break-all)\b/.test(item?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });
  },
);
