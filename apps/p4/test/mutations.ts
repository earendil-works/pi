// The mutation check (testing.md rule 12; `test/mutate.ts`) for the base's rules. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "./mutate.ts";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1331: the agent's session is its workspace's id, so the holding holds what it is given there",
		file: "src/api/v1/test-harness.ts",
		find: "const session = sessionOf(workspace);",
		replace: "const session = sessionOf(pi);",
		tests: ["test/test-harness.test.ts"],
		fails: "the counter held",
	},
	{
		rule: "ERNDL-1331: the model answers with the steps `respond` set",
		file: "src/api/v1/test-harness.ts",
		find: "respond: (steps) => model.faux.setResponses([...steps]),",
		replace: "respond: () => model.faux.setResponses([]),",
		tests: ["test/test-harness.test.ts"],
		fails: "the run is answered by the faux steps",
	},
	{
		rule: "ERNDL-1331: a restart starts the next worker on the same store",
		file: "src/api/v1/test-harness.ts",
		find: 'const store: ChordStore = await openPrivateStore(join(dir, "store.sqlite"), context);',
		replace:
			'const store: ChordStore = await openPrivateStore(join(dir, "store-" + Date.now() + ".sqlite"), context);',
		tests: ["test/test-harness.test.ts"],
		fails: "the conversation resumes on the same store",
	},
	{
		rule: "ERNDL-1331: a reload ships the server's current worker scripts",
		file: "src/api/v1/test-harness.ts",
		find: 'throwFailed("reload", (await worker.plugins.reload(worker.host, scripts, ctx)).failed);',
		replace: 'throwFailed("reload", scripts.length < 0 ? [] : []);',
		tests: ["test/test-harness.test.ts"],
		fails: "the reload shipped the edit",
	},
	{
		rule: "ERNDL-1331 r2: held waits until its predicate holds for the thing's entry",
		file: "src/api/v1/test-harness.ts",
		find: "return entry !== undefined && done(entry);",
		replace: "return entry !== undefined;",
		tests: ["test/test-harness.test.ts"],
		fails: "held answers the entry its predicate waited for",
	},
	{
		rule: "ERNDL-1331 r2: results and sections are the main conversation's latest request as the model received it",
		file: "src/api/v1/test-harness.ts",
		find: "if (options?.sessionId !== undefined && options.sessionId === model.main) model.last = context.messages;",
		replace: "if (options?.sessionId === undefined) model.last = context.messages;",
		tests: ["test/test-harness.test.ts"],
		fails: "the hook's section reached the model",
	},
	{
		rule: "ERNDL-1331 r2: ask sends its input under a request id of its own",
		file: "src/api/v1/test-harness.ts",
		find: "requestId: randomUUID(),",
		replace: 'requestId: "ask-1",',
		tests: ["test/test-harness.test.ts"],
		fails: "ask's input took the other submission's place",
	},
	{
		rule: "ERNDL-1331 r2: close is for good: a restart after it is refused",
		file: "src/api/v1/test-harness.ts",
		find: 'if (closing !== undefined) return Promise.reject(new Error("testHarness: restarted after its close"));',
		replace: "",
		tests: ["test/test-harness.test.ts"],
		fails: "the closed harness refuses its restart",
	},
	{
		rule: "ERNDL-1331 r2: close waits for a restart under way and stops the worker it started",
		file: "src/api/v1/test-harness.ts",
		find: "await restarting?.catch(() => {});",
		replace: "",
		tests: ["test/test-harness.test.ts"],
		fails: "the restarted worker's store is closed",
	},
	{
		rule: "ERNDL-1331 r2: a failed start stops what it acquired",
		file: "src/api/v1/test-harness.ts",
		find: "await stop(context).catch((closed: unknown) => {",
		replace: "await Promise.resolve().catch((closed: unknown) => {",
		tests: ["test/test-harness.test.ts"],
		fails: "the failed start's store is closed",
	},
	{
		rule: "ERNDL-1523: person is put into each workspace `in` names",
		file: "src/api/v1/test-people.ts",
		find: "for (const workspace of workspaces) {",
		replace: "for (const workspace of workspaces.slice(1)) {",
		tests: ["test/test-people.test.ts"],
		fails: "a person is put into each workspace of `in` by hand",
	},
	{
		rule: "ERNDL-1523: person is put into no workspace `in` doesn't name",
		file: "src/api/v1/test-people.ts",
		find: "for (const workspace of workspaces) {",
		replace:
			"for (const workspace of [...workspaces, ...(workspaces.length > 1 ? [await store.pi({}, ctx)] : [])]) {",
		tests: ["test/test-people.test.ts"],
		fails: "a person is put into each workspace of `in` by hand",
	},
	{
		rule: "ERNDL-1523: person is made and put in by hand",
		file: "src/api/v1/test-people.ts",
		find: 'const MANUAL = { kind: "manual" } as const;',
		replace: 'const MANUAL = { kind: "plugin", plugin: "test" } as const;',
		tests: ["test/test-people.test.ts"],
		fails: "the person is stored, made by hand",
	},
	{
		rule: "ERNDL-1523: owner answers the machine's owner",
		file: "src/api/v1/test-people.ts",
		find: "const { person, name } = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);",
		replace:
			'const name = "Owner"; const person = await (await ctx.get(ThingsStore, {})).createPerson({ name, madeBy: MANUAL }, ctx);',
		tests: ["test/test-people.test.ts"],
		fails: "owner answers the machine's owner",
	},
	{
		rule: "ERNDL-1539 r1: an address's ?app= of other characters names nothing",
		file: "src/api/v1/route.ts",
		find: "return value !== null && VIEW_ID.test(value) ? (value as ViewId) : undefined;",
		replace: "return value !== null ? (value as ViewId) : undefined;",
		tests: ["test/route.test.ts"],
		fails: "a malformed app names nothing",
	},
	{
		rule: "ERNDL-1539 r1: a view or app id past the address's bound is refused at declaration",
		file: "src/api/v1/plugin.ts",
		find: "if (!new RegExp(VIEW_ID_PATTERN).test(id))",
		replace: "if (id.length > 100000)",
		tests: ["test/plugin.test.ts"],
		fails: "a long view id is refused",
	},
	{
		rule: "ERNDL-1539 r1 recheck: both choices are read off the query as written",
		file: "src/api/v1/route.ts",
		find: "if (asked.app !== null && asked.view !== null) return UNKNOWN;",
		replace: "if (choiceOf(asked.app) !== undefined && choiceOf(asked.view) !== undefined) return UNKNOWN;",
		tests: ["test/route.test.ts"],
		fails: "both choices are no address",
	},
	{
		rule: "ERNDL-1539 r1 recheck: a choice on Settings is stray as written",
		file: "src/api/v1/route.ts",
		find: "const named = asked.app !== null || asked.view !== null;",
		replace: "const named = app !== undefined || view !== undefined;",
		tests: ["test/route.test.ts"],
		fails: "a malformed choice on Settings is stray",
	},
];

await mutate(MUTATIONS);
