import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, screen } = await import("@testing-library/react");
const { SessionView } = await import("../../src/features/sessions/session-view.tsx");
const { SessionHeader } = await import("../../src/features/sessions/parts.tsx");
const { emptySession } = await import("../../src/features/sessions/domain/session-state.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

const actions = {
  send: async () => {},
  interrupt: async () => {},
  close: async () => {},
  resume: async () => {},
  respond: async () => {},
};
const PATH = "/home/user/work/customer-projects/billing-platform/services/invoices-api-gateway";
const HOST = "build-server-eu-west-1.internal.example-company.com";

// A path has no spaces: the gray line under the title must break inside the line (#5132).
for (const lang of ["en", "pt-BR"] as const) {
  describe(`${lang}: the wide session header's gray line breaks a long word`, () => {
    test("the folder of the session sits in a box that breaks anywhere", () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <SessionView
            title="refactor"
            t={translator(lang)}
            session={{ ...emptySession(), status: "idle", cwd: PATH }}
            actions={actions}
          />
        </TContext.Provider>,
      );
      expect(screen.queryByText(PATH)?.closest(".wrap-anywhere") != null).toBe(true);
    });

    test("the host line of an external session breaks the same way", () => {
      render(
        <TContext.Provider value={translator(lang)}>
          <SessionHeader title="refactor" subtitle={HOST} />
        </TContext.Provider>,
      );
      expect(screen.queryByText(HOST)?.closest(".wrap-anywhere") != null).toBe(true);
    });
  });
}
