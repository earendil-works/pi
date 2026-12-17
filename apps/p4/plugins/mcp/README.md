# MCP servers

Model Context Protocol servers Pi connects to, their sign-ins and tools, and the servers of mcp.json files.

## Two kinds of mcp.json

- **This Pi's `mcp.json`**, in the Pi's own config folder (`~/.config/pi/server/<name>/mcp.json`), and the machine
  administrator's (`/etc/pi/mcp.json` on Linux): read by the Pi's server. Each entry becomes an MCP server in Pi that
  every session of this Pi uses, kept in step with the file: change the entry and the server changes (another address
  needs signing in again), remove it and the server goes. People can rename, share and sign in to such a server, but
  can't delete or move it, nor change its address in Settings: edit the file. An administrator's entry wins over the
  Pi's of the same name. An entry may hold `url`, or `command`, `args` and a full `cwd` (run on This device);
  `"enabled": false` turns it off. `headers`, `oauth` and `env` aren't supported in this file yet, and Pi expands no
  `${NAME}`. `p4 config` shows each server's name only; `p4 config check` says, without values, why an entry wasn't
  applied.
- **The agents' `mcp.json`** (`~/.config/pi/mcp.json`, and a project's `.pi/mcp.json` behind its switch): read by a
  session's worker on each machine it works on. Its servers are programs or addresses for that session, not things
  (Settings, "mcp.json").

## Device policy

An administrator's `pi.json` may restrict what MCP servers reach (`allow`, `deny` under `kinds["pi.mcp.server"]`). A
server's address or program is a fact of its thing, judged at every make and every change: a change is marked first
(the server closed for everyone while it is made), written only if the policy at its commit lets it, then settled
with what its document holds (`store.ts`). A server the policy holds back gives no answer, its connection runs no
attempt and no sign-in is selected for it; once the policy relaxes it connects again. Servers signed in through a
sign-in source follow it outside their connections (`sign-ins.ts`), also when the policy changes, so one kept at its
old address moves once the new one is let in; a move skipped while its thing wasn't live (its workspace archived, its
make under way) is made once it is, and a connection waiting for a move the policy refused says why.

The switches of Pi's MCP files (`pi.mcp.files`: the machine's and the project's `mcp.json`) may come from `pi.json`, and
a layer may lock them (every write checked at its commit, `files-store.ts`). A switch turned off, or the hold on the
switches lost (a lock being applied closes the seed to the agents), withdraws a place's servers at once, before any
await (`file-servers.ts`): none listed, a waiting call or attempt refused, and a place that read under switches that
changed while it found its environment starts nothing; the reconcile scheduled with the change starts what may run.
