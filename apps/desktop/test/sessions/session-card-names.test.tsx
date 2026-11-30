import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { SessionCard } = await import("../../src/features/sessions/session-card.tsx");

afterEach(cleanup);

const TITLE = "Migrar o banco de dados do módulo de cobrança para o novo esquema";
const PROJECT = "central-de-cobranca-e-faturamento-do-grupo";
const HOST = "servidor-de-producao-da-filial-sul";

// #5073: a name the card cuts with an ellipsis is still readable in full.
describe("a session card's cut names carry their full text (#5073)", () => {
  test("the title, the project and the host each show in full as a tooltip", () => {
    render(
      <ul>
        <SessionCard
          title={TITLE}
          project={PROJECT}
          host={HOST}
          stateLabel="rodando"
          tone="running"
          line=""
          costLabel="Custo"
          onOpen={() => {}}
        />
      </ul>,
    );
    const card = screen.getByRole("listitem", { name: TITLE });
    for (const full of [TITLE, PROJECT, HOST]) {
      expect(within(card).queryByTitle(full) !== null).toBe(true);
    }
  });
});
