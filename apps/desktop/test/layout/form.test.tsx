import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { InstantClock } from "../in-flight-clock.tsx";

registerDom();
const { cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { Field, Form, FormActions, NativeSelect } = await import("../../src/shared/layout/form.tsx");

afterEach(cleanup);

const formOf = (container: HTMLElement) => container.querySelector("form");

describe("form-layout: Form", () => {
  test("is a real form: submitting runs onSubmit once and the page does not navigate", () => {
    let submitted = 0;
    const { container } = render(
      <Form onSubmit={() => submitted++}>
        <input aria-label="nome" />
        <FormActions submit="Salvar" />
      </Form>,
    );
    const form = formOf(container);
    expect(form).not.toBeNull();
    const notPrevented = fireEvent.submit(form as HTMLFormElement);
    expect(submitted).toBe(1);
    expect(notPrevented).toBe(false);
  });

  test("the primary button is the only submit button, and Cancelar never submits (so Enter cannot trigger it)", () => {
    const { container } = render(
      <Form onSubmit={() => {}}>
        <textarea aria-label="texto" />
        <FormActions submit="Criar" cancel="Cancelar" onCancel={() => {}} />
      </Form>,
    );
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => [b.textContent, b.type])).toEqual([
      ["Cancelar", "button"],
      ["Criar", "submit"],
    ]);
    // A textarea stays a textarea: Enter in it adds a line, only inputs submit with Enter.
    expect(container.querySelector("form textarea")).not.toBeNull();
  });

  test("the layout follows where the form lives: a page is as wide as a reading column, a dialog fills its body", () => {
    const page = render(
      <Form onSubmit={() => {}} variant="page">
        <FormActions submit="Ok" />
      </Form>,
    );
    expect(formOf(page.container)?.getAttribute("data-variant")).toBe("page");
    expect(formOf(page.container)?.className).toContain("max-w-xl");
    cleanup();
    const dialog = render(
      <Form onSubmit={() => {}} variant="dialog">
        <FormActions submit="Ok" />
      </Form>,
    );
    expect(formOf(dialog.container)?.getAttribute("data-variant")).toBe("dialog");
    expect(formOf(dialog.container)?.className).not.toContain("max-w-xl");
  });

  test("an inline form sits inside a panel: it fills the panel, with no border or padding of its own", () => {
    const { container } = render(
      <Form onSubmit={() => {}} variant="inline">
        <FormActions submit="Ok" />
      </Form>,
    );
    const form = formOf(container);
    expect(form?.getAttribute("data-variant")).toBe("inline");
    expect(form?.className).toContain("w-full");
    expect(form?.className).not.toContain("border");
    expect(form?.className).not.toContain("max-w");
    expect(container.querySelector("[data-actions]")?.className).toContain("justify-start");
  });

  test("the buttons sit at the end of a dialog and at the left edge of the fields on a page, primary last in both", () => {
    const row = (variant: "page" | "dialog" | "panel") => {
      const { container } = render(
        <Form onSubmit={() => {}} variant={variant}>
          <FormActions submit="Salvar" cancel="Cancelar" onCancel={() => {}} />
        </Form>,
      );
      const actions = container.querySelector("[data-actions]");
      expect(actions).not.toBeNull();
      const labels = [...(actions?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
      const className = actions?.className ?? "";
      cleanup();
      return { className, labels };
    };
    expect(row("dialog").className).toContain("justify-end");
    expect(row("page").className).toContain("justify-start");
    expect(row("panel").className).toContain("justify-start");
    for (const variant of ["page", "dialog", "panel"] as const) {
      expect(row(variant).labels).toEqual(["Cancelar", "Salvar"]);
    }
  });
});

describe("form-layout: Field", () => {
  test("the label is above its control and bound to it by id", () => {
    render(
      <Form onSubmit={() => {}}>
        <Field label="Nome">{(control) => <input {...control} />}</Field>
        <Field label="Descrição">{(control) => <input {...control} />}</Field>
      </Form>,
    );
    const nome = screen.queryByLabelText("Nome") as HTMLInputElement | null;
    const descricao = screen.queryByLabelText("Descrição") as HTMLInputElement | null;
    expect(nome).not.toBeNull();
    expect(descricao).not.toBeNull();
    expect(nome?.id).not.toBe("");
    expect(nome?.id).not.toBe(descricao?.id);
    const label = screen.queryByText("Nome");
    expect(label?.tagName).toBe("LABEL");
    // Label first, control after it: labels above fields, never beside them.
    expect(
      (label?.compareDocumentPosition(nome as Node) ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("help text is read with the control, and an error is an alert that marks the control invalid", () => {
    render(
      <Form onSubmit={() => {}}>
        <Field label="Porta" help="Entre 1 e 65535" error="Porta fora da faixa">
          {(control) => <input {...control} />}
        </Field>
        <Field label="Host">{(control) => <input {...control} />}</Field>
      </Form>,
    );
    const porta = screen.queryByLabelText("Porta") as HTMLInputElement;
    const help = screen.queryByText("Entre 1 e 65535");
    const error = screen.queryByRole("alert");
    expect(help).not.toBeNull();
    expect(error?.textContent).toBe("Porta fora da faixa");
    const described = (porta.getAttribute("aria-describedby") ?? "").split(" ");
    expect(described).toContain(help?.id ?? "?");
    expect(described).toContain(error?.id ?? "?");
    expect(porta.getAttribute("aria-invalid")).toBe("true");
    const host = screen.queryByLabelText("Host") as HTMLInputElement;
    expect(host.getAttribute("aria-invalid")).toBeNull();
    expect(host.getAttribute("aria-describedby")).toBeNull();
  });

  // #1244: a card's "Add a blocker" select, sized to its longest card title, pushed its row past
  // the card at a narrow window. In a row, a field's box shrinks below what it holds.
  test("in a row, the field's box may shrink below its control's width", () => {
    const { container } = render(
      <Field label="Bloqueio">{(control) => <input {...control} />}</Field>,
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box.className.split(" ")).toContain("min-w-0");
  });
});

describe("form-layout: a disabled primary button says why", () => {
  test("the reason shows under the buttons and is linked to the button; it goes away when the form is ready", () => {
    const view = render(
      <Form onSubmit={() => {}}>
        <FormActions submit="Criar" disabled disabledReason="Escolha um nome primeiro" />
      </Form>,
    );
    const button = screen.queryByRole("button", { name: "Criar" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const reason = screen.queryByText("Escolha um nome primeiro");
    expect(reason).not.toBeNull();
    expect(button.getAttribute("aria-describedby")).toBe(reason?.id ?? "?");
    view.rerender(
      <Form onSubmit={() => {}}>
        <FormActions submit="Criar" disabledReason="Escolha um nome primeiro" />
      </Form>,
    );
    expect(screen.queryByText("Escolha um nome primeiro")).toBeNull();
    expect((screen.queryByRole("button", { name: "Criar" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});

describe("form-layout: a step back in a wizard", () => {
  test("extra buttons sit between the cancel and the primary, so the primary stays last", () => {
    const { container } = render(
      <Form onSubmit={() => {}} variant="dialog">
        <FormActions
          submit="Próximo"
          cancel="Cancelar"
          onCancel={() => {}}
          extra={<button type="button">Voltar</button>}
        />
      </Form>,
    );
    const labels = [...container.querySelectorAll("[data-actions] button")].map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(["Cancelar", "Voltar", "Próximo"]);
  });
});

describe("form-layout: a primary that is working", () => {
  test("busy disables the primary at once, marks it aria-busy and shows a spinner", () => {
    const { container } = render(
      <InstantClock>
        <Form onSubmit={() => {}}>
          <FormActions submit="Conectar" busy />
        </Form>
      </InstantClock>,
    );
    const primary = screen.queryByRole("button", { name: /Conectar/ }) as HTMLButtonElement;
    expect(primary.disabled).toBe(true);
    expect(primary.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector("[data-actions] svg.animate-spin")).not.toBeNull();
  });

  // A browser drops the focus of a button that becomes disabled; happy-dom keeps it, so the test blurs the button as the press ends.
  const pressAndFinish = (toField: boolean) => {
    const form = (busy: boolean) => (
      <InstantClock>
        <Form onSubmit={() => {}}>
          <input aria-label="nome" />
          <FormActions submit="Criar" busy={busy} />
        </Form>
      </InstantClock>
    );
    const view = render(form(false));
    const primary = screen.queryByRole("button", { name: "Criar" }) as HTMLButtonElement;
    primary.focus();
    fireEvent.click(primary);
    primary.blur();
    view.rerender(form(true));
    const field = screen.queryByLabelText("nome") as HTMLInputElement;
    if (toField) field.focus();
    view.rerender(form(false));
    return { primary, field };
  };

  test("the focus returns to the primary when the work ends and it was pressed (#4570)", () => {
    const { primary } = pressAndFinish(false);
    expect(document.activeElement === primary).toBe(true);
  });

  test("a focus that went to another field while busy stays there (#4570)", () => {
    const { field } = pressAndFinish(true);
    expect(document.activeElement === field).toBe(true);
  });

  test("not busy: the primary is enabled, not aria-busy and has no spinner", () => {
    const { container } = render(
      <Form onSubmit={() => {}}>
        <FormActions submit="Conectar" />
      </Form>,
    );
    const primary = screen.queryByRole("button", { name: "Conectar" }) as HTMLButtonElement;
    expect(primary.disabled).toBe(false);
    expect(primary.getAttribute("aria-busy")).toBeNull();
    expect(container.querySelector("svg.animate-spin")).toBeNull();
  });
});

describe("form-layout: NativeSelect", () => {
  const classesOf = (props: { inline?: boolean; compact?: boolean }) => {
    const { container } = render(
      <NativeSelect aria-label="lista" {...props}>
        <option>a</option>
      </NativeSelect>,
    );
    return (container.querySelector("select") as HTMLSelectElement).className.split(" ");
  };

  test("fills its row by default, at the height of an Input", () => {
    const classes = classesOf({});
    expect(classes).toContain("w-full");
    expect(classes).toContain("h-9");
    expect(classes).toContain("text-sm");
  });

  test("inline sizes it to its options, not to the row", () => {
    const classes = classesOf({ inline: true });
    expect(classes).toContain("w-auto");
    expect(classes).not.toContain("w-full");
    expect(classes).toContain("h-9");
  });

  test("inline never grows past its box: a long option is cut, not the row widened (#1244)", () => {
    expect(classesOf({ inline: true })).toContain("max-w-full");
    expect(classesOf({ inline: true, compact: true })).toContain("max-w-full");
  });

  test("compact is the toolbar height and text, and still fills the row alone", () => {
    const classes = classesOf({ compact: true });
    expect(classes).toContain("h-8");
    expect(classes).toContain("text-xs");
    expect(classes).not.toContain("h-9");
    expect(classes).not.toContain("text-sm");
    expect(classes).toContain("w-full");
  });

  test("a toolbar select is inline and compact together", () => {
    const classes = classesOf({ inline: true, compact: true });
    expect(classes).toContain("w-auto");
    expect(classes).toContain("h-8");
  });
});

// #731: a long page form (New session) put its primary below the window. A sticky FormActions
// stays at the bottom of the page's scroller, over the fields that scroll under it, and the
// scroller keeps a focused field clear of it (WCAG 2.4.11, focus not obscured).
describe("form-layout: actions that stay in reach", () => {
  const css = readStyles(join(import.meta.dir, "../../src/styles.css"));
  const rule = (head: string) => {
    const at = css.indexOf(head);
    return at < 0 ? "" : css.slice(at, css.indexOf("\n}", at));
  };

  test("sticky pins the buttons to the bottom of the scroller; without it they stay in the flow", () => {
    const wrapper = (sticky: boolean) => {
      const { container } = render(
        <Form onSubmit={() => {}}>
          <FormActions submit="Criar" sticky={sticky} />
        </Form>,
      );
      const box = container.querySelector("[data-actions]")?.parentElement;
      const out = {
        marked: box?.hasAttribute("data-sticky-actions") ?? false,
        utility: box?.className.split(/\s+/).includes("form-actions-sticky") ?? false,
      };
      cleanup();
      return out;
    };
    const sticky = rule("@utility form-actions-sticky {");
    expect({
      on: wrapper(true),
      off: wrapper(false),
      pinned: /position: sticky;/.test(sticky) && /bottom: 0;/.test(sticky),
      opaque: /background-color: var\(--background\);/.test(sticky),
      clearsFocus: /:has\(\[data-sticky-actions\]\)\s*\{[^}]*scroll-padding-bottom:/.test(css),
    }).toEqual({
      on: { marked: true, utility: true },
      off: { marked: false, utility: false },
      pinned: true,
      opaque: true,
      clearsFocus: true,
    });
  });
});
