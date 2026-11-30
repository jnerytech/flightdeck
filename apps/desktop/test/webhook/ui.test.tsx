import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { WebhookSender } from "../../../daemon/src/webhook/sender.ts";
import { registerDom } from "../dom.ts";
import { daemon as makeDaemon, memoryPlatform, TOKEN } from "../fixtures.ts";
import { legacyDaemon } from "../legacy-daemon.ts";
import { settleMaybe, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen, within } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { WebhooksSection } = await import("../../src/features/webhook/webhooks-section.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { WebhookTargetError } = await import("../../src/features/webhook/webhook-targets.ts");

setDefaultTimeout(20_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const settle = waiter(4000);
const SECRET = "https://hooks.slack.com/services/T000/B000/XXXXSECRETXXXX";

async function open(language = "pt-BR", options: { legacy?: boolean } = {}) {
  const mem = memoryPlatform(false, language);
  const store = new AppStore(mem.platform, { baseDelayMs: 60_000 });
  store.i18n.start();
  const sent: string[] = [];
  const server = options.legacy
    ? legacyDaemon(cleanups)
    : makeDaemon(cleanups, {
        webhook: new WebhookSender({
          resolve: async (host) => (host.startsWith("internal") ? ["10.0.0.1"] : ["93.184.216.34"]),
          fetch: (async (url: string) => {
            sent.push(url);
            return new Response("", { status: 200 });
          }) as never,
        }),
      }).listen();
  await act(async () => {
    await store.roster.add({ name: "alfa", url: server.url, token: TOKEN });
  });
  await settle(() => store.getState().hosts[0]?.hostInfo !== null || options.legacy === true);
  await settle(() => store.getState().hosts[0]?.status === "online");
  render(
    <TContext.Provider value={store.i18n.t}>
      <WebhooksSection store={store} />
    </TContext.Provider>,
  );
  return { store, mem, sent };
}

const fill = async (label: string | RegExp, value: string) => {
  await act(async () => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  });
};
const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

async function addSlack(name = "Team", url = SECRET) {
  await fill("Nome", name);
  await fill("URL do webhook", url);
  await act(async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: "Precisa de você" }));
  });
  await click("Salvar webhook");
}

describe("webhook-ui", () => {
  test("it explains that webhooks go out only while the app runs, in both languages", async () => {
    await open("pt-BR");
    expect(screen.getByRole("heading", { name: "Webhooks" })).not.toBeNull();
    expect(
      screen.queryByText("Os webhooks só são enviados enquanto este app estiver aberto."),
    ).not.toBeNull();
    expect(screen.queryByText("Nenhum webhook ainda.")).not.toBeNull();
    cleanup();
    await open("en");
    expect(screen.queryByText("Webhooks are sent only while this app is running.")).not.toBeNull();
    expect(screen.queryByText("No webhook yet.")).not.toBeNull();
  });

  test("the event checkboxes and their labels are big enough to hit, the way the other forms' are (axe target-size, #4405)", async () => {
    await open("en");
    const boxes = ["Needs you", "Session ended", "Session failed", "Budget alert", "PR watch"].map(
      (name) => screen.queryByLabelText(name),
    );
    expect(boxes.map((box) => box?.classList.contains("hit-control"))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(boxes.map((box) => box?.closest("label")?.classList.contains("hit-inline"))).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  test("without an online host that can post it says messages wait", async () => {
    await open("en", { legacy: true });
    expect(
      screen.queryByText("No online host can post right now. Messages wait and are retried."),
    ).not.toBeNull();
    cleanup();
    await open("en");
    expect(
      screen.queryByText("No online host can post right now. Messages wait and are retried."),
    ).toBeNull();
  });

  test("a webhook is added with its events and shown by name and host only, never its URL", async () => {
    const { store } = await open();
    await addSlack();
    await settle(() => screen.queryByText("Team") !== null);
    expect(screen.queryByText("envia para hooks.slack.com")).not.toBeNull();
    expect(screen.queryByText("ainda não usado")).not.toBeNull();
    expect(document.body.textContent).not.toContain("XXXXSECRETXXXX");
    expect(store.webhooks.targets.list()).toHaveLength(1);
    // The form is cleared for the next one.
    expect((screen.getByLabelText("Nome") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("URL do webhook") as HTMLInputElement).type).toBe("password");
  });

  test("a webhook row wraps its details and buttons instead of running past the page (narrow prints, #4405)", async () => {
    await open();
    await addSlack();
    await settle(() => screen.queryByText("Team") !== null);
    const row = document.querySelector("[data-webhook] [data-row-meta]")?.parentElement;
    expect(row?.classList.contains("flex-wrap")).toBe(true);
  });

  test("the form says what is missing and what is wrong with the address", async () => {
    await open("en");
    expect(screen.queryByText("Give it a name, a URL and at least one event.")).not.toBeNull();
    expect(
      (screen.getByRole("button", { name: "Save webhook" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await fill("Name", "Plain");
    await fill("Webhook URL", "http://example.com/h");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(
      () =>
        screen.queryByText("Use an https:// URL (http:// only works for this machine).") !== null,
    );
    expect(screen.queryByText("Plain")).toBeNull();
  });

  test("Test sends a sample and shows the status and the time; a refused address shows the failure", async () => {
    const { sent } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Test Team" }) !== null);
    await click("Test Team");
    await settle(() => screen.queryByText(/^Sent: HTTP 200 at /) !== null);
    // The daemon connects to the address it checked (#465).
    expect(sent).toEqual([SECRET.replace("hooks.slack.com", "93.184.216.34")]);
    expect(screen.queryByText("working")).not.toBeNull();
    await fill("Name", "Inside");
    await fill("Webhook URL", "https://internal.example/hook");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Test Inside" }) !== null);
    await click("Test Inside");
    await settle(() => screen.queryByText(/^Failed: 400 at /) !== null);
    expect(screen.queryByText("failing")).not.toBeNull();
  });

  test("a webhook can be disabled and enabled again", async () => {
    const { store } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Disable Team" }) !== null);
    await click("Disable Team");
    await settle(() => screen.queryByRole("button", { name: "Enable Team" }) !== null);
    expect(screen.queryByText("disabled")).not.toBeNull();
    expect(store.webhooks.targets.list()[0]?.enabled).toBe(false);
    await click("Enable Team");
    await settle(() => screen.queryByRole("button", { name: "Disable Team" }) !== null);
  });

  test("Edit changes the name and the events and keeps the URL when its field is left empty", async () => {
    const { store } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    await click("Edit Team");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Team");
    expect((screen.getByLabelText("Webhook URL") as HTMLInputElement).value).toBe("");
    await fill("Name", "Ops");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Budget alert" }));
    });
    await click("Save changes");
    await settle(() => screen.queryByText("Ops") !== null);
    const [target] = store.webhooks.targets.list();
    expect(target).toMatchObject({ name: "Ops", kinds: ["needs_you", "budget_alert"] });
    expect(await store.webhooks.targets.secrets(target?.id as string)).toMatchObject({
      url: SECRET,
    });
  });

  test("Remove asks first, then deletes the webhook and its secret", async () => {
    const { store } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Remove Team" }) !== null);
    const id = store.webhooks.targets.list()[0]?.id as string;
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).queryByText("Remove Team? Its URL is deleted from the vault."),
    ).not.toBeNull();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    await settle(() => screen.queryByText("Team") === null);
    expect(store.webhooks.targets.list()).toEqual([]);
    expect(await store.webhooks.targets.secrets(id)).toBeNull();
  });

  test("the hosts scope offers all hosts or one host", async () => {
    const { store } = await open("en");
    const select = screen.getByLabelText("Hosts") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["All hosts", "alfa"]);
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.change(select, { target: { value: store.getState().hosts[0]?.id } });
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => store.webhooks.targets.list().length === 1);
    expect(store.webhooks.targets.list()[0]?.hostScope).toBe(
      store.getState().hosts[0]?.id as string,
    );
  });

  test("a generic webhook asks for a signing secret, an event can be unchecked and Cancel leaves the edit", async () => {
    const { store } = await open("en");
    expect(screen.queryByLabelText("Signing secret")).toBeNull();
    await fill("Name", "Hook");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "generic" } });
    });
    await fill("Signing secret", "s3cret");
    await fill("Webhook URL", "https://example.com/in");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Budget alert" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Budget alert" }));
    });
    await click("Save webhook");
    await settle(() => store.webhooks.targets.list().length === 1);
    const [target] = store.webhooks.targets.list();
    expect(target).toMatchObject({ type: "generic", kinds: ["needs_you"] });
    expect(await store.webhooks.targets.secrets(target?.id as string)).toEqual({
      url: "https://example.com/in",
      signingSecret: "s3cret",
    });
    await click("Edit Hook");
    await click("Cancel");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  test("a signing secret typed for a generic webhook is not saved once the type is switched to Slack", async () => {
    const { store } = await open("en");
    await fill("Name", "Hook");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "generic" } });
    });
    await fill("Signing secret", "s3cret");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "slack" } });
    });
    expect(screen.queryByLabelText("Signing secret")).toBeNull();
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => store.webhooks.targets.list().length === 1);
    const [target] = store.webhooks.targets.list();
    const secrets = await store.webhooks.targets.secrets(target?.id as string);
    expect(secrets?.signingSecret ?? null).toBeNull();
  });

  test("removing the webhook being edited empties the form instead of leaving its values in an Add form", async () => {
    await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    await click("Edit Team");
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    await settle(() => screen.queryByText("Team") === null);
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("");
    expect((screen.getByRole("checkbox", { name: "Needs you" }) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  test("removing the webhook being edited also clears the save error of the form", async () => {
    await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    await click("Edit Team");
    await fill("Webhook URL", "http://example.com/h");
    await click("Save changes");
    const refused = "Use an https:// URL (http:// only works for this machine).";
    await settle(() => screen.queryByText(refused) !== null);
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    await settle(() => screen.queryByText("Team") === null);
    expect(screen.queryByText(refused)).toBeNull();
  });

  // The refusal belongs to the form that was saved: loading another form (here Cancel; the Edit of
  // another row goes through the same load) must not keep saying it, as the removal above does.
  test.each([
    ["en", "Cancel"],
    ["pt-BR", "Cancelar"],
  ] as const)(
    "a refused save is not said again over the empty form a Cancel loads (%s, #5288)",
    async (lang) => {
      const { store } = await open(lang);
      const t = store.i18n.t;
      const [name, url, kind] =
        lang === "en"
          ? ["Name", "Webhook URL", "Needs you"]
          : ["Nome", "URL do webhook", "Precisa de você"];
      await fill(name, "Team");
      await fill(url, SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: kind }));
      });
      await click(t("webhooks.save"));
      await settle(() => document.querySelector('[data-action="edit"]') !== null);
      const edit = document.querySelector('[data-action="edit"]') as Element;
      await act(async () => {
        fireEvent.click(edit);
      });
      await fill(url, "http://example.com/h");
      await click(t("webhooks.saveChanges"));
      const refused = t("webhooks.errors.not_https");
      await settle(() => screen.queryByText(refused) !== null);
      await click(t("webhooks.cancel"));
      // Cancel asks first: what was typed would be lost (#4404).
      const dialog = await screen.findByRole("alertdialog");
      await act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: t("webhooks.discardConfirm") }));
      });
      expect(screen.queryByText(refused) === null).toBe(true);
    },
  );

  test("the form has a visible heading: Add webhook, then Edit <name> while a webhook is edited", async () => {
    await open("en");
    expect(screen.queryByRole("heading", { name: "Add webhook" })).not.toBeNull();
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    await click("Edit Team");
    expect(screen.queryByRole("heading", { name: "Edit Team" })).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "Add webhook" })).toBeNull();
  });

  test("a test in flight shows its button busy and sends no second one; a refused call shows a failure line and frees the button", async () => {
    const { store } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Test Team" }) !== null);
    let calls = 0;
    let release: (value: { ok: boolean; httpStatus: number | null; at: string }) => void = () => {};
    store.webhooks.test = () => {
      calls += 1;
      return new Promise((resolve) => {
        release = resolve;
      });
    };
    await click("Test Team");
    const button = screen.getByRole("button", { name: "Test Team" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Sending…")).not.toBeNull();
    await click("Test Team");
    expect(calls).toBe(1);
    await act(async () => {
      release({ ok: true, httpStatus: 200, at: new Date().toISOString() });
    });
    await settle(() => screen.queryByText(/^Sent: HTTP 200 at /) !== null);
    expect(screen.getByRole("button", { name: "Test Team" }).getAttribute("aria-busy")).toBeNull();
    store.webhooks.test = () => Promise.reject(new Error("socket closed"));
    await click("Test Team");
    await settle(() => screen.queryByText(/^Failed: no answer at /) !== null);
    expect(screen.queryByText(/^Sent: HTTP 200 at /)).toBeNull();
    expect(screen.getByRole("button", { name: "Test Team" }).getAttribute("aria-busy")).toBeNull();
  });

  // #5344: a result line that mounts already filled is often not announced; it is mounted empty and filled in place.
  test.each([
    ["en", "Name", "Webhook URL", "Needs you", "Save webhook", "Test Team", /^Sent: HTTP 200 at /],
    [
      "pt-BR",
      "Nome",
      "URL do webhook",
      "Precisa de você",
      "Salvar webhook",
      "Testar Team",
      /^Enviado: HTTP 200 às /,
    ],
  ] as const)(
    "a Test result is said in the row's own line, which is there before the answer (%s, #5344)",
    async (lang, nameLabel, urlLabel, event, saveName, testName, sent) => {
      const { store } = await open(lang);
      await fill(nameLabel, "Team");
      await fill(urlLabel, SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: event }));
      });
      await click(saveName);
      await settle(() => screen.queryByRole("button", { name: testName }) !== null);
      let release: (value: { ok: boolean; httpStatus: number | null; at: string }) => void =
        () => {};
      store.webhooks.test = () =>
        new Promise((resolve) => {
          release = resolve;
        });
      await click(testName);
      const line = document.querySelector("[data-webhook] output");
      const before = [line !== null, line?.textContent ?? ""];
      await act(async () => {
        release({ ok: true, httpStatus: 200, at: new Date().toISOString() });
      });
      await settle(() => screen.queryByText(sent) !== null);
      expect([before, line?.isConnected, sent.test(line?.textContent ?? "")]).toEqual([
        [true, ""],
        true,
        true,
      ]);
    },
  );

  // #5347: the last answer must not read as the state of the webhook while a new test is out.
  test.each([
    ["en", "Name", "Webhook URL", "Needs you", "Save webhook", "Test Team", /^Sent: HTTP 200 at /],
    [
      "pt-BR",
      "Nome",
      "URL do webhook",
      "Precisa de você",
      "Salvar webhook",
      "Testar Team",
      /^Enviado: HTTP 200 às /,
    ],
  ] as const)(
    "pressing Test takes the last result off the row until the new answer (%s, #5347)",
    async (lang, nameLabel, urlLabel, event, saveName, testName, sent) => {
      const { store } = await open(lang);
      await fill(nameLabel, "Team");
      await fill(urlLabel, SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: event }));
      });
      await click(saveName);
      await settle(() => screen.queryByRole("button", { name: testName }) !== null);
      store.webhooks.test = () =>
        Promise.resolve({ ok: true, httpStatus: 200, at: new Date().toISOString() });
      await click(testName);
      await settle(() => screen.queryByText(sent) !== null);
      let release: (value: { ok: boolean; httpStatus: number | null; at: string }) => void =
        () => {};
      store.webhooks.test = () =>
        new Promise((resolve) => {
          release = resolve;
        });
      await click(testName);
      const during = screen.queryByText(sent) === null;
      await act(async () => {
        release({ ok: true, httpStatus: 200, at: new Date().toISOString() });
      });
      await settle(() => screen.queryByText(sent) !== null);
      expect(during).toBe(true);
    },
  );

  test("while one webhook's test is out the other rows' Test is off, and live again after the answer (#4743)", async () => {
    const { store } = await open("en");
    for (const name of ["Team", "Ops"]) {
      await fill("Name", name);
      await fill("Webhook URL", `${SECRET}${name}`);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: `Test ${name}` }) !== null);
    }
    let release: (value: { ok: boolean; httpStatus: number | null; at: string }) => void = () => {};
    store.webhooks.test = () =>
      new Promise((resolve) => {
        release = resolve;
      });
    const off = (name: string) =>
      (screen.getByRole("button", { name: `Test ${name}` }) as HTMLButtonElement).disabled;
    await click("Test Team");
    const during = [off("Team"), off("Ops")];
    await act(async () => {
      release({ ok: true, httpStatus: 200, at: new Date().toISOString() });
    });
    await settle(() => screen.queryByText(/^Sent: HTTP 200 at /) !== null);
    expect([during, [off("Team"), off("Ops")]]).toEqual([
      [false, true],
      [false, false],
    ]);
  });

  // #5306: a refusal always belongs to the form that sent it, so no other form loads while a save is out.
  test.each([
    ["en", "Edit Ops", "Save changes", "Name"],
    ["pt-BR", "Editar Ops", "Salvar alterações", "Nome"],
  ] as const)(
    "while a save is out the other rows' Edit is off, and the refusal lands on the form that sent it (%s, #5306)",
    async (lang, editOps, saveChanges, nameLabel) => {
      const { store } = await open(lang);
      const t = store.i18n.t;
      for (const name of ["Team", "Ops"]) {
        await fill(nameLabel, name);
        await fill(lang === "en" ? "Webhook URL" : "URL do webhook", `${SECRET}${name}`);
        await act(async () => {
          fireEvent.click(
            screen.getByRole("checkbox", { name: lang === "en" ? "Needs you" : "Precisa de você" }),
          );
        });
        await click(t("webhooks.save"));
        await settle(() => store.webhooks.targets.list().length === (name === "Team" ? 1 : 2));
      }
      let refuse: (cause: unknown) => void = () => {};
      store.webhooks.edit = () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }) as never;
      const editTeam = document.querySelectorAll('[data-action="edit"]')[0] as Element;
      await act(async () => {
        fireEvent.click(editTeam);
      });
      await fill(lang === "en" ? "Webhook URL" : "URL do webhook", "http://example.com/h");
      await click(saveChanges);
      const other = screen.getByRole("button", { name: editOps }) as HTMLButtonElement;
      await click(editOps);
      expect([
        other.disabled,
        (screen.getByLabelText(nameLabel) as HTMLInputElement).value,
      ]).toEqual([true, "Team"]);
      await act(async () => {
        refuse(new WebhookTargetError("not_https"));
      });
      await settle(() => screen.queryByText(t("webhooks.errors.not_https")) !== null);
      expect([
        (screen.getByLabelText(nameLabel) as HTMLInputElement).value,
        (screen.getByRole("button", { name: editOps }) as HTMLButtonElement).disabled,
      ]).toEqual(["Team", false]);
    },
  );

  // #5317: a removal during an in-flight save would let the save recreate or patch a webhook that is gone.
  test.each([
    ["en", "Save changes", "Name", "Webhook URL"],
    ["pt-BR", "Salvar alterações", "Nome", "URL do webhook"],
  ] as const)(
    "while a save is out every Remove is off, and it is back when the save ends (%s, #5317)",
    async (lang, saveChanges, nameLabel, urlLabel) => {
      const { store } = await open(lang);
      const t = store.i18n.t;
      await fill(nameLabel, "Team");
      await fill(urlLabel, `${SECRET}Team`);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("checkbox", { name: lang === "en" ? "Needs you" : "Precisa de você" }),
        );
      });
      await click(t("webhooks.save"));
      await settle(() => store.webhooks.targets.list().length === 1);
      let finish: () => void = () => {};
      store.webhooks.edit = () =>
        new Promise((resolve) => {
          finish = () => resolve(undefined as never);
        }) as never;
      await click(t("webhooks.edit", { name: "Team" }));
      await fill(urlLabel, "http://example.com/h");
      await click(saveChanges);
      const remove = screen.queryByRole("button", { name: t("webhooks.remove", { name: "Team" }) });
      expect(remove).not.toBeNull();
      const during = (remove as HTMLButtonElement).disabled;
      await act(async () => {
        finish();
      });
      const removeOff = () =>
        (
          screen.queryByRole("button", {
            name: t("webhooks.remove", { name: "Team" }),
          }) as HTMLButtonElement | null
        )?.disabled;
      await settle(() => removeOff() === false);
      expect(during).toBe(true);
    },
  );

  // #5323: a toggle during an in-flight save sends a second edit for the same webhook, and a refusal of either lands on the wrong line.
  test.each([
    ["en", "Save changes", "Name", "Webhook URL"],
    ["pt-BR", "Salvar alterações", "Nome", "URL do webhook"],
  ] as const)(
    "while a save is out every Enable and Disable is off, and it is back when the save ends (%s, #5323)",
    async (lang, saveChanges, nameLabel, urlLabel) => {
      const { store } = await open(lang);
      const t = store.i18n.t;
      await fill(nameLabel, "Team");
      await fill(urlLabel, `${SECRET}Team`);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("checkbox", { name: lang === "en" ? "Needs you" : "Precisa de você" }),
        );
      });
      await click(t("webhooks.save"));
      await settle(() => store.webhooks.targets.list().length === 1);
      let finish: () => void = () => {};
      store.webhooks.edit = () =>
        new Promise((resolve) => {
          finish = () => resolve(undefined as never);
        }) as never;
      await click(t("webhooks.edit", { name: "Team" }));
      await fill(urlLabel, "http://example.com/h");
      await click(saveChanges);
      const toggle = screen.queryByRole("button", {
        name: t("webhooks.disable", { name: "Team" }),
      });
      expect(toggle).not.toBeNull();
      const during = (toggle as HTMLButtonElement).disabled;
      await act(async () => {
        finish();
      });
      const toggleOff = () =>
        (
          screen.queryByRole("button", {
            name: t("webhooks.disable", { name: "Team" }),
          }) as HTMLButtonElement | null
        )?.disabled;
      await settle(() => toggleOff() === false);
      expect(during).toBe(true);
    },
  );

  test("saving an edit clears the last test result of that webhook", async () => {
    await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Test Team" }) !== null);
    await click("Test Team");
    await settle(() => screen.queryByText(/^Sent: HTTP 200 at /) !== null);
    await click("Edit Team");
    await fill("Webhook URL", "https://hooks.slack.com/services/T111/B111/OTHER");
    await click("Save changes");
    await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    expect(screen.queryByText(/^Sent: HTTP 200 at /)).toBeNull();
  });

  test("on edit the signing secret and the token say that an empty value keeps the stored one", async () => {
    await open("en");
    await fill("Name", "Hook");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "generic" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    // Adding: nothing is kept yet, so no such help.
    expect(screen.queryByText("Leave empty to keep the current secret")).toBeNull();
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Edit Hook" }) !== null);
    await click("Edit Hook");
    expect(screen.queryByText("Leave empty to keep the current secret")).not.toBeNull();
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "ntfy" } });
    });
    expect(screen.queryByText("Leave empty to keep the current token")).not.toBeNull();
    expect(screen.queryByText("Leave empty to keep the current secret")).toBeNull();
  });

  test("Cancel in the remove question keeps the webhook", async () => {
    const { store } = await open("en");
    await fill("Name", "Team");
    await fill("Webhook URL", SECRET);
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByRole("button", { name: "Remove Team" }) !== null);
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    });
    await settle(() => screen.queryByRole("alertdialog") === null);
    expect(store.webhooks.targets.list()).toHaveLength(1);
  });

  test("an ntfy target asks for its topic URL and an optional access token, says the server must be public, and posts to the server's root (#263)", async () => {
    const { store, sent } = await open("en");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Type"), { target: { value: "ntfy" } });
    });
    expect(screen.queryByLabelText("Topic URL")).not.toBeNull();
    expect(screen.queryByText(/must be reachable from the internet/)).not.toBeNull();
    await fill("Name", "Phone");
    await fill("Topic URL", "https://ntfy.sh/fd-alerts");
    await fill("Access token (optional)", "tk_abc123");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
    });
    await click("Save webhook");
    await settle(() => screen.queryByText("Phone") !== null);
    expect(store.webhooks.targets.list().map((t) => t.type)).toEqual(["ntfy"]);
    expect(document.body.textContent).not.toContain("tk_abc123");
    await click("Test Phone");
    await settle(() => sent.length === 1);
    expect(sent).toEqual(["https://93.184.216.34/"]);
  });

  test("an ntfy URL with more than a topic, or a token of another shape, is refused in words (pt-BR)", async () => {
    await open("pt-BR");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Tipo"), { target: { value: "ntfy" } });
    });
    expect(screen.queryByLabelText("URL do tópico")).not.toBeNull();
    await fill("Nome", "Celular");
    await fill("URL do tópico", "https://ntfy.sh/a/b");
    await act(async () => {
      fireEvent.click(screen.getByRole("checkbox", { name: "Precisa de você" }));
    });
    await click("Salvar webhook");
    await settle(() => screen.queryByText(/Use o endereço de um tópico/) !== null);
    await fill("URL do tópico", "https://ntfy.sh/ok");
    await fill("Token de acesso (opcional)", "tk com espaço");
    await click("Salvar webhook");
    await settle(() => screen.queryByText(/não é um token de acesso do ntfy/) !== null);
    expect(screen.queryByText(/não é um token de acesso do ntfy/)).not.toBeNull();
  });
});

/** #2677: what a person who cannot see the list hears and where the focus goes after each action. */
const NAMES = {
  en: { name: "Name", url: "Webhook URL", needs: "Needs you", save: "Save webhook" },
  "pt-BR": {
    name: "Nome",
    url: "URL do webhook",
    needs: "Precisa de você",
    save: "Salvar webhook",
  },
} as const;

async function addNamed(lang: "en" | "pt-BR", name: string) {
  const says = NAMES[lang];
  await fill(says.name, name);
  await fill(says.url, SECRET);
  await act(async () => {
    fireEvent.click(screen.getByRole("checkbox", { name: says.needs }));
  });
  await click(says.save);
  await settle(() => screen.queryByText(name) !== null);
}

/** A boolean: a failed diff of two DOM nodes can take gigabytes. */
const hasFocus = (el: HTMLElement) => document.activeElement === el;
const said = (text: string) => screen.queryByText(text)?.tagName === "OUTPUT";

describe("webhook-ui: focus and words after each row action (#2677)", () => {
  test("Edit puts the focus in the form's first field, which names the webhook it edits", async () => {
    await open("en");
    await addNamed("en", "Team");
    await click("Edit Team");
    await settleMaybe(() => hasFocus(screen.getByLabelText("Name")));
    expect(hasFocus(screen.getByLabelText("Name"))).toBe(true);
    expect(screen.queryByRole("form", { name: "Edit Team" })).not.toBeNull();
  });

  test("a saved edit says so and returns the focus to that row's Edit button", async () => {
    await open("en");
    await addNamed("en", "Team");
    await click("Edit Team");
    await fill("Name", "Ops");
    await click("Save changes");
    await settleMaybe(() => said("Ops saved"));
    expect(said("Ops saved")).toBe(true);
    expect(hasFocus(screen.getByRole("button", { name: "Edit Ops" }))).toBe(true);
  });

  for (const lang of ["en", "pt-BR"] as const) {
    const words =
      lang === "en"
        ? { off: "Disable Team", on: "Enable Team", wasOff: "Team disabled", wasOn: "Team enabled" }
        : {
            off: "Desativar Team",
            on: "Ativar Team",
            wasOff: "Team desativado",
            wasOn: "Team ativado",
          };
    test(`Enable and Disable say what happened and keep the focus on the button (${lang})`, async () => {
      await open(lang);
      await addNamed(lang, "Team");
      await act(async () => {
        screen.getByRole("button", { name: words.off }).focus();
      });
      await click(words.off);
      await settleMaybe(() => said(words.wasOff));
      expect(said(words.wasOff)).toBe(true);
      expect(hasFocus(screen.getByRole("button", { name: words.on }))).toBe(true);
      await click(words.on);
      await settleMaybe(() => said(words.wasOn));
      expect(said(words.wasOn)).toBe(true);
      expect(hasFocus(screen.getByRole("button", { name: words.off }))).toBe(true);
    });
  }

  test("Remove says which webhook went and moves the focus to the next row's first button", async () => {
    await open("en");
    await addNamed("en", "Team");
    await addNamed("en", "Ops");
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    await settleMaybe(() => said("Team removed"));
    expect(said("Team removed")).toBe(true);
    await settleMaybe(() => hasFocus(screen.getByRole("button", { name: "Test Ops" })));
    expect(hasFocus(screen.getByRole("button", { name: "Test Ops" }))).toBe(true);
  });

  test("removing the last webhook leaves the focus in the Add form's first field (pt-BR)", async () => {
    await open("pt-BR");
    await addNamed("pt-BR", "Team");
    await click("Remover Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remover" }));
    });
    await settleMaybe(() => said("Team removido"));
    expect(said("Team removido")).toBe(true);
    await settleMaybe(() => hasFocus(screen.getByLabelText("Nome")));
    expect(hasFocus(screen.getByLabelText("Nome"))).toBe(true);
  });

  test("a toggle that fails says so in an alert and changes nothing", async () => {
    const { store } = await open("en");
    await addNamed("en", "Team");
    (store.webhooks as { edit: unknown }).edit = async () => {
      throw new Error("vault locked");
    };
    await click("Disable Team");
    await settleMaybe(() => screen.queryByRole("alert") !== null);
    expect(screen.queryByRole("alert")?.textContent).toBe("Could not change Team. Try again.");
    expect(screen.queryByRole("button", { name: "Disable Team" })).not.toBeNull();
  });

  test("a webhook that is already gone says so when it is toggled (pt-BR)", async () => {
    const { store } = await open("pt-BR");
    await addNamed("pt-BR", "Team");
    (store.webhooks as { edit: unknown }).edit = async () => {
      throw new WebhookTargetError("not_found");
    };
    await click("Desativar Team");
    await settleMaybe(() => screen.queryByRole("alert") !== null);
    expect(screen.queryByRole("alert")?.textContent).toBe("Esse webhook não existe mais.");
  });

  test("a remove that fails keeps the row and says so in an alert", async () => {
    const { store } = await open("en");
    await addNamed("en", "Team");
    store.webhooks.targets.remove = async () => {
      throw new Error("vault locked");
    };
    await click("Remove Team");
    const dialog = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    await settleMaybe(() => screen.queryByRole("alert") !== null);
    expect(screen.queryByRole("alert")?.textContent).toBe("Could not remove Team. Try again.");
    expect(screen.queryByRole("button", { name: "Remove Team" })).not.toBeNull();
    expect(said("Team removed")).toBe(false);
  });

  describe("a half-typed form is not dropped without asking (#4404)", () => {
    const addTeam = async () => {
      await fill("Name", "Team");
      await fill("Webhook URL", SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: "Edit Team" }) !== null);
    };
    const nameValue = () => (screen.getByLabelText("Name") as HTMLInputElement).value;
    const discardAsked = () => screen.queryByRole("alertdialog") !== null;

    test("Edit on a row asks before it replaces text typed in the Add form; Cancel keeps the text, Discard loads the row", async () => {
      await open("en");
      await addTeam();
      await fill("Name", "Half typed");
      await click("Edit Team");
      await settleMaybe(discardAsked);
      expect(discardAsked()).toBe(true);
      const dialog = screen.getByRole("alertdialog");
      expect(
        within(dialog).queryByText("Discard what you typed in this form? It will be lost."),
      ).not.toBeNull();
      await act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      });
      await settle(() => !discardAsked());
      expect(nameValue()).toBe("Half typed");
      await click("Edit Team");
      await settleMaybe(discardAsked);
      expect(discardAsked()).toBe(true);
      const again = screen.getByRole("alertdialog");
      await act(async () => {
        fireEvent.click(within(again).getByRole("button", { name: "Discard" }));
      });
      await settle(() => nameValue() === "Team");
      expect(screen.queryByRole("heading", { name: "Edit Team" })).not.toBeNull();
    });

    test("Cancel on an edit with a changed field asks; Discard closes the edit, keeping the stored webhook", async () => {
      await open("en");
      await addTeam();
      await click("Edit Team");
      await fill("Name", "Renamed");
      await click("Cancel");
      await settleMaybe(discardAsked);
      expect(discardAsked()).toBe(true);
      const dialog = screen.getByRole("alertdialog");
      await act(async () => {
        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      });
      await settle(() => !discardAsked());
      expect(nameValue()).toBe("Renamed");
      await click("Cancel");
      await settleMaybe(discardAsked);
      expect(discardAsked()).toBe(true);
      const again = screen.getByRole("alertdialog");
      await act(async () => {
        fireEvent.click(within(again).getByRole("button", { name: "Discard" }));
      });
      await settle(() => nameValue() === "");
      expect(screen.queryByText("Team")).not.toBeNull();
    });

    test("an empty Add form and an edit with nothing changed act at once, with no question", async () => {
      await open("en");
      await addTeam();
      await click("Edit Team");
      expect(nameValue()).toBe("Team");
      expect(discardAsked()).toBe(false);
      await click("Cancel");
      expect(discardAsked()).toBe(false);
      expect(nameValue()).toBe("");
    });

    test("the question is in Portuguese too", async () => {
      await open("pt-BR");
      await addSlack();
      await settle(() => screen.queryByRole("button", { name: "Editar Team" }) !== null);
      await fill("Nome", "Metade");
      await click("Editar Team");
      await settleMaybe(discardAsked);
      expect(discardAsked()).toBe(true);
      const dialog = screen.getByRole("alertdialog");
      expect(
        within(dialog).queryByText(
          "Descartar o que você digitou neste formulário? Isso será perdido.",
        ),
      ).not.toBeNull();
      expect(within(dialog).queryByRole("button", { name: "Descartar" })).not.toBeNull();
    });
  });

  describe("the intro names ntfy and Test says why it cannot run (#4403)", () => {
    test("the intro names ntfy in both languages", async () => {
      await open("en");
      expect(screen.queryByText(/Slack, Discord, ntfy/)).not.toBeNull();
      cleanup();
      await open("pt-BR");
      expect(screen.queryByText(/Slack, ao Discord, ao ntfy/)).not.toBeNull();
    });

    test("with no online host that can post, Test is off and points at the notice that says why", async () => {
      await open("en", { legacy: true });
      await fill("Name", "Team");
      await fill("Webhook URL", SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: "Test Team" }) !== null);
      const test = screen.getByRole("button", { name: "Test Team" }) as HTMLButtonElement;
      expect(test.disabled).toBe(true);
      const reason = document.getElementById(test.getAttribute("aria-describedby") ?? "none");
      expect(reason?.textContent).toBe(
        "No online host can post right now. Messages wait and are retried.",
      );
      // The other row buttons still work.
      expect(
        (screen.getByRole("button", { name: "Edit Team" }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });

    test("with an online host Test stays on and has no reason", async () => {
      await open("en");
      await fill("Name", "Team");
      await fill("Webhook URL", SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: "Test Team" }) !== null);
      const test = screen.getByRole("button", { name: "Test Team" }) as HTMLButtonElement;
      expect(test.disabled).toBe(false);
      expect(test.getAttribute("aria-describedby")).toBeNull();
    });
  });

  describe("the address field can be shown, and is hidden again (#4402)", () => {
    const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
    const add = async (name: string) => {
      await fill("Name", name);
      await fill("Webhook URL", SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: `Edit ${name}` }) !== null);
    };

    test("the address starts hidden; Show reveals it, Hide hides it, and the control's name flips", async () => {
      await open("en");
      await fill("Webhook URL", SECRET);
      expect(field("Webhook URL").type).toBe("password");
      expect(screen.queryByRole("button", { name: "Show Webhook URL" })).not.toBeNull();
      await click("Show Webhook URL");
      expect(field("Webhook URL").type).toBe("text");
      expect(field("Webhook URL").value).toBe(SECRET);
      expect(screen.queryByRole("button", { name: "Show Webhook URL" })).toBeNull();
      await click("Hide Webhook URL");
      expect(field("Webhook URL").type).toBe("password");
    });

    test("an ntfy topic URL and the signing secret have the control too", async () => {
      await open("en");
      await act(async () => {
        fireEvent.change(screen.getByLabelText("Type"), { target: { value: "ntfy" } });
      });
      expect(screen.queryByRole("button", { name: "Show Topic URL" })).not.toBeNull();
      await click("Show Topic URL");
      expect(field("Topic URL").type).toBe("text");
      await click("Show Access token (optional)");
      expect(field("Access token (optional)").type).toBe("text");
    });

    test("the control is named in Portuguese", async () => {
      await open("pt-BR");
      expect(screen.queryByRole("button", { name: "Mostrar URL do webhook" })).not.toBeNull();
      await click("Mostrar URL do webhook");
      expect(screen.queryByRole("button", { name: "Ocultar URL do webhook" })).not.toBeNull();
    });

    test("a saved, cancelled or switched form hides the address again", async () => {
      await open("en");
      await add("One");
      await add("Two");
      await fill("Name", "Three");
      await fill("Webhook URL", SECRET);
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Needs you" }));
      });
      expect(screen.queryByRole("button", { name: "Show Webhook URL" })).not.toBeNull();
      await click("Show Webhook URL");
      await click("Save webhook");
      await settle(() => screen.queryByRole("button", { name: "Edit Three" }) !== null);
      expect(screen.queryByRole("button", { name: "Show Webhook URL" })).not.toBeNull();
      expect(field("Webhook URL").type).toBe("password");
      await click("Edit One");
      await click("Show Webhook URL");
      await click("Edit Two");
      expect(field("Webhook URL").type).toBe("password");
      await click("Show Webhook URL");
      await click("Cancel");
      expect(field("Webhook URL").type).toBe("password");
      expect(screen.queryByRole("button", { name: "Show Webhook URL" })).not.toBeNull();
    });

    test("a revealed field is kept from the spellchecker, and switching the type hides it again", async () => {
      await open("en");
      expect(field("Webhook URL").getAttribute("spellcheck")).toBe("false");
      await click("Show Webhook URL");
      expect(field("Webhook URL").type).toBe("text");
      expect(field("Webhook URL").getAttribute("spellcheck")).toBe("false");
      await act(async () => {
        fireEvent.change(screen.getByLabelText("Type"), { target: { value: "ntfy" } });
      });
      expect(field("Topic URL").type).toBe("password");
      expect(screen.queryByRole("button", { name: "Show Topic URL" })).not.toBeNull();
    });
  });
});
