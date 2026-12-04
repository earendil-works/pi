// The mutation check (testing.md rule 12; `test/mutate.ts`) for the base's rules. Run by hand (through
// `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "./mutate.ts";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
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
		find: "const { person: id, name } = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);",
		replace:
			'const name = "Owner"; const id = await (await ctx.get(ThingsStore, {})).createPerson({ name, madeBy: MANUAL }, ctx);',
		tests: ["test/test-people.test.ts"],
		fails: "owner answers the machine's owner",
	},
	{
		rule: "ERNDL-1160: staged data not marked complete is dropped, never taken",
		file: "src/files.ts",
		find: "if (entries.includes(COMPLETE)) {",
		replace: "if (entries.length > 0) {",
		tests: ["test/files.test.ts"],
		fails: "staging cut off takes nothing",
	},
	{
		rule: "ERNDL-1160: staged data marked complete replaces its namesakes",
		file: "src/files.ts",
		find: "await rename(join(staged, name), join(dataDir, name));",
		replace: "",
		tests: ["test/files.test.ts"],
		fails: "complete staging replaces the server store",
	},
	{
		rule: "ERNDL-1160: a start takes the staged data before it opens the store",
		file: "src/server.ts",
		find: "await takeStaged(dataDir);",
		replace: "",
		tests: ["plugins/backup/test/onboarding.test.ts"],
		fails: "the restarted Pi has the old Pi's session",
	},
	{
		rule: "ERNDL-1160: the supervisor starts a server that asked to restart again at once, as no crash",
		file: "src/supervisor.ts",
		find: "if (!stopping && ended.code === RESTART_EXIT) {",
		replace: "if (false) {",
		tests: ["test/command.test.ts"],
		fails: "the supervisor says the server restarts",
	},
];

await mutate(MUTATIONS);
