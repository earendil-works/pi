// The mutation check (testing.md rule 9; `test/mutate.ts`) for the sessions plugin's core rules (ERNDL-1250: the agent
// thing's store, the reports and their fence, the facts and their start pass, the start pass and the sweep), and the
// rules the machine rule and the models added (where a session starts, its model requirement, the choices' checks),
// and the read mark and the status mark (ERNDL-1276).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sessions/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sessions";
const STORE = [`${S}/test/store.test.ts`];
const OWN = [`${S}/test/own-agent.test.ts`];
const FACTS = [`${S}/test/facts.test.ts`];
const PASS = [`${S}/test/start-pass.test.ts`];
const SESSION = [`${S}/test/session.test.ts`];
const THING = [`${S}/test/agent-thing.test.ts`];
const HOLDING = [`${S}/test/holding.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the fence: decided again in the commit's step against the base's current worker",
		file: `${S}/store.ts`,
		find: "if (!current()) throw new StaleReport();",
		replace: "",
		tests: STORE,
	},
	{
		rule: "the fence: an older worker's report is stale",
		file: `${S}/store.ts`,
		find: 'if (!current) return "stale";',
		replace: "",
		tests: STORE,
	},
	{
		rule: "a report writes the observed columns only, never a choice",
		file: `${S}/store.ts`,
		find: "incarnation,\n\t\t\t\t\tseq: report.seq,",
		replace: "incarnation,\n\t\t\t\t\tmodel: row.model,\n\t\t\t\t\tseq: report.seq,",
		tests: STORE,
	},
	{
		rule: "a session is pending while a wake is set (not only while at work)",
		file: `${S}/store.ts`,
		find: "pending: busy > 0 || wakeAt > 0 ? 1 : 0,",
		replace: "pending: busy > 0 ? 1 : 0,",
		tests: STORE,
	},
	{
		rule: "the current worker's report at or below the last seq is behind, answered with that seq",
		file: `${S}/store.ts`,
		find: 'return { kind: "behind" as const, seq: row.seq };',
		replace: "return STALE;",
		tests: STORE,
	},
	{
		rule: "a reporter answered behind goes on after the server's seq",
		file: `${S}/reporter.ts`,
		find: "this.#seq = answer.seq;",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a report whose answer didn't arrive makes the next one whole",
		file: `${S}/reporter.ts`,
		find: "this.#whole = true;\n\t\t\t\t\treturn;",
		replace: "return;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "removing A removes the worker's data through the runner the route uses",
		file: `${S}/store.ts`,
		find: "await (await runtime.value.runner(ctx))?.remove(row.session, ctx);",
		replace: "",
		tests: STORE,
	},
	{
		rule: "an applied report publishes the session's facts",
		file: `${S}/own-agent.ts`,
		find: "await facts.publish({ session }, ctx);",
		replace: "",
		tests: OWN,
	},
	{
		rule: "a publication writes when the World shows other facts (not only when the report changed them)",
		file: `${S}/facts.ts`,
		find: "if (world === undefined || sameAsWorld(factsOf(row), world)) return;",
		replace: "if (world === undefined || world.summary !== null) return;",
		tests: OWN,
	},
	{
		rule: "the start pass publishes through the session's turn, the row read again there",
		file: `${S}/facts.ts`,
		find: "await publish(row.session, context);",
		replace:
			"await setRowFacts(things, SessionWorkspace, { row: row.session, ...factsOf(row) }, context).catch(() => {});",
		tests: FACTS,
	},
	{
		rule: "the start pass runs at the plugin's start",
		file: `${S}/facts.ts`,
		find: "self.onLive(async (ctx) => void (await healFacts(store, things, publish, ctx)));",
		replace: "",
		tests: FACTS,
	},
	{
		rule: "a change of the runner abandons the pass under way: a replaced runner's call holds up nothing",
		file: `${S}/start-pass.ts`,
		find: 'cancelPass?.(new Error("sessions: the runner changed"));',
		replace: "",
		tests: PASS,
	},
	{
		rule: "a change of the wraps is a pass of its own",
		file: `${S}/start-pass.ts`,
		find: "self.on(wraps, changed);",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a pass that fails throws, so its routine runs it again",
		file: `${S}/start-pass.ts`,
		find: "\t\t\t\tthrow error;",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a pass sweeps before it starts anything",
		file: `${S}/start-pass.ts`,
		find: "await sweepGone(runner, store, context);",
		replace: "",
		tests: PASS,
	},
	{
		rule: "an archived session is skipped",
		file: `${S}/start-pass.ts`,
		find: ".filter(({ archived }) => !archived)",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a refused make runs the agent thing's deleted",
		file: `${S}/agent-thing.ts`,
		find: "await (await ctx.get(AgentStore, {})).remove({ agent: thing }, ctx);",
		replace: "",
		tests: SESSION,
	},
	{
		rule: "a session's model is one its agents are offered there (the make's model requirement)",
		file: `${S}/session.ts`,
		find: 'model === null ? start.requires : [...start.requires, { kind: "model", workspace: parent, model }],',
		replace: "start.requires,",
		tests: SESSION,
	},
	{
		rule: "a preset is taken only on a machine the maker may use",
		file: `${S}/start-location.ts`,
		find: "if (answer !== undefined && machineAvailable(caller, answer))\n\t\t\treturn at(preset,",
		replace: "if (answer !== undefined)\n\t\t\treturn at(preset,",
		tests: SESSION,
	},
	{
		rule: "a chosen model is one the session's providers offer",
		file: `${S}/agent-thing.ts`,
		find: "if (args.model !== null) await checkModel(runtime.value.host, workspace, args.model, ctx);",
		replace: "",
		tests: THING,
	},
	{
		rule: "a move needs the session's agents' Work there",
		file: `${S}/choice-checks.ts`,
		find: "checkMachine(location.machine, agents, await machineAnswer(things, session, location.machine, agents, ctx));",
		replace: "",
		tests: THING,
	},
	{
		rule: "an interface part takes a thing at the binding selected for its interface version",
		file: `${S}/holding.ts`,
		find: 'if (chosen.kind === "bound") want(chosen.binding.contract, interfaceSlot(face, plugin));',
		replace:
			'if (chosen.kind === "bound") want(own?.info.contract ?? chosen.binding.contract, interfaceSlot(face, plugin));',
		tests: HOLDING,
	},
	{
		rule: "parts selecting the same binding share one reference",
		file: `${S}/holding.ts`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "const key = `${contract.version}:${contract.fingerprint}`;",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text put in its place, a template literal there.
		replace: "const key = `${contract.version}:${contract.fingerprint}:${slot}`;",
		tests: HOLDING,
	},
	{
		rule: "a slot whose things didn't change keeps its array",
		file: `${S}/holding.ts`,
		find: "const list = due.has(slot) ? lists.get(slot) : last?.things.get(slot);",
		replace: "const list = due.has(slot) ? lists.get(slot) : [...(last?.things.get(slot) ?? [])];",
		tests: HOLDING,
	},
	{
		rule: "the first set is published once every reference settled",
		file: `${S}/holding.ts`,
		find: "if (last === undefined && !this.#bounded && !entries.every((entry) => entry.settled)) return;",
		replace: "",
		tests: HOLDING,
	},
	{
		rule: "the reporter reports again when the session's settings change (a move)",
		file: `${S}/reporter.ts`,
		find: "moved.start(async () => reporter.changed());",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a reference no longer live takes its thing away",
		file: `${S}/holding.ts`,
		find: '(state.kind === "loading" && !entry.settled)',
		replace: 'state.kind === "loading"',
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the agent thing gives its conversations' choices",
		file: `${S}/agent-thing.ts`,
		find: 'self.list("settings", [[store.settings.of, { agent: thing }]])',
		replace: 'self.list("settings", [[store.settings.of, { agent: "" }]])',
		tests: THING,
	},
	{
		rule: "OwnAgent gives the session's choices",
		file: `${S}/own-agent.ts`,
		find: 'self.list("choices", [[store.settings.of, agent]])',
		replace: 'self.list("choices", [[store.settings.of, { agent: "" }]])',
		tests: OWN,
	},
	{
		rule: "the worker follows each change of the choices",
		file: `${S}/settings.ts`,
		find: "const rows = own.choices.value.rows;",
		replace: "const rows = chosen ?? own.choices.value.rows;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a change of the defaults alone keeps the choices' map",
		file: `${S}/settings.ts`,
		find: "if (rows !== chosen) conversations = new Map(",
		replace: "conversations = new Map(",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a denial while OwnAgent's members open is no failure of the settings follower",
		file: `${S}/settings.ts`,
		find: 'if (context.abortSignal?.aborted !== true && own.state.value.kind === "live") throw error;',
		replace: "throw error;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the settings follower follows OwnAgent's members again after a restore",
		file: `${S}/settings.ts`,
		find: "for (;;) {",
		replace: "for (let spells = 0; spells < 1; spells++) {",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the nearest defaults leave out a thing hidden where the session is made",
		file: `${S}/session.ts`,
		find: "findLast((row) => !row.hidden)",
		replace: "findLast(() => true)",
		tests: SESSION,
	},
	{
		rule: "the reporter reads nothing of a harness closing at the session's end",
		file: `${S}/reporter.ts`,
		find: "if (now === undefined || now.harness.closing) return;",
		replace: "if (now === undefined) return;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the settings follower ends the worker at once when it sees the end",
		file: `${S}/settings.ts`,
		find: "\t\t\t\t\truntime.value.end();\n",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "target §20: failed comes before unread (ERNDL-1276)",
		file: `${S}/contract.web.ts`,
		find: 'if (row.attention === "failed") return "failed";',
		replace: "",
		tests: [`${S}/test/contract.web.test.ts`],
	},
	{
		rule: "target §20: unread is the read mark before the newest answer (ERNDL-1276)",
		file: `${S}/contract.web.ts`,
		find: "read < answered",
		replace: "read <= answered",
		tests: [`${S}/test/contract.web.test.ts`],
	},
	{
		rule: "target §20: a row without the read mark is never unread (ERNDL-1276)",
		file: `${S}/contract.web.ts`,
		find: 'typeof read === "number" && typeof answered === "number" && read < answered',
		replace: 'typeof answered === "number" && (read ?? 0) < answered',
		tests: [`${S}/test/contract.web.test.ts`],
	},
	{
		rule: "target §20: unread comes before working (ERNDL-1276)",
		file: `${S}/contract.web.ts`,
		find: "const read = row.marks[ReadAt.name];",
		replace: 'if (row.attention === "working") return "working";\n\tconst read = row.marks[ReadAt.name];',
		tests: [`${S}/test/contract.web.test.ts`],
	},
	{
		rule: "target §20: the sessions plugin serves its read mark (ERNDL-1276)",
		file: `${S}/server.ts`,
		find: "serveMarks(host, [ReadAt]);",
		replace: "",
		tests: [`${S}/test/lists.test.ts`],
	},
	{
		rule: "target §20: the read mark only rises (ERNDL-1276)",
		file: `${S}/contract.ts`,
		find: "{ rises: true }",
		replace: "{}",
		tests: [`${S}/test/lists.test.ts`],
	},
];

await mutate(MUTATIONS);
