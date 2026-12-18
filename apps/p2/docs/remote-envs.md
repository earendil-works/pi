# Remote environments

`plugins/envs` manages SSH environments, sandboxes (Gondolin VMs on an SSH environment, see Sandboxes) and Radius
machines (machines running `pi-env agent`, reached through Radius, see Radius machines). Tools and workspace files live on the remote host; the worker,
Durable history, provider credentials and model calls stay on this device. Remote sessions never fall back
to local execution when configuration, trust or a connection is unavailable.

## Add and use one

1. Sidebar → **Envs** → **Add environment**. Give it a lowercase name (e.g. `gpu`), an SSH host or
   `~/.ssh/config` alias, and optional user, port, identity file, shell for commands (one of the machine's shells by its path), login-shell setting and `KEY=value` overrides.
2. **Upload private key** is available to every owner, locally or remotely (associated cookie-authenticated device or Radius),
   never guests; so is **Generate key**. Both store a passphrase-less key in the server's private data
   directory. Add its public key to the host's `~/.ssh/authorized_keys`. Existing identity files/agent keys work;
   passwords do not. Private keys are never returned to the browser. Uploads pass through your tunnel/relay, so use
   a trusted transport.
3. **Save and test** reports platform, architecture, daemon version, home, round-trip time, watch mode and warnings.
   Before **Trust this key**, compare the shown fingerprint with one obtained independently from the host.
   Changed keys are refused; **Forget old key** is only for a change you understand.
4. New session → **Browse directories** → select `gpu`, browse/type a path and **Use**. Folder and environment
   choices are navigation steps. Recent directories are scoped to the selected machine.

Session groups and the top bar display `gpu:/path`. The catalog stores the raw cwd and a separate `env` field.
Every conversation works at a location `{ env, cwd }`: the main conversation at the session's; a subagent spawned
without a cwd follows it; a subagent spawned with a cwd keeps its own, on the environment of the conversation that
spawned it (its sidebar row, bar, workspace header and terminal tabs show `env:/path`). Deleting an environment
lists the sessions using it (working there or with a subagent there, archived ones included) and asks for a
confirmation while there are any: their history stays, and their tools refuse to run until they move to another
location (they never fall back to this device). An SSH environment with sandboxes on it is deleted only after them. Editing a valid
configuration stops the idle workers using it; busy workers finish on their captured environment and stop when idle.
Opening the session again loads the new revision without replaying a prompt.

Moving a session to another machine (Relocate, `/cd gpu:/path`) needs no worker restart when it is idle: the worker
opens the new machine's environment (reading `envs.json` then), moves the main conversation and the subagents following
it, reloads prompt resources and workspace watches there, and closes the old connection unless a subagent with its
own location still works on that machine. Open chats stay connected. Subagents spawned with their own cwd stay
where they are, on their machine, and keep running their tools there. Terminals already running stay on the machine
they were started on; new ones open where the viewed conversation works.

## Sandboxes

A sandbox is a Gondolin VM (earendil-works/gondolin: QEMU with KVM, host-side network policy) on an SSH environment,
its host. In the Envs sheet it is listed under its host, and the host's **Save and test** reports whether it can run
sandboxes, or why not. A host needs Linux, a `/dev/kvm` its SSH user may use, Node >= 22 and QEMU >= 7.2, found on the
PATH of SSH commands or in `~/.local/bin` (e.g. a QEMU built from source with `--prefix=$HOME/.local` where the
distribution's is too old, as Ubuntu 22.04's 6.2). Only the owner creates, edits,
starts, stops and deletes sandboxes, in the Envs sheet; plugins pick an existing one (env listings carry `type`).

```json
"box1": {
  "type": "gondolin",
  "host": "slayer",
  "image": "alpine-base:latest",
  "mounts": [{ "host": "~/sbx/box1", "guest": "/workspace" }, { "host": "~/datasets", "guest": "/data", "readonly": true }],
  "allowHosts": ["registry.npmjs.org", "*.github.com"],
  "cpus": 2,
  "memoryMb": 2048,
  "diskGb": 32
}
```

- **What the VM sees:** its own disk and the listed host folders; nothing else of the host. A writable folder must not
  contain or be inside `~/.pi` (p2's launcher runs from there on the host) or pi-env's folders on the host (its
  installed agent, credentials and deployed daemons: `~/Library/Application Support/Pi` and `~/Library/Logs/Pi/env` on
  macOS, `~/.local/share/pi/env`, `~/.local/share/pi/tools` and `~/.local/state/pi/env` elsewhere; pi-env's
  `docs/paths.md`). `/opt/pi-env` (the daemon) and `/.p2-vfs` (Gondolin's own mount point) are reserved in the VM.
- **Disk:** each sandbox has its own disk, `~/.pi/p2/sandbox/disks/<key>.qcow2` on the host: a qcow2 layer over the
  guest image it was created from, so it takes only the space written. It holds the whole root file system, home and
  caches included (only `/tmp` is in memory), so what is installed in the VM stays across restarts, crashes and host
  reboots. Its size is `diskGb` (default 32; it only grows): the supervisor grows the file before boot and the file
  system once mounted (`resize2fs`; not Gondolin's `rootfs.size`, which resizes while the guest may still be mounting).
  At its first boot the disk gets an ext4 journal (the guest image has none), so a VM that ends without unmounting is
  recovered at the next mount; a stop writes what the guest holds in memory first (`sync`; Gondolin's close kills QEMU).
  **Reset disk** (Envs sheet, `sandboxResetDisk`) stops the VM and removes the disk; the next start begins from the
  guest image again (and from a newer one if Gondolin's changed meanwhile). Deleting the sandbox removes its disk.
- **Network:** HTTP(S) to `allowHosts` only (Gondolin's patterns: `*` alone is any host, `*` inside a pattern any
  substring); everything else is refused with 403 before the host resolves the name, so names do not leak to DNS. An
  empty or missing list allows no host. Allowed names that resolve to private addresses are refused too. Other
  protocols are not routed.
- **Lifecycle:** one long-lived VM per sandbox, shared by every session working in it. It starts at the first
  connection (or **Start**, **Save and start**, **Test**) and runs until **Stop**, deleting the sandbox (which stops it
  and removes its disk and run directory) or moving it to another host (which stops it first), the VM dying (the supervisor notices within seconds; the next connection starts
  a new one) or a host reboot. Other configuration changes apply at its next start: the sheet says so while the
  running VM is older, and offers **Save and restart**.
- **Connection:** the worker connects to the host over SSH as for the host itself, deploys pi-env's daemon there
  (the same Linux binary runs in the VM) and p2's launcher (`plugins/envs/sandbox/`, under the host's
  `~/.pi/p2/sandbox/<content hash>/`, checked by hash at every deployment; versions of other p2 installations stay
  until unused for 30 days). It runs `p2-sandbox.sh start` (which may take minutes the first time: `npm ci` of Gondolin
  from the shipped lockfile, guest image download, boot) and then `p2-sandbox.sh daemon <key> <config> <daemon> --
  serve --token …`. The launcher starts the sandbox's supervisor if needed (`p2-sandbox.mjs serve`, one process holding
  the VM; socket and log under `~/.pi/p2/sandbox/run/<key>/`, `<key>` being the sandbox's name prefixed by a hash of this
  p2 installation's machine and data directory), copies the daemon into the VM and passes its stdin and stdout through.
  Tools, the workspace, terminals, uploads and `send_file` then work as on any remote environment. Hosts must be
  Linux. Connections to a sandbox are keyed by its configuration and its host's: editing either opens new ones.
- **Secrets:** per sandbox, in `<data>/sandbox-secrets.json` (0600, `plugins/envs/secrets.ts`; Envs sheet → the
  sandbox → Secrets, presets for GitHub, Radius, npm and any header). Each has a name (the VM's environment variable),
  the hosts it is sent to (which must be allowed hosts) and a value. The VM sees only Gondolin placeholders; its HTTP
  proxy replaces them with the value in requests to those hosts. Presets add aliases (`GH_TOKEN` for GitHub) and a git
  credential helper (`GIT_CONFIG_*`, nothing written in the VM). Values reach the launcher only on `start`'s stdin and
  the supervisor in its environment, never a command line; the configuration names each secret with a version, so a
  change makes the running VM out of date (**Save and restart**). `daemon` refuses to start a supervisor for a
  configuration with secrets: `start` runs first. Values are redacted from logs. Verified in a real VM
  (`P2_TEST_GONDOLIN=1`, `test/p2/sandboxes.test.ts`): processes pi-env starts see the placeholder, alias and helper
  variables, never the value; requests to the secret's host carry the value.
- **Confinement:** a conversation whose environment is a sandbox cannot leave it. `location_envs` shows only the
  sandbox; `location_dirs` and `location_move` take paths inside it; `subagent` spawn/configure place subagents only
  in it; one-shot agents (`tools.agent`) inherit their caller's location (the `p2.inherited-location` document), so a
  subagent's sandbox holds for the agents its scripts start. `AgentLocations.move` refuses to move a sandboxed session
  out too, and `subagent` configure keeps a subagent working in a sandbox there whoever configures it. Only the
  owner's Relocate moves a session out (the web UI asks first, also for a move to another sandbox). Confinement is decided per
  conversation from its current location and the environment's configured `type`, never its name:
  `conversationConfinement(harness.environments, id, ctx)` (`@p2/app/v1/worker`), backed by
  `HarnessEnvironmentEntry.sandbox`. The `terminal` tool lists and drives only the session's terminals in the
  caller's sandbox. Tools that run on the p2 machine or reach unconfined places (MCP, ports, conversations, …) are a
  session tool policy's job, not the location's.

## Radius machines

A Radius machine runs `pi-env agent` as a user service, enrolled with the Radius this p2 is signed in to
(`radius.json`), as a server of kind `env` with its own ID. p2 reaches it through Radius, never over SSH: it needs no
open port, no SSH key and no network path from p2 to the machine, only both sides' connections to Radius. Its entry
in `envs.json` names the server:

```json
"laptop": { "type": "radius", "server": "0b9a3c1e-5f2d-4e8a-9c7b-1d2e3f4a5b6c", "shellEnv": { "LANG": "en_US.UTF-8" } }
```

`shellPath` and `shellEnv` apply as for SSH environments (`shellPath` names one of the machine's terminal profiles by
its id, the shell's path: bash, the user's `SHELL`, or on Windows Git Bash at `C:\Program Files\Git\bin\bash.exe`;
without it commands run in the machine's shell for commands, bash, or PowerShell on Windows, where the bash tool needs
Git Bash set here); `loginShell` is kept from an SSH environment made permanent
(below) and has no effect: the agent starts programs with its user's login environment anyway.

- **Every machine is an environment.** The server lists the owner's machines at Radius (`GET /v1/pi/servers?kind=env`
  with this p2's owner credential) when it starts, every five minutes, when the Envs sheet opens and every ten seconds
  while it shows an enrollment code (`Envs.refreshMachines`), and makes envs.json follow (`syncMachineEnvs`): a listed
  machine without an entry gets one, named after its Radius name (lowercased, `-2`, `-3`, ... when the name is taken,
  never `local`: whoever holds an enrollment code picks the name, and `local:` paths mean this device);
  the entry of a machine Radius no longer lists goes, unless a session (archived too) or a subagent works there, and
  then stays with "Removed from Radius" on its row. There is no separate list of machines and no step to use one. The
  name is kept when the machine is renamed at Radius: sessions refer to it. A failed listing changes nothing; signed
  out, nothing is listed. **Add machine through Radius** mints an enrollment code (`POST /v1/pi/servers/enrollments`,
  single use, one hour) and shows the commands that download pi-env and install the agent with it (`curl … | sh` and
  PowerShell); the machine shows up as an environment once its agent connected.
- **From an SSH environment.** A tested SSH environment offers **Install permanently through Radius**: p2 mints a
  code, deploys pi-env's daemon over SSH as for any connection and runs `<daemon> install --gateway <g> --name <env>
  --code-stdin` with the code on stdin (never on a command line), which copies the binary to pi-env's data directory
  (`pi-env paths` names it; pi-env's `docs/agent.md`), enrolls and installs the user service (systemd user unit,
  LaunchAgent, scheduled task or Termux:Boot); a machine enrolled earlier keeps `~/.pi/env`. The sheet shows the
  installer's notes. When the agent runs as a service that outlives a logout, the owner may switch at once: the entry
  becomes `{ "type": "radius", "server": … }` under the same name, keeping its shell settings, and replaces the entry
  the listing may have made for the machine meanwhile (refused while sessions work in that one). Without a service, or
  on systemd without lingering, the switch is offered once Radius lists the machine online (**Check connection**).
  p2 records each install with the host it reached (`<data>/radius-installs.json`). Installing on that host again
  re-enrolls the recorded machine (`POST /v1/pi/servers/enrollments {server_id}`), which keeps its ID: installing twice
  never makes a second machine. What the host says about its agent is never trusted: it gets a code for its own
  recorded machine only (not for another of the owner's machines it names), and an install answering with an ID its
  code cannot have enrolled is refused.
  An SSH environment hosting sandboxes stays one (sandboxes need SSH).
- **Connection.** Every connection (worker, server, terminal host, MCP) opens a Radius client channel
  (`wss://<gateway>/v1/servers/<server>/connect`, `pi-server.client.v2`, the owner's bearer from `radius.json`,
  refreshed in memory when near expiry), sends `{"type":"pi-env","token":…}` and then speaks pi-env's protocol over
  the channel's binary messages exactly as over SSH's stdio (`Connection`'s `transport`, `radius-env.ts`). Closing it
  ends what the agent started for it. Without a Radius sign-in, while the machine is offline (Radius answers 503) or
  after it was removed at Radius (404: "removed from Radius"), the operation fails with that reason and the next one
  tries again.
- **Ports.** A session working on a Radius machine forwards that machine's ports: the `ports` tool and the Ports sheet
  manage forwards the agent keeps (`forwards`, `forwardSet`, `forwardRemove`), at `fwd--`/`pub--` origins of the
  machine's own Radius row. Forwards a session opens are tagged `{ "p2": <this server's Radius ID>, "session": … }`;
  archiving the session removes them from every Radius machine, after the archive (an offline machine is tried again
  at the next archive or server start; the failure is reported to the host's error path). The owner adding a port in
  the Ports sheet follows the tool's rule: one forward per port. They keep working while p2 is down.
- **Removing.** **Remove machine** on its screen removes it at Radius (`DELETE /v1/pi/servers/{organization}/{server}`:
  Radius revokes its credentials and disconnects the agent) and then its entry, so no listing brings it back; a
  machine Radius no longer has counts as removed. Signed out, only the entry goes. Removing it in Radius's shell
  (Machines) removes the entry with the next listing. The agent's service stays installed on the machine until
  `pi-env uninstall` there.

## Data and execution

`<P2_DATA_DIR>/envs.json` is independently observed by the server and workers. Invalid edits keep the last valid
observed state and expose `Envs.failure`. Management writes are locked. Example:

```json
{
  "gpu": {
    "type": "ssh",
    "host": "gpu-box",
    "user": "me",
    "port": 22,
    "identityFile": "~/.ssh/id_ed25519",
    "loginShell": false,
    "shellEnv": { "LANG": "en_US.UTF-8" }
  }
}
```

Trusted keys use `<data>/ssh/known_hosts` and alias `pi-env-<name>`. Managed keys use `<data>/ssh/keys/<name>`;
keep this directory private. Upload requires a server-assigned owner principal, not a client hostname or display
name. Generation and fetching an existing public key are owner-only too (every owner, as in Pi Mobile); never guests.

The env worker contributes a lazy machine per environment through `HarnessEnvironments` (one connection, a
`RemoteExecutionEnv` per directory), shared by every conversation of the worker working there; the native Harness
does not select a local default for a remote location. Connection failures belong to the operation that needed the host;
a later operation retries. SSH bootstrap/deployment and host-key handling use the workspace `pi-env` package,
which verifies its content-addressed daemon before each start. The package deploys daemons to the remote system's
Tools folder (`~/Library/Application Support/Pi/tools` on macOS, `~/.local/share/pi/tools` on Linux and Android,
`%LOCALAPPDATA%\Pi\tools` on Windows; pi-env's `docs/paths.md`).

Attachments are copied to remote `~/.pi/p2/uploads/<session>/` on the machine of the receiving conversation before
prompt admission. The message lists remote paths; inline images still read the private local upload copy.
`send_file`, workspace reads/uploads and coding tools use the conversation's environment. Global `<data>/AGENTS.md`
remains local; project instructions are read from the conversation's cwd ancestors, and skills from its machine's
`~/.pi/p2/skills/` and `<cwd>/.pi/skills/`. Prompt watches run through
the same environment; remote prompt loading is background work so an offline host does not block worker startup.

The terminals plugin opens a terminal at the viewed conversation's location (the server reads it from the catalog
and its subagent list) with the same SSH configuration/known-hosts file. The former
`terminal-sessions.json` mapping is no longer read. Detached terminals still outlive server/worker restarts;
Windows PTYs remain unsupported.

Read/write remote sharing requires explicit confirmation in the UI and `remoteConfirmed: true` at link creation
or reset, whenever the session or one of its subagents works on a remote environment. Guests with send access can
run commands on those hosts. Sharing is not filesystem isolation.

## Tests

From `apps/p2`: `npm run check`; `npm test`; focused:
`node --import ./src/source.ts --test test/p2/envs.test.ts`, `test/p2/radius-envs.test.ts` (Radius machines through a
fake relay: a stand-in machine serving `pi-env serve`, and a real `pi-env agent` enrolled with a code from the Envs
sheet when the daemon build has it; tools, workspace, terminal, MCP, ports and forwards relayed to the machine) and
`test/p2/sandboxes.test.ts` (configuration,
launcher arguments, confinement; with `P2_TEST_GONDOLIN=1` also a real VM through the launcher and a session in a
sandbox over a loopback sshd, which need `/dev/kvm`, QEMU >= 7.2, Node >= 22, sshd and pi-env's packaged Linux daemon).

The tests use fake providers, temporary data/workspaces and server port 0. A disposable loopback sshd has its own
host key, authorized client key and remote HOME. The SSH case skips if sshd or a local pi-env daemon build is absent;
it never contacts a real host. Coverage includes validation, observation/last-valid state, permissions, owner-only
key generation, owner-only remote uploads (`remote-env-keys.test.ts`), lazy construction/no local fallback,
fingerprints, key storage, local/remote directories, remote tools,
workspace, uploads, prompt resources, downloads, terminal environment selection, busy-edit/idle restart and shares.
