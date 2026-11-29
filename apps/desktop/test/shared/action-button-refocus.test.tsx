import { afterEach, describe, expect, test } from "bun:test";
import { useEffect, useState } from "react";
import { registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { ActionButton } = await import("../../src/shared/feedback/index.ts");

afterEach(cleanup);

// Issue #4826: ActionButton is disabled while its work goes on, and a browser takes the focus from a
// disabled button. When the work ends and the button is back, the focus goes back to it, unless the
// person moved it elsewhere meanwhile or the button is gone. happy-dom does not drop the focus by
// itself, so the test moves it to the body the way Chrome does.

/** A host answer the test settles by hand. */
function pending() {
  let settle: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return { promise, settle: () => act(async () => settle()) };
}

const save = () => screen.queryByRole("button", { name: "Save" });
const other = () => screen.queryByRole("button", { name: "Other" });
/** Whether the keyboard focus is on `element`: a boolean, so a DOM node never reaches a diff. */
const focusOn = (element: HTMLElement | null) =>
  element !== null && document.activeElement === element;

/** A Save that is replaced by "Saved" once the host answers, like a row that goes away on success. */
function Row(props: Readonly<{ answer: Promise<void> }>) {
  const [saved, setSaved] = useState(false);
  return saved ? (
    <p>Saved</p>
  ) : (
    <ActionButton
      onClick={async () => {
        await props.answer;
        setSaved(true);
      }}
    >
      Save
    </ActionButton>
  );
}

/** Whether the focus is on the page body, where a removed button leaves it. */
const focusOnBody = () => document.activeElement === document.body;

describe("ActionButton gives the focus back when its work ends (#4826)", () => {
  test("a refused press: the button was busy, lost the focus, and has it again", async () => {
    const answer = pending();
    render(
      <>
        <ActionButton onClick={() => answer.promise}>Save</ActionButton>
        <button type="button">Other</button>
      </>,
    );
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    // Chrome takes the focus from the button it just disabled; happy-dom does not.
    (other() as HTMLElement).focus();
    (other() as HTMLElement).blur();
    expect({ busy: save()?.getAttribute("aria-busy"), onSave: focusOn(save()) }).toEqual({
      busy: "true",
      onSave: false,
    });
    await answer.settle();
    expect({ busy: save()?.getAttribute("aria-busy") ?? null, onSave: focusOn(save()) }).toEqual({
      busy: null,
      onSave: true,
    });
  });

  test("a person who moved the focus meanwhile keeps it where it is", async () => {
    const answer = pending();
    render(
      <>
        <ActionButton onClick={() => answer.promise}>Save</ActionButton>
        <button type="button">Other</button>
      </>,
    );
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    (other() as HTMLElement).focus();
    await answer.settle();
    expect({ onOther: focusOn(other()), onSave: focusOn(save()) }).toEqual({
      onOther: true,
      onSave: false,
    });
  });

  test("a press that did not have the focus (a click by mouse) takes none", async () => {
    const answer = pending();
    render(<ActionButton onClick={() => answer.promise}>Save</ActionButton>);
    await act(async () => void fireEvent.click(save() as HTMLElement));
    await answer.settle();
    expect(focusOn(save())).toBe(false);
  });

  test("a success that removes the button leaves nothing to focus and raises nothing", async () => {
    const answer = pending();
    render(<Row answer={answer.promise} />);
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    await answer.settle();
    expect({ gone: save() === null, onBody: focusOnBody() }).toEqual({
      gone: true,
      onBody: true,
    });
  });
});

/** A Save the parent drives with `pending`: the click returns nothing and sets a state, #4845. */
function PendingSave(props: Readonly<{ answer: Promise<void> }>) {
  const [pending, setPending] = useState(false);
  return (
    <>
      <ActionButton
        pending={pending}
        onClick={() => {
          setPending(true);
          void props.answer.then(() => setPending(false));
        }}
      >
        Save
      </ActionButton>
      <button type="button">Other</button>
    </>
  );
}

/** A Save whose click only arms it: `pending` turns on in an effect, one render after the press. */
function LaterPendingSave(props: Readonly<{ answer: Promise<void> }>) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!armed) return;
    setPending(true);
    void props.answer.then(() => {
      setPending(false);
      setArmed(false);
    });
  }, [armed, props.answer]);
  return (
    <>
      <ActionButton pending={pending} onClick={() => setArmed(true)}>
        Save
      </ActionButton>
      <button type="button">Other</button>
    </>
  );
}

describe("a button driven by the pending prop gives the focus back too (#4845)", () => {
  test("the work ended: the button was busy, lost the focus, and has it again", async () => {
    const answer = pending();
    render(<PendingSave answer={answer.promise} />);
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    (other() as HTMLElement).focus();
    (other() as HTMLElement).blur();
    expect({ busy: save()?.getAttribute("aria-busy"), onSave: focusOn(save()) }).toEqual({
      busy: "true",
      onSave: false,
    });
    await answer.settle();
    expect({ busy: save()?.getAttribute("aria-busy") ?? null, onSave: focusOn(save()) }).toEqual({
      busy: null,
      onSave: true,
    });
  });

  test("a person who moved the focus meanwhile keeps it where it is", async () => {
    const answer = pending();
    render(<PendingSave answer={answer.promise} />);
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    (other() as HTMLElement).focus();
    await answer.settle();
    expect({ onOther: focusOn(other()), onSave: focusOn(save()) }).toEqual({
      onOther: true,
      onSave: false,
    });
  });

  test("a press that did not have the focus takes none", async () => {
    const answer = pending();
    render(<PendingSave answer={answer.promise} />);
    await act(async () => void fireEvent.click(save() as HTMLElement));
    await answer.settle();
    expect(focusOn(save())).toBe(false);
  });

  test("pending that starts a render after the press still gives the focus back", async () => {
    const answer = pending();
    render(<LaterPendingSave answer={answer.promise} />);
    (save() as HTMLElement).focus();
    await act(async () => void fireEvent.click(save() as HTMLElement));
    (other() as HTMLElement).focus();
    (other() as HTMLElement).blur();
    await answer.settle();
    expect(focusOn(save())).toBe(true);
  });
});
