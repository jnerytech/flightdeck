# The vault's usage rules are owned by the app, so `vault.rules.set` has no CLI verb (issue #4631)

## Context

`vault.rules.set` replaces the usage rules of one secret on a host. It was the last parity row with a screen and
no command, parked as app-only in #3753 until the device proof existed. #3754 then added the proof, and
`2026-11-21-vault-rules-proof.md` kept the command as an app action without a verb; the parity row stayed `{}`,
which counts as a gap. The CLI-first rule (#3423) asks whether it now gets
`flightdeckd vault rules set <secret> --rules-file <file>`.

The rules do not live where that verb would write them. The secrets live in the app, and so do their rules:
`apps/desktop/src/features/vault/rules-store.ts` keeps them with the secret, and the daemon holds a copy in memory
only, to check each use. After a daemon restart the app sends them again.

## What the app sends, and when

The app writes the daemon's copy from three places. In production it reads the daemon's copy back only in
`sendScoped`, to compare a scoped secret's generated rules before it sends (`readHost` also reads it, and only
tests call it):

- **On every connect** (`VaultRulesSlice.onConnect`): for each secret the app holds rules for and that the host
  may receive, it sends the whole list with `vault.rules.set`, with no check of what the host holds and no proof,
  because nobody pressed Save. A reconnect is a connect, so this runs after any drop of the connection, not only
  after a restart.
- **When a client's scope changes** (`pushScopes`): it sends the effective rules of a scoped secret again, but only
  when they differ from what the app last sent (`pushTo` skips an equal text), or when the secret is scoped and
  was never sent.
- **When the person saves** the rules in the editor (`set`): it sends them to every online host of the secret,
  with the device's proof when the rules loosen.

## Decision

`vault.rules.set` stays app-only. It gets the parity row `{ "appOnly": "<reason>" }` and no verb.

A set from a terminal would not be the rules of the secret for long, and the app and the daemon would disagree
about it:

- At the next connect the app sends its own copy, and the daemon replaces what the CLI wrote. The app never
  compared the two, so the person gets no word that the terminal's set is gone.
- When a device is enrolled, that resend carries no proof, so a host refuses a list that has an `allow` rule. The
  refusal is said in the app (`vaultRulesUi.notResent`), and the daemon keeps the rules the CLI wrote while the
  editor shows another list. That is the same disagreement, and it can last until the person saves again.
- A scoped secret is pushed over a CLI set when its client's scope changes the generated rules, even when the app
  holds no rules of its own for it.
- Only a secret the app holds no rules for, and that is not scoped, would keep a CLI set. The daemon would
  enforce rules the app does not show.

So the app owns the rules, and the daemon's copy is memory only. A terminal reads them (`vault rules <secret>`,
`vault rules preview`, #3458) and does not write them.

## Discarded alternatives

- **Build the verb as the issue asked** (`--rules-file`, refused with `approval_proof_required` when a device
  is enrolled and a rule allows). Refused: the write and the app's copy disagree, as above. The code and its
  manual would promise a change that does not last.
- **Teach the app to read the daemon's rules and keep what a CLI wrote.** It would make the daemon a second
  owner of the rules, with a merge rule between two copies (which wins, per rule or per list, and when). The
  secrets are in the app, so the app is the one place that can say which rules a secret has. No issue asks for it.
- **Have the CLI write to the app.** The CLI talks to the daemon, not to the app, and the app may not be running.

## Not decided here

A verb that only tightens (a list of `ask` and `deny` rules needs no proof) would let a terminal cut off a
leaking secret when the app is not at hand. It has the same overwrite at the next connect, so it would be a stop
until then, not a change of the rules. This record does not weigh it; if someone needs it, it is a new issue
that starts from the problem (a way to stop a secret from a terminal), not from this verb.

## Consequences

- `docs/cli-parity.json`: `"vault.rules.set"` is `appOnly`, with the reason above. The gap count (commands with no
  CLI command and no app-only reason) goes down by one.
- If the rules ever move to the daemon (the daemon holds the secrets or the app reads them back), this record is
  the thing to reopen, and the verb of #4631 and its device-proof refusal are the design to start from.
