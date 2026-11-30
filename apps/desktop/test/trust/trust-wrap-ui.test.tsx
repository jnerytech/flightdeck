import { afterEach, describe, expect, test } from "bun:test";
import { settle } from "../wait.ts";
import { cleanup, mountProject } from "./trust-setup.tsx";

afterEach(cleanup);

// One word, no space: the only way to fit a narrow window is to break inside it.
const PARENT = `/work/${"deep-directory-name/".repeat(8)}parent`;

describe.each(["en", "pt-BR"] as const)(
  "trust-wrap-ui: a long parent path breaks inside the trust line (#5310, %s)",
  (language) => {
    test("the line that says which folder the trust comes through has a break class", async () => {
      mountProject({ language, state: { path: "/work/api", trusted: true, via: PARENT } });
      const line = () =>
        [...document.querySelectorAll("p")].find((p) => (p.textContent ?? "").includes(PARENT));
      await settle(() => line() !== undefined, 5000, "the trust line");
      expect(/\b(?:wrap-anywhere|break-all)\b/.test(line()?.getAttribute("class") ?? "")).toBe(
        true,
      );
    });
  },
);
