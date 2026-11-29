import { afterEach, describe, expect, test } from "bun:test";
import { useState } from "react";
import { translator } from "../../src/i18n/index.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TContext } = await import("../../src/i18n/context.tsx");
const { Dialog, DialogTitle, DialogTrigger } = await import("../../src/components/ui/dialog.tsx");
const { AppDialogContent, ConfirmDialog } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

// Issue #4855: a dialog opened from state has no Trigger, so Radix had no element to give the focus
// back to and it fell to the page body on every close. The wrappers remember the opener themselves.

/** What holds the focus: a button's name, an id, or the tag. */
const focused = () => {
  const el = document.activeElement;
  if (el instanceof HTMLButtonElement) return `button:${el.textContent}`;
  return el?.id ? `#${el.id}` : (el?.tagName ?? "none");
};

function ConfirmPage(
  props: Readonly<{ removeOpener: boolean; disableOpener?: boolean; onRestoreFocus?: () => void }>,
) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <TContext.Provider value={translator("en")}>
      <main id="app-content" tabIndex={-1}>
        {!gone && (
          <button type="button" disabled={busy} onClick={() => setOpen(true)}>
            Open
          </button>
        )}
        <button type="button">Elsewhere</button>
        {open && (
          <ConfirmDialog
            message="Delete it?"
            confirmLabel="Delete"
            destructive
            onRestoreFocus={props.onRestoreFocus}
            onConfirm={() => {
              setOpen(false);
              if (props.removeOpener) setGone(true);
              if (props.disableOpener) setBusy(true);
            }}
            onCancel={() => setOpen(false)}
          />
        )}
      </main>
    </TContext.Provider>
  );
}

async function press(name: string) {
  await act(async () => void fireEvent.click(screen.getByRole("button", { name })));
}

async function openConfirm(page: Parameters<typeof ConfirmPage>[0]) {
  render(<ConfirmPage {...page} />);
  screen.getByRole("button", { name: "Open" }).focus();
  await press("Open");
  expect(await settleMaybe(() => screen.queryByRole("alertdialog") !== null)).toBe(true);
}

describe("a confirmation gives the focus back (#4855)", () => {
  test("Cancel returns it to the button that opened the dialog", async () => {
    await openConfirm({ removeOpener: false });
    await press("Cancel");
    expect(await settleMaybe(() => focused() === "button:Open", 500)).toBe(true);
  });

  test("a confirm that removes the opener leaves it on the content region, not the body", async () => {
    await openConfirm({ removeOpener: true });
    await press("Delete");
    expect(await settleMaybe(() => focused() === "#app-content", 500)).toBe(true);
  });

  test("an explicit onRestoreFocus still decides", async () => {
    const calls: string[] = [];
    await openConfirm({ removeOpener: false, onRestoreFocus: () => calls.push("restored") });
    await press("Cancel");
    expect(await settleMaybe(() => calls.length === 1, 500)).toBe(true);
    expect(focused()).toBe("BODY");
  });

  test("an opener that is still there but disabled falls back to the content region", async () => {
    await openConfirm({ removeOpener: false, disableOpener: true });
    await press("Delete");
    expect(await settleMaybe(() => focused() === "#app-content", 500)).toBe(true);
  });
});

function DialogPage(props: Readonly<{ onClose?: (event: Event) => void }>) {
  const [open, setOpen] = useState(false);
  return (
    <TContext.Provider value={translator("en")}>
      <main id="app-content" tabIndex={-1}>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <Dialog open={open} onOpenChange={setOpen}>
          <AppDialogContent aria-describedby={undefined} onCloseAutoFocus={props.onClose}>
            <DialogTitle>Rename</DialogTitle>
            <input aria-label="Name" />
          </AppDialogContent>
        </Dialog>
      </main>
    </TContext.Provider>
  );
}

describe("a dialog gives the focus back (#4855)", () => {
  test("the × returns it to the button that opened the dialog", async () => {
    render(<DialogPage />);
    screen.getByRole("button", { name: "Open" }).focus();
    await press("Open");
    expect(await settleMaybe(() => screen.queryByRole("dialog") !== null)).toBe(true);
    await press("Close");
    expect(await settleMaybe(() => screen.queryByRole("dialog") === null)).toBe(true);
    expect(await settleMaybe(() => focused() === "button:Open", 500)).toBe(true);
  });

  test("a caller's onCloseAutoFocus that leaves the focus alone still gets the focus back to the opener", async () => {
    render(<DialogPage onClose={() => {}} />);
    screen.getByRole("button", { name: "Open" }).focus();
    await press("Open");
    expect(await settleMaybe(() => screen.queryByRole("dialog") !== null)).toBe(true);
    await press("Close");
    expect(await settleMaybe(() => focused() === "button:Open", 500)).toBe(true);
  });

  test("a caller's onCloseAutoFocus that takes the focus keeps it", async () => {
    render(
      <DialogPage
        onClose={(event) => {
          event.preventDefault();
          document.getElementById("app-content")?.focus();
        }}
      />,
    );
    screen.getByRole("button", { name: "Open" }).focus();
    await press("Open");
    expect(await settleMaybe(() => screen.queryByRole("dialog") !== null)).toBe(true);
    await press("Close");
    expect(await settleMaybe(() => screen.queryByRole("dialog") === null)).toBe(true);
    await settleMaybe(() => false, 200);
    expect(focused()).toBe("#app-content");
  });
});

function TriggerPage() {
  return (
    <TContext.Provider value={translator("en")}>
      <main id="app-content" tabIndex={-1}>
        <Dialog>
          <DialogTrigger>Open</DialogTrigger>
          <AppDialogContent aria-describedby={undefined}>
            <DialogTitle>Rename</DialogTitle>
          </AppDialogContent>
        </Dialog>
      </main>
    </TContext.Provider>
  );
}

describe("a dialog with a Trigger keeps Radix's own return (#4855)", () => {
  test("the trigger gets the focus back even when the click never focused it", async () => {
    render(<TriggerPage />);
    // A click does not focus a button everywhere (Safari, a synthetic click): the page body holds the focus.
    await press("Open");
    expect(await settleMaybe(() => screen.queryByRole("dialog") !== null)).toBe(true);
    await press("Close");
    expect(await settleMaybe(() => screen.queryByRole("dialog") === null)).toBe(true);
    expect(await settleMaybe(() => focused() === "button:Open", 500)).toBe(true);
  });
});
