import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { TeamInfo } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TeamsPage } = await import("../../src/features/teams/page.tsx");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");
const { RequestError } = await import("../../src/features/hosts/host-connection.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

const WORDS = {
  en: {
    row: "Team login",
    pause: "Pause login",
    resume: "Resume login",
    close: "Close login",
    closeConfirm: "Close",
    addWorker: "Add worker to login",
    addTo: "Add to login",
    newPersona: "Persona of the new worker of login (optional)",
    added: "Worker added to login",
    menu: "Actions for login",
    delete: "Delete team",
    newTeam: "New team",
    removeW1: "Remove w1",
    removeW2: "Remove w2",
    removeConfirm: "Remove",
    persona: "Persona of w1",
    setPersona: "Change persona of w1",
    personaDone: "Persona of w1 changed",
    paused: "Team login paused",
    resumed: "Team login resumed",
    closed: "Team login closed",
    deleted: "Team login deleted",
    removed: "Worker w1 removed",
    notDone: "Not done:",
  },
  "pt-BR": {
    row: "Time login",
    pause: "Pausar login",
    resume: "Retomar login",
    close: "Encerrar login",
    closeConfirm: "Encerrar",
    addWorker: "Adicionar executora a login",
    addTo: "Adicionar a login",
    newPersona: "Persona da nova executora de login (opcional)",
    added: "Executora adicionada a login",
    menu: "Ações de login",
    delete: "Excluir time",
    newTeam: "Novo time",
    removeW1: "Remover w1",
    removeW2: "Remover w2",
    removeConfirm: "Remover",
    persona: "Persona de w1",
    setPersona: "Trocar persona de w1",
    personaDone: "Persona de w1 trocada",
    paused: "Time login pausado",
    resumed: "Time login retomado",
    closed: "Time login encerrado",
    deleted: "Time login excluído",
    removed: "Executora w1 removida",
    notDone: "Não foi feito:",
  },
};

const member = (name: string, role: "coordinator" | "worker") => ({
  name,
  role,
  persona: null,
  model: null,
  cardId: null,
  sessionId: null,
  address: null,
  sessionState: null,
  number: null,
});

/**
 * #2650: Pause, Resume, Close, Remove and Delete changed the team and said nothing, and a confirm
 * dialog gave the focus back to a button that was gone. The host keeps one team; `refuse` makes
 * the next command of that type answer a refusal.
 */
async function openTeam(
  language: "en" | "pt-BR",
  refuse: string | null = null,
  /** `teams.update` answers only once this settles, so a test can look at the screen meanwhile. */
  held: Promise<void> = Promise.resolve(),
  /** An Add worker with this persona answers a refusal; any other is accepted (#4617). */
  refusePersona: string | null = null,
) {
  let teams: TeamInfo[] = [
    {
      id: "t1",
      name: "login",
      projectId: "p1",
      goal: "ship it",
      coordinator: "coord",
      checks: [],
      state: "active",
      pausedBy: null,
      instructionsVersion: "1",
      createdAt: "2026-11-13T00:00:00Z",
      members: [member("coord", "coordinator"), member("w1", "worker"), member("w2", "worker")],
    },
  ];
  /** Every command the host got, in order (#3933). */
  const calls: string[] = [];
  const change = (type: string, edit: (team: TeamInfo) => void) => (): TeamInfo => {
    calls.push(type);
    if (type === refuse) throw new RequestError("invalid", "the team has a worker at work");
    const team = teams[0] as TeamInfo;
    edit(team);
    return team;
  };
  const host = await fakeHostStore(
    {
      "teams.list": () => ({ teams }),
      "teams.pause": change("teams.pause", (t) => {
        t.state = "paused";
      }),
      "teams.resume": change("teams.resume", (t) => {
        t.state = "active";
      }),
      "teams.close": change("teams.close", (t) => {
        t.state = "closed";
      }),
      "teams.delete": change("teams.delete", () => {
        const gone = teams;
        teams = [];
        return gone;
      }),
      "teams.update": async (payload: {
        removeMember?: string;
        persona?: { member: string; persona: string | null };
        addMember?: { persona: string | null };
      }) => {
        await held;
        if (refusePersona && payload.addMember?.persona === refusePersona) {
          throw new RequestError("invalid", "the team has a worker at work");
        }
        return change("teams.update", (t) => {
          if (payload.removeMember) {
            t.members = t.members.filter((m) => m.name !== payload.removeMember);
          }
          const picked = payload.persona;
          if (picked) {
            for (const m of t.members) if (m.name === picked.member) m.persona = picked.persona;
          }
        })();
      },
      "personas.list": () => ({
        personas: [
          { id: "qa", name: "QA", description: "", scope: "host", trusted: true, modified: false },
          {
            id: "dev",
            name: "Dev",
            description: "",
            scope: "host",
            trusted: true,
            modified: false,
          },
        ],
      }),
    },
    { hostId: "h1", features: ["teams"], language, fallback: null },
  );
  host.store.i18n.start();
  host.store.projectList.load = async () => null;
  render(
    <TooltipProvider>
      <TeamsPage store={host.store} go={() => {}} />
    </TooltipProvider>,
  );
  const words = WORDS[language];
  await settleMaybe(() => screen.queryByRole("button", { name: words.pause }) !== null, 3000);
  return { words, calls };
}

const button = (name: string) => screen.queryByRole("button", { name });
const click = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
/** The confirming button of the open dialog. */
const confirm = (name: string) =>
  act(async () => {
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));
  });
const said = (text: string) =>
  screen.queryAllByRole("status").some((el) => el.textContent === text) ||
  screen.queryAllByRole("alert").some((el) => el.textContent?.includes(text));
/** What has the focus: its accessible name, or the member it belongs to. */
const focused = () => {
  const el = document.activeElement as HTMLElement | null;
  return el?.dataset.member ?? el?.getAttribute("aria-label") ?? el?.textContent ?? "";
};

describe.each(["en", "pt-BR"] as const)("teams-actions (%s)", (language) => {
  test("Pause says the team is paused and moves the focus to Resume", async () => {
    const { words } = await openTeam(language);
    await click(words.pause);
    await settleMaybe(() => button(words.resume) !== null, 3000);
    await settleMaybe(() => focused() === words.resume, 3000);
    expect(said(words.paused)).toBe(true);
    expect(focused()).toBe(words.resume);
  });

  test("Resume says the team is resumed and moves the focus to Pause", async () => {
    const { words } = await openTeam(language);
    await click(words.pause);
    await settleMaybe(() => button(words.resume) !== null, 3000);
    await click(words.resume);
    await settleMaybe(() => button(words.pause) !== null, 3000);
    await settleMaybe(() => focused() === words.pause, 3000);
    expect(said(words.resumed)).toBe(true);
    expect(focused()).toBe(words.pause);
  });

  test("Close says the team is closed and the focus lands on the team's row", async () => {
    const { words } = await openTeam(language);
    await click(words.close);
    await confirm(words.closeConfirm);
    await settleMaybe(() => button(words.close) === null, 3000);
    await settleMaybe(() => focused() === words.row, 3000);
    expect(said(words.closed)).toBe(true);
    expect(focused()).toBe(words.row);
  });

  test("Remove worker says so and the focus lands on the next worker's row", async () => {
    const { words } = await openTeam(language);
    await click(words.removeW1);
    await confirm(words.removeConfirm);
    await settleMaybe(() => button(words.removeW1) === null, 3000);
    await settleMaybe(() => focused() === "w2", 3000);
    expect(said(words.removed)).toBe(true);
    expect(focused()).toBe("w2");
  });

  test("removing the last worker leaves the focus on Add worker", async () => {
    const { words } = await openTeam(language);
    await click(words.removeW1);
    await confirm(words.removeConfirm);
    await settleMaybe(() => button(words.removeW1) === null, 3000);
    await click(words.removeW2);
    await confirm(words.removeConfirm);
    await settleMaybe(() => focused() === words.addWorker, 3000);
    expect(focused()).toBe(words.addWorker);
  });

  test("an open team has no Actions menu, which only appears once the team is closed (#4021)", async () => {
    const { words } = await openTeam(language);
    expect(button(words.menu) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    await click(words.close);
    await confirm(words.closeConfirm);
    await settleMaybe(() => button(words.menu) !== null, 3000);
    expect(button(words.menu) !== null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
  });

  test("Delete team says so and the focus lands on New team", async () => {
    const { words } = await openTeam(language);
    await click(words.close);
    await confirm(words.closeConfirm);
    await settleMaybe(() => button(words.close) === null, 3000);
    await act(async () => {
      fireEvent.pointerDown(screen.getByRole("button", { name: words.menu }), {
        button: 0,
        ctrlKey: false,
        pointerType: "mouse",
      });
    });
    await settleMaybe(() => screen.queryByRole("menuitem", { name: words.delete }) !== null, 3000);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: words.delete }));
    });
    await confirm(words.delete);
    await settleMaybe(() => screen.queryByLabelText(words.row) === null, 3000);
    await settleMaybe(() => focused() === words.newTeam, 3000);
    expect(said(words.deleted)).toBe(true);
    expect(focused()).toBe(words.newTeam);
  });

  test("a double press on Pause or Resume sends one command and keeps the success note (#3933)", async () => {
    const { words, calls } = await openTeam(language);
    const pressTwice = (name: string) =>
      act(async () => {
        const target = screen.getByRole("button", { name });
        fireEvent.click(target);
        fireEvent.click(target);
      });
    await pressTwice(words.pause);
    await settleMaybe(() => button(words.resume) !== null, 3000);
    expect(calls).toEqual(["teams.pause"]);
    expect(said(words.paused)).toBe(true);
    await pressTwice(words.resume);
    await settleMaybe(() => button(words.pause) !== null, 3000);
    expect(calls).toEqual(["teams.pause", "teams.resume"]);
  });

  describe("Change persona and Remove (#4020)", () => {
    const pick = async (label: string, value: string) => {
      await settleMaybe(
        () => (screen.queryByLabelText(label)?.querySelectorAll("option").length ?? 0) > 2,
        3000,
      );
      await act(async () => {
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      });
    };
    const disabled = (name: string) => (button(name) as HTMLButtonElement).disabled;

    test("Change persona waits for another persona, and waits again once it is saved", async () => {
      const { words } = await openTeam(language);
      await pick(words.persona, "qa");
      await act(async () => {
        fireEvent.change(screen.getByLabelText(words.persona), { target: { value: "" } });
      });
      expect(disabled(words.setPersona)).toBe(true);
      await pick(words.persona, "qa");
      expect(disabled(words.setPersona)).toBe(false);
      await click(words.setPersona);
      await settleMaybe(() => said(words.personaDone), 3000);
      await settleMaybe(() => disabled(words.setPersona), 3000);
      expect(said(words.personaDone)).toBe(true);
      expect(disabled(words.setPersona)).toBe(true);
    });

    test("a double press on Change persona sends one command", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { words, calls } = await openTeam(language, null, held);
      await pick(words.persona, "qa");
      await act(async () => {
        const target = screen.getByRole("button", { name: words.setPersona });
        fireEvent.click(target);
        fireEvent.click(target);
      });
      expect(disabled(words.setPersona)).toBe(true);
      release();
      await settleMaybe(() => said(words.personaDone), 3000);
      expect(calls).toEqual(["teams.update"]);
    });

    test("a refused Change persona gives the button back, enabled and focused", async () => {
      const { words } = await openTeam(language, "teams.update");
      await pick(words.persona, "qa");
      await click(words.setPersona);
      await settleMaybe(() => said(words.notDone), 3000);
      await settleMaybe(() => focused() === words.setPersona, 3000);
      expect(focused()).toBe(words.setPersona);
      expect(disabled(words.setPersona)).toBe(false);
    });

    test("Remove is busy from the confirm until the host answers", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { words, calls } = await openTeam(language, null, held);
      await click(words.removeW1);
      await confirm(words.removeConfirm);
      expect(disabled(words.removeW1)).toBe(true);
      release();
      await settleMaybe(() => said(words.removed), 3000);
      expect(calls).toEqual(["teams.update"]);
    });

    test("two removals at once keep both Remove buttons busy", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { words } = await openTeam(language, null, held);
      await click(words.removeW1);
      await confirm(words.removeConfirm);
      await click(words.removeW2);
      await confirm(words.removeConfirm);
      expect([disabled(words.removeW1), disabled(words.removeW2)]).toEqual([true, true]);
      release();
      await settleMaybe(() => button(words.removeW1) === null, 3000);
    });

    test("a refused Remove gives the button back, enabled and focused", async () => {
      const { words } = await openTeam(language, "teams.update");
      await click(words.removeW1);
      await confirm(words.removeConfirm);
      await settleMaybe(() => said(words.notDone), 3000);
      await settleMaybe(() => focused() === words.removeW1, 3000);
      expect([focused(), disabled(words.removeW1)]).toEqual([words.removeW1, false]);
    });
  });

  test("a refused Pause gives the button back, enabled and focused (#3933)", async () => {
    const { words } = await openTeam(language, "teams.pause");
    await click(words.pause);
    await settleMaybe(() => said(words.notDone), 3000);
    await settleMaybe(() => focused() === words.pause, 3000);
    expect(focused()).toBe(words.pause);
    expect((button(words.pause) as HTMLButtonElement).disabled).toBe(false);
  });

  test("a refused Add worker says so and gives the focus back to Add worker", async () => {
    const { words } = await openTeam(language, "teams.update");
    await click(words.addWorker);
    await click(words.addTo);
    await settleMaybe(() => said(words.notDone), 3000);
    await settleMaybe(() => focused() === words.addWorker, 3000);
    expect(
      focused(),
      "the form closed on the press and the refusal left the focus on the page",
    ).toBe(words.addWorker);
  });

  describe("the Add worker form after the host answers (#4617)", () => {
    const pickNewPersona = async (label: string, value = "qa") => {
      await settleMaybe(
        () => (screen.queryByLabelText(label)?.querySelectorAll("option").length ?? 0) > 2,
        3000,
      );
      await act(async () => {
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      });
    };
    const personaValue = (label: string) =>
      (screen.getByLabelText(label) as HTMLSelectElement).value;

    test("a refused Add worker keeps the persona chosen when the form opens again", async () => {
      const { words } = await openTeam(language, "teams.update");
      await click(words.addWorker);
      await pickNewPersona(words.newPersona);
      await click(words.addTo);
      await settleMaybe(() => said(words.notDone), 3000);
      await settleMaybe(() => focused() === words.addWorker, 3000);
      await click(words.addWorker);
      expect(
        personaValue(words.newPersona),
        "the refusal threw away the persona the person had chosen",
      ).toBe("qa");
    });

    test("an earlier Add worker the host accepts does not clear what a later, refused one held", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { words } = await openTeam(language, null, held, "dev");
      await click(words.addWorker);
      await pickNewPersona(words.newPersona, "qa");
      await click(words.addTo); // accepted once `held` settles
      await click(words.addWorker);
      await pickNewPersona(words.newPersona, "dev");
      await click(words.addTo); // refused once `held` settles
      await act(async () => {
        release();
      });
      await settleMaybe(() => said(words.notDone), 3000);
      await settleMaybe(() => focused() === words.addWorker, 3000);
      await click(words.addWorker);
      expect(
        personaValue(words.newPersona),
        "the earlier worker's answer cleared the choices of the one the host refused",
      ).toBe("dev");
    });

    test("an Add worker the host accepts opens the form empty the next time", async () => {
      const { words } = await openTeam(language);
      await click(words.addWorker);
      await pickNewPersona(words.newPersona);
      await click(words.addTo);
      await settleMaybe(() => said(words.added), 3000);
      await click(words.addWorker);
      expect(
        personaValue(words.newPersona),
        "an accepted worker left its persona in the next form",
      ).toBe("");
    });
  });

  test("a refused command says it was refused with the host's reason, and the team is unchanged", async () => {
    const { words } = await openTeam(language, "teams.pause");
    await click(words.pause);
    await settleMaybe(() => said(words.notDone), 3000);
    expect(said(words.notDone)).toBe(true);
    expect(said("the team has a worker at work")).toBe(true);
    expect(button(words.pause) !== null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    expect(said(words.paused)).toBe(false);
  });
});
