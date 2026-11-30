import { afterEach, describe, expect, test } from "bun:test";
import type { AppStore } from "../../src/lib/app-store.ts";
import { registerDom } from "../dom.ts";
import { uiIdle } from "../wait.ts";

registerDom();
const { cleanup, render } = await import("@testing-library/react");
const { translator } = await import("../../src/i18n/index.ts");
const { AutoApprovalsPage } = await import("../../src/features/permissions/page.tsx");

afterEach(cleanup);

// Issue #5218: a long unbroken word in a decision row breaks inside the row, as the suspended rows do.
const LONG = `/work/${"deeply-nested-directory/".repeat(8)}file.ts`;
const DECISION = {
  id: "d1",
  projectId: "p1",
  sessionKey: "s1",
  requestId: "r1",
  toolName: `mcp__server__${"a_very_long_tool_name_".repeat(4)}`,
  risk: "low",
  decision: "allow",
  reason: LONG,
  by: "ai",
  model: `claude-${"x".repeat(60)}`,
  at: "2026-11-22T10:00:00.000Z",
};

function storeFor(language: "en" | "pt-BR") {
  return {
    hostRequest: async () => ({ ok: true, data: { decisions: [DECISION], suspended: [] } }),
    projectList: { load: async () => {} },
    getState: () => ({ projects: { h: [] } }),
    formatDateTime: (iso: string) => iso,
    reportError: () => {},
    i18n: { t: translator(language) },
  } as unknown as AppStore;
}

describe.each(["en", "pt-BR"] as const)(
  "automatic approvals: long words in a decision row (%s, #5218)",
  (lang) => {
    test("the reason, the tool name and the model break inside the row", async () => {
      const { container } = render(<AutoApprovalsPage store={storeFor(lang)} hostId="h" />);
      await uiIdle();
      const row = container.querySelector("ul li") as HTMLElement;
      const breaks = (needle: string) =>
        [...row.querySelectorAll("span")].some(
          (s) => (s.textContent ?? "").includes(needle) && s.classList.contains("wrap-anywhere"),
        );
      expect({
        reason: breaks(LONG),
        tool: breaks("a_very_long_tool_name_"),
        model: breaks("xxxxxxxxxx"),
      }).toEqual({ reason: true, tool: true, model: true });
    });
  },
);
