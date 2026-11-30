import { useT } from "@/i18n/context";
import { ScrollBlock } from "./approval-body.tsx";

/**
 * What a workflow gate asks and what it shows (its `show`), so it is approved in sight of it: on
 * the run's timeline and in the Needs you pane alike (issue #245). A long output scrolls, and the
 * keyboard reaches it (#5053).
 */
export function GateText(props: Readonly<{ message: string; output?: string | null }>) {
  const t = useT();
  return (
    <>
      <p className="wrap-anywhere">{props.message}</p>
      {props.output && (
        <ScrollBlock name={t("approval.gateOutput")} className="max-h-64 overflow-auto p-2">
          {props.output}
        </ScrollBlock>
      )}
    </>
  );
}
