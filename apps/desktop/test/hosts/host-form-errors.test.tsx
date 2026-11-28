import { afterEach, describe, expect, test } from "bun:test";
import { en } from "../../src/i18n/en.ts";
import { translator } from "../../src/i18n/index.ts";
import { ptBR } from "../../src/i18n/pt-BR.ts";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { HostForm } = await import("../../src/features/hosts/host-form.tsx");

afterEach(cleanup);

/** What each refused field says, in plain words that name it (issue #2585). */
const SAYS = {
  en: {
    name: "Fill in the name.",
    address: "Fill in the address.",
    token: "Fill in the token.",
    port: "The port must be a number from 1 to 65535.",
    nameTaken: "Another host, My PC, already has this name.",
    addressTaken: "My PC already uses this address and port.",
    badAddress:
      "Enter the address alone, such as 100.64.0.1 or my-host.local: the port goes in its own field.",
  },
  "pt-BR": {
    name: "Preencha o nome.",
    address: "Preencha o endereço.",
    token: "Preencha o token.",
    port: "A porta deve ser um número de 1 a 65535.",
    nameTaken: "Outro host, My PC, já tem esse nome.",
    addressTaken: "My PC já usa esse endereço e porta.",
    badAddress:
      "Informe só o endereço, como 100.64.0.1 ou meu-host.local: a porta tem o próprio campo.",
  },
} as const;

/** The one host the list already holds, for the duplicate checks (#3884). */
const LISTED = [{ name: "My PC", url: "ws://100.64.0.1:7420/v1/ws" }];

function form(lang: "en" | "pt-BR", error: string | null = null, hosts = LISTED) {
  const submitted: unknown[] = [];
  const ui = (error: string | null) => (
    <TContext.Provider value={translator(lang)}>
      <HostForm error={error} hosts={hosts} onSubmit={(draft) => submitted.push(draft)} />
    </TContext.Provider>
  );
  const view = render(ui(error));
  return { submitted, again: (next: string | null) => view.rerender(ui(next)) };
}

async function submit(label: string) {
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: label }) as HTMLElement);
  });
}

/** The text a control's aria-describedby points to. */
function described(control: HTMLElement | null): string {
  const ids = control?.getAttribute("aria-describedby")?.split(" ") ?? [];
  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
}

for (const [lang, t] of [
  ["en", en],
  ["pt-BR", ptBR],
] as const) {
  const says = SAYS[lang];
  const field = (label: string) => screen.queryByLabelText(label) as HTMLInputElement | null;
  const fill = async (label: string, value: string) => {
    await act(async () => {
      fireEvent.change(field(label) as HTMLElement, { target: { value } });
    });
  };
  const invalid = (label: string) => field(label)?.getAttribute("aria-invalid") === "true";

  describe(`host-form-errors (${lang}): a refused field says what is wrong with it (issue #2585)`, () => {
    test("each empty field is marked and names itself in its own message", async () => {
      form(lang);
      await submit(t.hostForm.submit);
      expect([invalid(t.hostForm.name), described(field(t.hostForm.name))]).toEqual([
        true,
        says.name,
      ]);
      expect([invalid(t.hostForm.address), described(field(t.hostForm.address))]).toEqual([
        true,
        says.address,
      ]);
      expect([invalid(t.hostForm.token), described(field(t.hostForm.token))]).toEqual([
        true,
        says.token,
      ]);
      expect(invalid(t.hostForm.port)).toBe(false);
    });

    test("a field that is filled in is not marked", async () => {
      form(lang);
      await fill(t.hostForm.name, "pc");
      await submit(t.hostForm.submit);
      expect(invalid(t.hostForm.name)).toBe(false);
      expect(invalid(t.hostForm.address)).toBe(true);
    });

    test("a port that is not a number from 1 to 65535 marks the port only", async () => {
      const page = form(lang);
      await fill(t.hostForm.name, "pc");
      await fill(t.hostForm.address, "127.0.0.1");
      await fill(t.hostForm.token, "abc");
      await fill(t.hostForm.port, "99999");
      await submit(t.hostForm.submit);
      expect([invalid(t.hostForm.port), described(field(t.hostForm.port))]).toEqual([
        true,
        says.port,
      ]);
      expect(invalid(t.hostForm.name)).toBe(false);
      expect(page.submitted).toEqual([]);
    });

    test("a refused submit puts the focus on the first field with an error", async () => {
      form(lang);
      await fill(t.hostForm.name, "pc");
      await submit(t.hostForm.submit);
      // A boolean: a failed diff of two DOM nodes can take gigabytes.
      expect(document.activeElement === field(t.hostForm.address)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    });

    test("editing a field clears its own error and leaves the others", async () => {
      form(lang);
      await submit(t.hostForm.submit);
      await fill(t.hostForm.name, "p");
      expect(invalid(t.hostForm.name)).toBe(false);
      expect(screen.queryByText(says.name) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      expect(invalid(t.hostForm.address)).toBe(true);
      expect(screen.queryByText(says.address)).not.toBeNull();
    });

    test("a form that is complete is sent with no error on any field", async () => {
      const page = form(lang);
      await fill(t.hostForm.name, "pc");
      await fill(t.hostForm.address, "127.0.0.1");
      await fill(t.hostForm.token, "abc");
      await submit(t.hostForm.submit);
      expect(page.submitted).toHaveLength(1);
      expect(
        invalid(t.hostForm.name) || invalid(t.hostForm.address) || invalid(t.hostForm.token),
      ).toBe(false);
    });
  });

  describe(`host-form-errors (${lang}): a name or address another host has (#3884)`, () => {
    const complete = async (patch: { name?: string; address?: string }) => {
      const page = form(lang);
      await fill(t.hostForm.name, patch.name ?? "pc");
      await fill(t.hostForm.address, patch.address ?? "100.64.0.9");
      await fill(t.hostForm.token, "abc");
      await submit(t.hostForm.submit);
      return page;
    };

    test("a name another host has is said on the name field, takes the focus and sends nothing", async () => {
      const page = await complete({ name: " my pc " });
      expect([invalid(t.hostForm.name), described(field(t.hostForm.name))]).toEqual([
        true,
        says.nameTaken,
      ]);
      expect(invalid(t.hostForm.address)).toBe(false);
      expect(document.activeElement === field(t.hostForm.name)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      expect(page.submitted).toEqual([]);
    });

    test("an address and port another host uses is said on the address field and sends nothing", async () => {
      const page = await complete({ address: "100.64.0.1" });
      expect([invalid(t.hostForm.address), described(field(t.hostForm.address))]).toEqual([
        true,
        says.addressTaken,
      ]);
      expect(invalid(t.hostForm.name)).toBe(false);
      expect(page.submitted).toEqual([]);
    });

    test("a name and an address nobody has are sent as before", async () => {
      const page = await complete({});
      expect(page.submitted).toHaveLength(1);
      expect(invalid(t.hostForm.name) || invalid(t.hostForm.address)).toBe(false);
    });
  });

  describe(`host-form-errors (${lang}): an address that is not an address alone (#4546)`, () => {
    const withAddress = async (address: string) => {
      const page = form(lang, null, []);
      await fill(t.hostForm.name, "pc");
      await fill(t.hostForm.address, address);
      await fill(t.hostForm.token, "abc");
      await submit(t.hostForm.submit);
      return page;
    };

    for (const bad of ["100.64.0.1:7420", "my host", "ws://100.64.0.1", "100.64.0.1/x"]) {
      test(`"${bad}" is said on the address field, takes the focus and sends nothing`, async () => {
        const page = await withAddress(bad);
        expect([invalid(t.hostForm.address), described(field(t.hostForm.address))]).toEqual([
          true,
          says.badAddress,
        ]);
        expect(document.activeElement === field(t.hostForm.address)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
        expect(page.submitted).toEqual([]);
      });
    }

    test("an IPv6 address typed in brackets is sent without them", async () => {
      const page = await withAddress(" [fd7a:115c:a1e0::1] ");
      expect(page.submitted).toMatchObject([{ address: "fd7a:115c:a1e0::1" }]);
    });

    for (const good of [
      "100.64.0.9",
      "fd7a:115c:a1e0::1",
      "fd00:0:0::5",
      "my-host.tailnet.ts.net",
    ]) {
      test(`"${good}" is sent to the connection test`, async () => {
        const page = await withAddress(good);
        expect(page.submitted).toHaveLength(1);
        expect(invalid(t.hostForm.address)).toBe(false);
      });
    }
  });

  describe(`host-form-errors (${lang}): the result of the connection test`, () => {
    test("each message of the test is a sentence: a capital letter and a full stop (#3885)", () => {
      const sentences = [
        t.hostForm.probeTimeout,
        t.hostForm.probeRefused,
        t.hostForm.probeUnreachable,
      ];
      expect(
        sentences.map((text) => [
          text.charAt(0) === text.charAt(0).toUpperCase(),
          text.endsWith("."),
        ]),
      ).toEqual([
        [true, true],
        [true, true],
        [true, true],
      ]);
    });

    test("an error of the test stays in one alert line and marks no field", () => {
      form(lang, t.hostForm.probeUnreachable);
      // Texts, not nodes: a failed diff of happy-dom nodes can take gigabytes.
      expect(
        screen.queryAllByText(t.hostForm.probeUnreachable).map((node) => node.textContent),
      ).toHaveLength(1);
      expect(screen.queryByRole("alert")?.textContent).toBe(t.hostForm.probeUnreachable);
      expect(invalid(t.hostForm.token)).toBe(false);
    });

    test("a refused token marks the token field and is said once, there", () => {
      form(lang, t.hostForm.probeRefused);
      expect(invalid(t.hostForm.token)).toBe(true);
      expect(described(field(t.hostForm.token))).toBe(t.hostForm.probeRefused);
      // Texts, not nodes: a failed diff of happy-dom nodes can take gigabytes.
      expect(
        screen.queryAllByText(t.hostForm.probeRefused).map((node) => node.textContent),
      ).toHaveLength(1);
    });

    test("pasting a link that carries a token answers the refused one", async () => {
      form(lang, t.hostForm.probeRefused);
      await fill(t.hostForm.link, "flightdeck://127.0.0.1:46507?name=alfa&token=fresh-token");
      expect(invalid(t.hostForm.token)).toBe(false);
    });

    test("a submit the form itself refuses does not bring the refused-token mark back", async () => {
      form(lang, t.hostForm.probeRefused);
      await fill(t.hostForm.name, "pc");
      await fill(t.hostForm.address, "127.0.0.1");
      await fill(t.hostForm.token, "new");
      await fill(t.hostForm.port, "99999");
      await submit(t.hostForm.submit);
      expect([invalid(t.hostForm.token), invalid(t.hostForm.port)]).toEqual([false, true]);
    });

    test("pasting a link that fills the fields clears their 'fill in' marks", async () => {
      form(lang);
      await submit(t.hostForm.submit);
      expect(invalid(t.hostForm.name)).toBe(true);
      await fill(t.hostForm.link, "flightdeck://127.0.0.1:46507?name=alfa&token=fresh-token");
      expect([
        invalid(t.hostForm.name),
        invalid(t.hostForm.address),
        invalid(t.hostForm.token),
      ]).toEqual([false, false, false]);
    });

    describe("the focus once the test has answered (#4547)", () => {
      /** A complete form is sent, and the test then answers with `error`, as the Add host page does. */
      const answered = async (error: string) => {
        const page = form(lang);
        await fill(t.hostForm.name, "pc");
        await fill(t.hostForm.address, "100.64.0.9");
        await fill(t.hostForm.token, "abc");
        await submit(t.hostForm.submit);
        (document.activeElement as HTMLElement | null)?.blur();
        await act(async () => page.again(error));
      };

      test("a refused token puts the focus on the token field", async () => {
        await answered(t.hostForm.probeRefused);
        expect(document.activeElement === field(t.hostForm.token)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      });

      for (const [name, error] of [
        ["a host that cannot be reached", t.hostForm.probeUnreachable],
        ["a host that does not answer in time", t.hostForm.probeTimeout],
      ] as const) {
        test(`${name} puts the focus on the address field`, async () => {
          await answered(error);
          expect(document.activeElement === field(t.hostForm.address)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
        });
      }

      test("a field the person moved to while the test ran keeps the focus", async () => {
        const page = form(lang);
        await fill(t.hostForm.name, "pc");
        await fill(t.hostForm.address, "100.64.0.9");
        await fill(t.hostForm.token, "abc");
        await submit(t.hostForm.submit);
        act(() => field(t.hostForm.name)?.focus());
        await act(async () => page.again(t.hostForm.probeUnreachable));
        expect(document.activeElement === field(t.hostForm.name)).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      });

      test("an error that was there before any submit does not take the focus", async () => {
        form(lang, t.hostForm.probeUnreachable);
        expect(document.activeElement === field(t.hostForm.address)).toBe(false); // NOSONAR: the boolean keeps a DOM node out of the failure diff
      });
    });

    test("editing the refused token clears that mark", async () => {
      form(lang, t.hostForm.probeRefused);
      await fill(t.hostForm.token, "new");
      expect(invalid(t.hostForm.token)).toBe(false);
      expect(screen.queryByText(t.hostForm.probeRefused) === null).toBe(true); // NOSONAR: the boolean keeps a DOM node out of the failure diff
    });
  });
}
