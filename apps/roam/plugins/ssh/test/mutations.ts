// The mutation check (testing.md rule 12; `test/mutate.ts`) for the ssh plugin's rules: who may test, who gets a
// worker's target (Work on the host needs no mutation of its own: an SSH host gives agents no other tick, so without
// Work an agent has no answer on it at all), staged secrets (their person's, used once), a new host needing newly
// trusted keys, a replaced sign-in leaving the vault, the trusted keys written and forgotten, one write at a time, the
// owner's own setup, a new sign-in reconnecting, Test connection's findings, the askpass broker, the worker's
// connections, Pi's agent, the route, and another system's daemon. The end-to-end and tester
// cases need an sshd and `PI_ROAM_PI_ENV_DAEMONS` (a copy has no cargo build).
// Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/ssh/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/ssh";
const SERVER = [`${S}/test/server.test.ts`];
const E2E = [`${S}/test/e2e.test.ts`];
const DAEMONS = ["test/daemons.test.ts"];
const TESTER = [`${S}/test/tester.test.ts`];
const ASKPASS = [`${S}/test/askpass.test.ts`];
const AGENT = [`${S}/test/agent.test.ts`];
const CONNECTIONS = [`${S}/test/host-connections.test.ts`];
const ROUTE = [`${S}/test/route.test.ts`];
const SETTINGS = [`${S}/test/ssh-host-settings.test.tsx`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "Test connection in a make is a maker's",
		file: `${S}/draft.ts`,
		find: "if (here?.makes?.includes(SshHost.name) !== true) {",
		replace: "if (here === undefined) {",
		tests: SERVER,
		fails: "a person without Make can't test",
	},
	{
		rule: "a worker's target is the session's agent's only",
		file: `${S}/targets.ts`,
		find: 'if (caller.kind !== "agent") return constant(NOT_WORKING);',
		replace: "",
		tests: SERVER,
		fails: "a person gets no target",
	},
	{
		rule: "a staged secret is its person's own",
		file: `${S}/staging.ts`,
		find: "if (entry === undefined || entry.person !== person) throw stale();",
		replace: "if (entry === undefined) throw stale();",
		tests: SERVER,
		fails: "another's handle",
	},
	{
		rule: "a staged secret's handle is used once",
		file: `${S}/staging.ts`,
		find: "\t\tthis.#forget(handle);\n\t\treturn staged;",
		replace: "\t\treturn staged;",
		tests: SERVER,
		fails: "a handle used already",
	},
	{
		rule: "Settings' test of a moved host never asks for its saved sign-in",
		file: `${S}/ssh-host-settings.tsx`,
		find: "const savedHere = !moved && !(keys.length > 0 && secret);",
		replace: "const savedHere = !(keys.length > 0 && secret);",
		tests: SETTINGS,
		fails: "no saved sign-in for a moved host",
	},
	{
		rule: "Settings' Check again asks for the host's key alone, never its saved sign-in",
		file: `${S}/ssh-host-settings.tsx`,
		find: 'const choice = scope === "hostKey" ? undefined : (prepared',
		replace: "const choice = (prepared",
		tests: SETTINGS,
		fails: "the key alone is checked",
	},
	{
		rule: "a new host needs newly trusted keys",
		file: `${S}/access.ts`,
		find: "if (moved && hostKeys.length === 0) {",
		replace: "if (moved && hostKeys.length < 0) {",
		tests: SERVER,
		fails: "a new host without newly trusted keys is refused",
	},
	{
		rule: "a replaced sign-in leaves the vault",
		file: `${S}/access.ts`,
		find: "\t\t\t\tawait secrets.remove({ thing: machine, token }, ctx);\n",
		replace: "",
		tests: SERVER,
		fails: "Pi's key is gone from the vault",
	},
	{
		rule: "a make pins its trusted keys at once",
		file: `${S}/access.ts`,
		find: "// Trusted before the row: a trust that fails leaves no host behind.\n\t\t\t\t\tif (hostKeys.length > 0) await trust(machine, address, hostKeys);",
		replace: "",
		tests: SERVER,
		fails: "the accepted pin is there right after the make",
	},
	{
		rule: "deleting a host forgets its trusted keys",
		file: `${S}/access.ts`,
		find: "await forgetHostKey({ host: alias, knownHostsFile: files.knownHosts, hostKeyAlias: alias });",
		replace: "",
		tests: SERVER,
		fails: "the deleted host's keys are forgotten",
	},
	{
		rule: "one write at a time per host",
		file: `${S}/access.ts`,
		find: "const next = (chains.get(machine) ?? Promise.resolve()).catch(() => {}).then(step);",
		replace: "const next = step();",
		tests: SERVER,
		fails: "both changes hold, the token kept has its secret",
	},
	{
		rule: "this machine's SSH setup is an owner's",
		file: `${S}/access.ts`,
		find: "if (access.owner.value) return;",
		replace: "return;",
		tests: SERVER,
		fails: "a maker who is no owner",
	},
	{
		rule: "a new sign-in starts the server's connection over",
		file: `${S}/ssh-host.ts`,
		find: "? {} : { person }) }, ctx);\n\t\t\t\t\tawait reconnectMachine(thing, ctx);",
		replace: "? {} : { person }) }, ctx);",
		tests: E2E,
		fails: "a new connection after the change",
	},
	{
		rule: "a changed host key fails the test",
		file: `${S}/tester.ts`,
		find: 'if (trusted.length > 0) return finding("changed");',
		replace: "",
		tests: TESTER,
		fails: "a changed key fails",
	},
	{
		rule: "a run ended while ssh signs in resolves only once that ssh exited",
		file: `${S}/tester.ts`,
		find: "else failure = error;",
		replace: "else reject(error);",
		tests: TESTER,
		fails: "the sign-in's ssh exited before the run resolved",
	},
	{
		rule: "a run ended while Pi starts on the host resolves only once its ssh exited",
		file: `${S}/tester.ts`,
		find: "await connection.close();",
		replace: "void connection.close();",
		tests: TESTER,
		fails: "the detection's ssh exited before the run resolved",
	},
	{
		rule: "ssh-add exiting before it reads its input fails by its exit, not the write to its stdin",
		file: `${S}/agent.ts`,
		find: 'if (error.code !== "EPIPE") reject(error);',
		replace: "throw error;",
		tests: [`${S}/test/agent.test.ts`],
		fails: "write EPIPE",
	},
	{
		rule: "a refused sign-in names the methods the host offers",
		file: `${S}/problems.ts`,
		find: 'if (denied !== null) return messages.message("signInRefused", denied[1]!.split(",").join(", "));',
		replace: "",
		tests: TESTER,
		fails: "the host refused the sign-in",
	},
	{
		rule: "an askpass grant answers only as often as granted",
		file: `${S}/askpass.ts`,
		find: "grant.uses -= 1;",
		replace: "",
		tests: ASKPASS,
		fails: "a grant used up answers nothing",
	},
	{
		rule: "a new revision replaces a worker's connection",
		file: `${S}/host-connections.ts`,
		find: " &&\n\t\ta.revision === b.revision",
		replace: "",
		tests: CONNECTIONS,
		fails: "a new revision replaces the connection",
	},
	{
		rule: "a worker's close latches before a lookup resumes",
		file: `${S}/host-connections.ts`,
		find: 'if (this.#closed) throw new Error("ssh: the worker\'s SSH connections closed");',
		replace: "",
		tests: CONNECTIONS,
		fails: "no connection was made after the close",
	},
	{
		rule: "an unconfirmed removal stops the agent",
		file: `${S}/agent.ts`,
		find: "\t\tawait this.#stop(running);\n\t}\n\n\t/** Ends the agent",
		replace: "\t}\n\n\t/** Ends the agent",
		tests: AGENT,
		fails: "an unconfirmed removal stops the agent",
	},
	{
		rule: "a starting agent stops the one a crashed server left",
		file: `${S}/agent.ts`,
		find: '\tawait stopStale(paths.pidFile, "ssh-agent");\n',
		replace: "",
		tests: AGENT,
		fails: "the stale agent is stopped",
	},
	{
		rule: "a route refuses a jump host or proxy command",
		file: `${S}/route.ts`,
		find: "if (route.proxy) {",
		replace: "if (route.proxy && auth === undefined) {",
		tests: ROUTE,
		fails: "refused through ProxyJump",
	},
	{
		rule: "a saved password is tested only at its own destination",
		file: `${S}/access.ts`,
		find: "if (elsewhere) {",
		replace: "if (elsewhere && false) {",
		tests: SERVER,
		fails: "another host",
	},
	{
		rule: "a saved password doesn't go to a new destination",
		file: `${S}/access.ts`,
		find: "if (secret && (moved || hostKeys.length > 0) && signIn === undefined) {",
		replace: "if (secret && false) {",
		tests: SERVER,
		fails: "the saved password doesn't go to the new host",
	},
	{
		rule: "a shared pasted key leaves every host's mark",
		file: `${S}/agent.ts`,
		find: "for (const [host, loaded] of running.loaded) if (loaded === publicKey) running.loaded.delete(host);",
		replace: "",
		tests: SERVER,
		fails: "B's key is in the agent again",
	},
	{
		rule: "a refused password isn't tried again at the same revision",
		file: `${S}/runtime.ts`,
		find: "if (refused !== undefined && refused.revision === revision) {",
		replace: "if (refused !== undefined && false) {",
		tests: [`${S}/test/runtime.test.ts`],
		fails: "a refused sign-in isn't sent again at the same revision",
	},
	{
		rule: "a master stays in the foreground",
		file: `${S}/master.ts`,
		find: '"ControlPersist=no",',
		replace: '"ControlPersist=yes",',
		tests: [`${S}/test/master.test.ts`],
		fails: "the foreground options win over the configuration's",
	},
	{
		rule: "a checkout's daemon build is this machine's system only",
		file: "src/daemons.ts",
		find: "const built = checkout !== undefined && system !== undefined && sameSystem(system, wanted);",
		replace: "const built = checkout !== undefined && system !== undefined;",
		tests: DAEMONS,
		fails: "a checkout build for another system",
	},
];

await mutate(MUTATIONS);
