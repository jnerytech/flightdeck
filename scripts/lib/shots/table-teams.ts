/** Part of the print table (scripts/demo-shots.ts): the Teams screen (#5314). */
import { DEMO_TEAM_REPORT } from "../e2e/journeys.ts";
import { ALFA, type Shot } from "./shot.ts";

export function teamsShots(): Shot[] {
  return [
    {
      // #934: deleting the demo's closed team asks first.
      name: "times-apagar",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        await page.getByRole("button", { name: /^(Actions for|Ações de) closed-crew$/ }).click();
        await page.getByRole("menuitem", { name: /^(Delete team|Excluir time)$/ }).click();
        await page.getByRole("alertdialog").waitFor();
      },
    },
    {
      // #1222: the new-team form with its two worker rows; narrow, each row stacks with the
      // persona on its own line.
      name: "times-novo",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        await page.getByRole("button", { name: /^(New team|Novo time)$/ }).click();
        const workers = page.getByRole("group", { name: /^(Workers|Executoras)$/ });
        await workers.waitFor();
        // The worker rows sit under the form's sticky buttons: the print starts at them.
        await workers.evaluate((el) => el.scrollIntoView({ block: "start" }));
      },
    },
    {
      // #1222: the demo's active team at work, with its members' last reports.
      name: "times-rodando",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        const team = page.getByRole("listitem", { name: /^(Team|Time) checkout-crew$/ });
        await team.getByText(DEMO_TEAM_REPORT).scrollIntoViewIfNeeded();
      },
    },
    {
      // #4025: the running team's footer (Pause, Add worker, Close and the message field), which the
      // print above scrolls past.
      name: "times-rodape",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        const team = page.getByRole("listitem", { name: /^(Team|Time) checkout-crew$/ });
        await team.locator("[data-slot='team-footer']").scrollIntoViewIfNeeded();
      },
    },
    {
      // #4025: the same footer with Add worker open, so its form shows.
      name: "times-adicionar",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        const team = page.getByRole("listitem", { name: /^(Team|Time) checkout-crew$/ });
        // The button's name is its aria-label ("Add worker to <team>"), so the footer's own marker finds it.
        await team.locator("[data-action='add']").click();
        await team.locator("[data-slot='team-footer']").scrollIntoViewIfNeeded();
      },
    },
    {
      // #4025: a team the person paused: the Paused badge and Resume in the footer.
      name: "times-pausado",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        const team = page.getByRole("listitem", { name: /^(Team|Time) paused-crew$/ });
        await team.locator("[data-slot='team-footer']").scrollIntoViewIfNeeded();
      },
    },
    {
      // #4025: a team the plan quota paused: the badge and the "paused by the quota" line.
      name: "times-cota",
      route: { name: "teams", host: ALFA },
      async prepare(page) {
        const team = page.getByRole("listitem", { name: /^(Team|Time) quota-crew$/ });
        await team.locator("[data-slot='team-footer']").scrollIntoViewIfNeeded();
      },
    },
  ];
}
