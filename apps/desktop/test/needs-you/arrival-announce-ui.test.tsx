import { afterEach, describe, expect, test } from "bun:test";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, render } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

afterEach(() => cleanup());

/**
 * Issue #5455: a request that arrives while Needs you is open is spoken by a status that was
 * already in the page, also when the queue was empty; the person's own answer says nothing.
 */
const SAID = {
  en: { one: "1 request waiting for you", many: "2 requests waiting for you" },
  "pt-BR": { one: "1 pedido espera por você", many: "2 pedidos esperam por você" },
};

const host = (ids: string[]) => ({
  id: "h",
  name: "alfa",
  status: "online",
  sessions: [
    {
      id: "s1",
      name: "Backend tests",
      cwd: "/p",
      status: "idle",
      pendingPermissions: ids.map((id) => ({
        requestId: id,
        toolName: "Bash",
        input: { command: `echo ${id}` },
        createdAt: "2026-11-04T13:00:00Z",
      })),
    },
  ],
});

async function mount(lang: "en" | "pt-BR", waiting: string[]) {
  const store = new AppStore(memoryPlatform(false, lang).platform);
  render(<App store={store} />);
  await act(async () => {
    store.router.push({ name: "needs-you" });
  });
  const update = (ids: string[]) =>
    act(async () =>
      (store as unknown as { update(p: object): void }).update({ hosts: [host(ids)] }),
    );
  await update(waiting);
  return { update };
}

const statuses = () => document.querySelectorAll("output[data-slot='needs-you-status']");
const said = () => Array.from(statuses(), (node) => node.textContent ?? "").join("|");
const rowCount = () => document.querySelectorAll("main li button").length;

describe.each(["en", "pt-BR"] as const)("needs-you arrival announcement (%s)", (lang) => {
  test("a request on an empty queue, then a second, are spoken by the status that was already there", async () => {
    const { update } = await mount(lang, []);
    expect(statuses().length).toBe(1);
    expect(said()).toBe("");
    statuses()[0]?.setAttribute("data-mark", "first");
    await update(["r1"]);
    await settle(() => said() === SAID[lang].one, 3000, "the status naming one request");
    await update(["r1", "r2"]);
    await settle(() => said() === SAID[lang].many, 3000, "the status naming two requests");
    await update(["r1"]);
    await settle(() => said() === "", 3000, "the status cleared by an answer");
    expect(
      document.querySelectorAll("output[data-slot='needs-you-status'][data-mark='first']").length,
    ).toBe(1);
  });

  test("opening the page with requests waiting, and answering one, say nothing", async () => {
    const { update } = await mount(lang, ["r1", "r2", "r3"]);
    await settle(() => rowCount() === 3, 3000, "the three rows");
    expect(statuses().length).toBe(1);
    expect(said()).toBe("");
    await update(["r1", "r2"]);
    await settle(() => rowCount() === 2, 3000, "the two rows left");
    expect(said()).toBe("");
  });
});
