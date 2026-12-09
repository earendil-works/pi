// The mutation check (testing.md rule 12; `test/mutate.ts`) for the radius-machines plugin's rules: a make is an
// owner's and names a machine Radius lists, Radius's answers are wire input, a refused upgrade says why from its own
// status, no Radius body reaches a problem or the relay's answer and the log holds no bearer, a worker's target is the
// session's agent's only, the relay refuses an unknown or revoked ticket, Work is checked at each open and its loss,
// a delete and a sign-out close open channels, and each channel's outcome is the machine's last problem. The channel,
// revocation and end-to-end cases need a pi-env daemon (`P4_PI_ENV_DAEMONS` in a copy, which has no cargo build).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/radius-machines/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const R = "plugins/radius-machines";
const SERVER = [`${R}/test/server.test.ts`];
const CHANNEL = [`${R}/test/channel.test.ts`];
const E2E = [`${R}/test/e2e.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a Radius machine is an owner's to make",
		file: `${R}/machine.ts`,
		find: 'if (by.kind === "person") await ownerOnly(by.person, ctx);',
		replace: "",
		tests: SERVER,
		fails: "an Editor who is no owner",
	},
	{
		rule: "a make names one of the owner's machines at Radius",
		file: `${R}/machine.ts`,
		find: "const listed = (await api.list(ctx)).find((one) => one.server === input.server);",
		replace: "const listed = (await api.list(ctx))[0];",
		tests: SERVER,
		fails: "notListed",
	},
	{
		rule: "Radius's answers are wire input",
		file: `${R}/radius-api.ts`,
		find: "if (wrong !== undefined) throw",
		replace: "if (wrong !== undefined && false) throw",
		tests: SERVER,
		fails: "radiusFailed",
	},
	{
		rule: "a refused upgrade says why from its own status",
		file: `${R}/channel.ts`,
		find: 'if (status === 503) return radiusError(messages.message("machineOffline"), details);',
		replace: "",
		tests: CHANNEL,
		fails: "machineOffline",
	},
	{
		rule: "no Radius body reaches a problem",
		file: `${R}/channel.ts`,
		find: "reject(refusal(status));",
		replace: 'reject(radiusError(messages.message("machineOffline"), body));',
		tests: CHANNEL,
		fails: "no bearer in a problem",
	},
	{
		rule: "the server's log never holds the bearer",
		file: `${R}/radius-api.ts`,
		find: "redacted(body, bearer)",
		replace: "body",
		tests: CHANNEL,
		fails: "the bearer redacted in the log",
	},
	{
		rule: "a refusal crosses the relay as its message key alone",
		file: `${R}/relay.ts`,
		find: "const key = problemOf(error).message.key;",
		replace: "const key = JSON.stringify(problemOf(error));",
		tests: CHANNEL,
		fails: "no details cross the relay",
	},
	{
		rule: "a worker's target is the session's agent's only",
		file: `${R}/targets.ts`,
		find: 'if (caller.kind !== "agent") return constant(NOT_WORKING);',
		replace: "",
		tests: SERVER,
		fails: "no session's agent",
	},
	{
		rule: "the relay refuses an unknown ticket",
		file: `${R}/relay.ts`,
		find: "const ticketed = this.#tickets.get(ticket);",
		replace: "const ticketed = this.#tickets.get(ticket) ?? [...this.#tickets.values()][0];",
		tests: CHANNEL,
		fails: "an unknown ticket is refused",
	},
	{
		rule: "a revoked ticket is refused",
		file: `${R}/relay.ts`,
		find: "if (ticket !== undefined) this.#tickets.delete(ticket);",
		replace: "",
		tests: CHANNEL,
		fails: "a revoked ticket is refused",
	},
	{
		rule: "Work is checked at each channel open",
		file: `${R}/machine-channels.ts`,
		find: "if (ticket.work !== undefined && !ticket.work.works.value) throw",
		replace: "if (false) throw",
		tests: SERVER,
		fails: "the held target is refused",
	},
	{
		rule: "withdrawn Work closes the agent's open channels",
		file: `${R}/machine-channels.ts`,
		find: "\t\t\t\t\trelay.value.close(ticket.key);",
		replace: "",
		tests: SERVER,
		fails: "the open channel closed",
	},
	{
		rule: "deleting a machine closes its channels",
		file: `${R}/machine-channels.ts`,
		find: "relay.value.revokeMachine(machine);",
		replace: "",
		tests: SERVER,
		fails: "the held target is refused",
	},
	{
		rule: "a sign-out closes every open channel",
		file: `${R}/machine-channels.ts`,
		find: "\t\t\t\t\trelay.value.closeAll();",
		replace: "",
		tests: SERVER,
		fails: "the open channel closed",
	},
	{
		rule: "each channel's outcome is the machine's last problem",
		file: `${R}/machine-channels.ts`,
		find: "await store.report({ thing: ticket.machine, problem: null }, ctx);",
		replace: "",
		tests: E2E,
	},
];

await mutate(MUTATIONS);
