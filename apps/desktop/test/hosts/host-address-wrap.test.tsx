import { afterEach, describe, expect, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { HostVersionLine } = await import("../../src/features/hosts/host-version.tsx");

afterEach(cleanup);

const ADDRESS = `ws://${"build-server-".repeat(8)}eu-west.example.internal:7878/v1/ws`;

for (const lang of ["en", "pt-BR"] as const) {
  describe(`the host page's address line (${lang}, #4764)`, () => {
    // happy-dom has no layout: the rule is read from the classes (as the other wrap tests do).
    test("a long address breaks anywhere, with and without the daemon's version", () => {
      const t = translator(lang);
      const wraps = (daemon: string | null) => {
        const { container, unmount } = render(
          <HostVersionLine url={ADDRESS} daemon={daemon} app="0.37.0" t={t} />,
        );
        const holder = Array.from(container.querySelectorAll("span")).find(
          (el) => el.textContent === ADDRESS,
        );
        const result = holder?.className.includes("wrap-anywhere") ?? false;
        unmount();
        return result;
      };
      expect({ before: wraps(null), after: wraps("0.37.0") }).toEqual({
        before: true,
        after: true,
      });
    });
  });
}
