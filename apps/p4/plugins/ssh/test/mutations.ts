// The mutation check (testing.md rule 12; `test/mutate.ts`) for the ssh plugin's rules: who may scan a host's keys,
// who gets a worker's target (Work on the host needs no mutation of its own: an SSH host gives agents no other tick,
// so without Work an agent has no answer on it at all), a new host needing newly trusted keys, Pi's key leaving the
// vault with the machine's own chosen, the trusted keys written and forgotten, a saved address starting the connection
// over, and another system's daemon. The end-to-end case needs an sshd and `P4_PI_ENV_DAEMONS` (a copy has no cargo build).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/ssh/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/ssh";
const SERVER = [`${S}/test/server.test.ts`];
const E2E = [`${S}/test/e2e.test.ts`];
const DAEMONS = ["test/daemons.test.ts"];
const AGENT = [`${S}/test/agent.test.ts`];
const CONNECTIONS = [`${S}/test/host-connections.test.ts`];
const ROUTE = [`${S}/test/route.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a scan admits only a person who may make an SSH host there",
		file: `${S}/host-keys.ts`,
		find: "return makes?.includes(SshHost.name) === true ? MAKER : NO_MAKE;",
		replace: "return MAKER;",
		tests: SERVER,
		fails: "a person without Make can't scan",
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
		rule: "a new host needs newly trusted keys",
		file: `${S}/access.ts`,
		find: "if (moved && hostKeys.length === 0) {",
		replace: "if (moved && hostKeys.length < 0) {",
		tests: SERVER,
		fails: "a new host without newly trusted keys is refused",
	},
	{
		rule: "choosing the machine's own key removes Pi's key from the vault",
		file: `${S}/access.ts`,
		find: "\t\t\t\tawait secrets.remove({ thing: machine, token }, ctx);\n",
		replace: "",
		tests: SERVER,
		fails: "Pi's key is gone from the vault",
	},
	{
		rule: "a prepare trusts the stored keys under the host's alias",
		file: `${S}/access.ts`,
		find: "hostKeys.map((key) =>",
		replace: "[].map((key: string) =>",
		tests: SERVER,
		fails: "the host's keys are trusted under its alias",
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
		rule: "a saved address starts the server's connection over",
		file: `${S}/ssh-host.ts`,
		find: "\tawait reconnectMachine(thing, ctx);\n",
		replace: "",
		tests: E2E,
		fails: "a new connection after the change",
	},
	{
		rule: "a checkout's daemon build is this machine's system only",
		file: "src/daemons.ts",
		find: "const built = checkout !== undefined && system !== undefined && sameSystem(system, wanted);",
		replace: "const built = checkout !== undefined && system !== undefined;",
		tests: DAEMONS,
		fails: "a checkout build for another system",
	},
	{
		rule: "one write at a time per host",
		file: `${S}/access.ts`,
		find: "const next = (chains.get(machine) ?? Promise.resolve()).catch(() => {}).then(step);",
		replace: "const next = step();",
		tests: SERVER,
		fails: "the stored token's secret is there",
	},
	{
		rule: "a make pins its trusted keys at once",
		file: `${S}/access.ts`,
		find: "revision: 1, retired: [] } }, ctx);\n\t\t\t\t\tawait trust(machine, address, hostKeys);",
		replace: "revision: 1, retired: [] } }, ctx);",
		tests: SERVER,
		fails: "the accepted pin is there right after the make",
	},
	{
		rule: "this machine's SSH setup is an owner's",
		file: `${S}/ssh-host.ts`,
		find: "if (access.owner.value) return;",
		replace: "return;",
		tests: SERVER,
		fails: "a maker who is no owner can't use it",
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
		find: "\tawait stopStale(paths.pidFile);\n",
		replace: "",
		tests: AGENT,
		fails: "the stale agent is stopped",
	},
	{
		rule: "a route carries none of the server user's credentials",
		file: `${S}/route.ts`,
		find: '["hostname", "HostName"],',
		replace: '["hostname", "HostName"],\n\t["identityfile", "IdentityFile"],',
		tests: ROUTE,
		fails: "offering Pi's key alone",
	},
];

await mutate(MUTATIONS);
