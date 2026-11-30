# service.install is refused beyond loopback and Tailscale (issue #5333)

Parent: #197. Amends one row of `2026-11-20-host-command-proof.md` (issue #3507).

## What changed

`service.install` now calls `requireVaultTransport`, like `roots.add` and `resources.endOrphan`. A client
connected from beyond loopback and Tailscale is refused with `transport_refused` and the installer does not
run. `confirm: true` (`service_confirm`) still applies.

## What the earlier record said

The table of #3507 listed `service.install` as "`confirm: true`, no transport check", and its answers table as
"stays on `confirm: true`, no transport check added". Its reasoning (the section on `service.install`) argues
against the device proof: a session can run `flightdeckd service install` itself, so the proof would close the
protocol door and leave the shell one open. That reasoning is about the proof and still holds. It does not argue
for leaving the transport check off, and the check costs the person nothing on the usual setups.

## Why the check is added

The security-reviewer agent found the gap while reviewing #5321: a paired client reaching the daemon over a
network outside `VAULT_NETWORKS` could install the service, while the commands that change the host in the same
file refuse it. The result is persistence on the host, so the door follows the same rule as its neighbours.

## What it costs

A host that is reached over a network outside loopback and Tailscale (a LAN address the operator added to
`allowedNetworks` by hand) can no longer turn on start at boot from the app. The app shows the refusal in the
panel (`transport_refused`: "This only works over a near connection"). The person runs
`flightdeckd service install` on that host. The same limit already holds for `roots.add`, `host.bypass` and
`host.updates.set`.

`daemon.update.apply` keeps no transport check, for the reason the #3507 record gives.
