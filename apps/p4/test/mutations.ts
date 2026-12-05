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
		find: "const { person, name } = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);",
		replace:
			'const name = "Owner"; const person = await (await ctx.get(ThingsStore, {})).createPerson({ name, madeBy: MANUAL }, ctx);',
		tests: ["test/test-people.test.ts"],
		fails: "owner answers the machine's owner",
	},
];

await mutate(MUTATIONS);
