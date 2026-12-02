// The mutation check (testing.md rule 9; `test/mutate.ts`) for the sessions plugin's core rules (ERNDL-1250: the agent
// thing's store, the reports and their fence, the facts and their start pass, the waker and the sweep).
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sessions/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sessions";
const STORE = [`${S}/test/store.test.ts`];
const OWN = [`${S}/test/own-agent.test.ts`];
const FACTS = [`${S}/test/facts.test.ts`];
const WAKER = [`${S}/test/waker.test.ts`];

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
		rule: "the worker's waiting count is stored as reported",
		file: `${S}/store.ts`,
		find: "waiting: report.waiting ?? row.waiting,",
		replace: "waiting: row.waiting,",
		tests: STORE,
	},
	{
		rule: "removing A removes the worker's data through the runner the route uses",
		file: `${S}/store.ts`,
		find: "await (await runtime.value.runner(ctx))?.remove(row.session);",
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
		rule: "a wake behind the cursor is due at once",
		file: `${S}/waker.ts`,
		find: "if (turn.live && wakeAt <= after.value.after) await wake([session], turn.number, context);",
		replace: "",
		tests: WAKER,
	},
	{
		rule: "deadlines are followed only once the runner's pass ran",
		file: `${S}/waker.ts`,
		find: "if (!turn.live || at === undefined) return;",
		replace: "if (at === undefined) return;",
		tests: WAKER,
	},
	{
		rule: "a pass reads only the wakes due in it",
		file: `${S}/store.ts`,
		find: ".where((row) => and(gt(row.wakeAt, from), lte(row.wakeAt, to)))",
		replace: ".where((row) => gt(row.wakeAt, from))",
		tests: WAKER,
		fails: "later rows read for one due wake",
	},
	{
		rule: "a runner's turn sweeps before it starts anything",
		file: `${S}/waker.ts`,
		find: "await sweepGone(runner, store, context);",
		replace: "",
		tests: WAKER,
	},
	{
		rule: "an archived due session is skipped",
		file: `${S}/waker.ts`,
		find: ".filter(({ archived }) => !archived)",
		replace: "",
		tests: WAKER,
	},
];

await mutate(MUTATIONS);
