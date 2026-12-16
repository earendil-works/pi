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
- **The agents' `mcp.json`** (`~/.pi/p4/mcp.json` today, and a project's `.pi/mcp.json` behind its switch): read by a
  session's worker on each machine it works on. Its servers are programs or addresses for that session, not things
  (Settings, "mcp.json").
