import { afterEach, describe, expect, test } from "bun:test";
import type { RoiSummaryResult } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { RoiTable } = await import("../../src/features/roi/roi-table.tsx");
const { RoiCard } = await import("../../src/features/roi/roi-card.tsx");
const { RoiPeople } = await import("../../src/features/roi/roi-people.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

afterEach(cleanup);

type Answers = Array<{ hostId: string; result: RoiSummaryResult | null }>;
const TODAY = "2026-10-14";
const MONEY = {
  rate: null,
  billed: null,
  planShareUsd: null,
  countReview: false,
  reviewCapSeconds: 900,
};
const NOBODY = { projects: [] } as never as RoiSummaryResult;
const ANA = { id: "p1", name: "Ana", hostIds: ["h1"], tokenLimit: null, costLimit: null };
const PROJECT = {
  id: "p1",
  path: "/work/shop",
  projectKey: "shop",
  roiSignals: { commits: false, issues: false },
  defaultHours: null,
};

/** The part of the store the ROI screens read; `answer.now` is what each read of `summaries` gets. */
function roiStore(answer: { now: Answers }) {
  const store = {
    subscribe: () => () => {},
    getState: () => ({ roiRevision: 0, hosts: [{ id: "h1", name: "alfa" }] }),
    today: () => TODAY,
    clientScope: { get: () => ({ includes: () => true }) },
    system: { saveFile: async () => {} },
    viewPrefs: { roiOpen: () => true, saveRoiOpen: () => {} },
    roi: { data: () => ({ projectRates: {}, people: [ANA] }), setProjectRate: () => {} },
    roiFigures: {
      today: () => TODAY,
      moneyOf: () => MONEY,
      summaries: async () => answer.now,
    },
    hostCommand: async () => ({}),
  };
  return store as never;
}

const t = translator("en");
const wrap = (node: React.ReactNode) => <TContext.Provider value={t}>{node}</TContext.Provider>;
const tryAgain = () => screen.queryByRole("button", { name: t("roiUi.retry") });

/** Refuses the first read, presses Try again with the focus on it, heals the host, and waits for the answer. */
async function retryAfterRefusal(node: React.ReactNode, answer: { now: Answers }) {
  render(wrap(node));
  expect(await settleMaybe(() => tryAgain() !== null, 1500)).toBe(true);
  (tryAgain() as HTMLElement).focus();
  answer.now = [{ hostId: "h1", result: NOBODY }];
  await act(async () => {
    fireEvent.click(tryAgain() as HTMLElement);
  });
  expect(await settleMaybe(() => tryAgain() === null, 1500)).toBe(true);
}

/** Try again leaves with the error: the focus must stay inside the region that held it. */
const focusIsIn = (region: HTMLElement) =>
  document.activeElement !== document.body && region.contains(document.activeElement);

describe("the ROI screens: the focus after Try again (#4808, #4809, #4810)", () => {
  test("the project table keeps the focus in its region once the read answers", async () => {
    const answer: { now: Answers } = { now: [{ hostId: "h1", result: null }] };
    await retryAfterRefusal(
      <RoiTable
        store={roiStore(answer)}
        hostIds={["h1"]}
        from="2026-10-01"
        to={TODAY}
        selection="all"
        projectName={(key) => key}
      />,
      answer,
    );
    expect(focusIsIn(screen.getByRole("region", { name: t("roiUi.tableTitle") }))).toBe(true);
  });

  test("the people table keeps the focus in its region once the read answers", async () => {
    const answer: { now: Answers } = { now: [{ hostId: "h1", result: null }] };
    await retryAfterRefusal(<RoiPeople store={roiStore(answer)} />, answer);
    expect(focusIsIn(screen.getByRole("region", { name: t("roiUi.people.title") }))).toBe(true);
  });

  test("the card keeps the focus in its region once the read answers", async () => {
    const answer: { now: Answers } = { now: [{ hostId: "h1", result: null }] };
    await retryAfterRefusal(
      <RoiCard store={roiStore(answer)} hostId="h1" project={PROJECT as never} />,
      answer,
    );
    expect(focusIsIn(screen.getByRole("region", { name: t("roiUi.title") }))).toBe(true);
  });
});
