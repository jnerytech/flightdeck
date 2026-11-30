import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore, onWire } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");
const { CardReview } = await import("../../src/features/review/card-review.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const LONG = `apps/${"very-long-directory-name/".repeat(6)}file.generated.ts`;

/** Issue #5102: a refusal that lists the conflicting files pushed past a narrow window. */
describe("card-review: a refusal that names long paths breaks inside its box", () => {
  for (const [lang, update] of [
    ["en", "Update from the base"],
    ["pt-BR", "Atualizar com a base"],
  ] as const) {
    test(`${lang}: the refusal wraps`, async () => {
      const { store } = await fakeHostStore(
        {
          "card.updateFromBase": onWire(async () => {
            throw new RequestError("unavailable", `Conflict in ${LONG}`);
          }),
        },
        { language: lang },
      );
      render(
        <TContext.Provider value={translator(lang)}>
          <CardReview
            store={store}
            hostId="h"
            card={{ id: "c1", prUrl: null } as never}
            changes={{ base: "main", position: { ahead: 1, behind: 1 } } as never}
            refresh={async () => {}}
          />
        </TContext.Provider>,
      );
      await act(async () => {
        fireEvent.click(screen.queryByRole("button", { name: update }) as HTMLElement);
      });
      await settle(() => screen.queryByRole("alert") !== null);
      const alert = screen.queryByRole("alert");
      expect(alert).not.toBeNull();
      const wraps =
        alert?.classList.contains("wrap-anywhere") || alert?.classList.contains("break-all");
      expect(wraps).toBe(true);
    });
  }
});
