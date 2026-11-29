import type {
  CommandPayload,
  CommandResults,
  EffortLevel,
  SessionImage,
  SettableMode,
} from "@flightdeck/protocol";
import { type HostConnection, RequestError } from "@/features/hosts/index.ts";
import type { Key, T } from "../../i18n/index.ts";
import { endMeasure, startMeasure } from "../../lib/measures.ts";
import type { Selection } from "./domain/selection.ts";

/** What the commands read and ask through the app's store. */
export interface SessionCommandsCore {
  /** The live connection to a host, if it has one. */
  connection(hostId: string): HostConnection | undefined;
  /** The session that is open, if any. */
  selected(): Selection | null;
  /** Shows a failure to the person; `retry` runs again what failed. */
  fail(error: unknown, text?: string, retry?: () => void): void;
  /** Opens a session the host just made: selects it, closes the search and shows it. */
  opened(hostId: string, sessionId: string): void;
  /** Puts a session to sleep on its host; a refusal goes to the banner and gives `null`. */
  sleep(hostId: string, sessionId: string): Promise<CommandResults["session.sleep"] | null>;
  /** Shows a success notice. */
  success(text: string): void;
  /** The current translator, read at each call so a language change reaches the notice. */
  t(): T;
}

/**
 * What a person asks of a session (#1596: a slice of the store): make one, send it a message,
 * interrupt it, change its mode, model or effort, close it, resume it. Each command goes to the
 * host of the open session, except `sendTo`, `interruptOn` and `sleep`, which name the session; a refusal
 * reaches the person through `fail` (a `sleep` refusal goes to the banner through the core), never as a throw.
 */
export class SessionCommandsSlice {
  constructor(private readonly core: SessionCommandsCore) {}

  async create(hostId: string, payload: CommandPayload<"session.create">): Promise<string | null> {
    const conn = this.core.connection(hostId);
    if (!conn) {
      this.core.fail(new RequestError("offline", "unknown host, or no token"));
      return null;
    }
    try {
      const { sessionId } = await conn.request("session.create", payload);
      this.core.opened(hostId, sessionId);
      return sessionId;
    } catch (error) {
      this.core.fail(error, undefined, () => void this.create(hostId, payload));
      return null;
    }
  }

  /** Whether the host took the message (#4466): false when it refused (said why), or no session is open. */
  async send(text: string, images?: SessionImage[]): Promise<boolean> {
    startMeasure("send");
    let taken = false;
    await this.onSelected(async (conn, sessionId) => {
      await conn.request("session.send", {
        sessionId,
        text,
        ...(images?.length ? { images } : {}),
      });
      taken = true;
    });
    endMeasure("send");
    return taken;
  }

  interrupt(): Promise<void> {
    return this.onSelected((conn, sessionId) => conn.request("session.interrupt", { sessionId }));
  }

  /** Whether the host took the mode (#935): false when it refused (said why), or no session is open. */
  setMode(permissionMode: SettableMode): Promise<boolean> {
    return this.took((conn, sessionId) =>
      conn.request("session.setMode", { sessionId, permissionMode }),
    );
  }

  /** Whether the host took the model (#4906): false when it refused (said why), or no session is open. */
  setModel(model: string | null): Promise<boolean> {
    return this.took((conn, sessionId) => conn.request("session.setModel", { sessionId, model }));
  }

  /** Whether the host took the effort (#4906): false when it refused (said why), or no session is open. */
  setEffort(effort: EffortLevel | null): Promise<boolean> {
    return this.took((conn, sessionId) => conn.request("session.setEffort", { sessionId, effort }));
  }

  /** Runs a request on the open session; true once the host answered it. */
  private async took(
    run: (conn: HostConnection, sessionId: string) => Promise<unknown>,
  ): Promise<boolean> {
    let taken = false;
    await this.onSelected(async (conn, sessionId) => {
      await run(conn, sessionId);
      taken = true;
    });
    return taken;
  }

  close(): Promise<void> {
    return this.onSelected((conn, sessionId) => conn.request("session.close", { sessionId }));
  }

  resume(): Promise<void> {
    return this.onSelected((conn, sessionId) => conn.request("session.resume", { sessionId }));
  }

  /** Sends a message to a session of a host, whether it is the open one or not; whether the host took it (#4903): false when it refused or is unreachable (said why). */
  async sendTo(
    hostId: string,
    sessionId: string,
    text: string,
    images?: SessionImage[],
  ): Promise<boolean> {
    const conn = this.core.connection(hostId);
    if (!conn) {
      this.core.fail(new RequestError("offline", "unknown host, or no token"));
      return false;
    }
    try {
      await conn.request("session.send", {
        sessionId,
        text,
        ...(images?.length ? { images } : {}),
      });
      return true;
    } catch (error) {
      this.core.fail(error);
      return false;
    }
  }

  /** Issue #1478: interrupts any session of a host, open or not. */
  async interruptOn(hostId: string, sessionId: string): Promise<void> {
    try {
      await this.core.connection(hostId)?.request("session.interrupt", { sessionId });
    } catch (error) {
      this.core.fail(error);
    }
  }

  /** Puts an idle session to sleep now and says, in a toast, what came of it. */
  async sleep(hostId: string, sessionId: string): Promise<void> {
    const answer = await this.core.sleep(hostId, sessionId);
    if (answer) this.core.success(this.core.t()(`sleep.result.${answer.result}` as Key));
  }

  /** Runs `action` on the open session's host; nothing happens when no session is open. */
  async onSelected(
    action: (conn: HostConnection, sessionId: string) => Promise<unknown>,
  ): Promise<void> {
    const selected = this.core.selected();
    const conn = selected && this.core.connection(selected.hostId);
    if (!conn || !selected?.sessionId) return;
    try {
      await action(conn, selected.sessionId);
    } catch (error) {
      this.core.fail(error);
    }
  }
}
