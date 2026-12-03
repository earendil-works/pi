// The mutation check (testing.md rule 9; `test/mutate.ts`) for the coding app's rules (ERNDL-1275, 1277, 1278): the
// project's fixed Defaults from its make input and the nearest defaults, the machine rule at its make, the main area
// by focus, the first-login condition, the rail's levels and sessions and their orders, inert rows as text, a level on
// the path expanded, the rows' full-path address with the app kept, the registry's slot rule and header order, the
// read mark written by the frame with the rise refusal taken as done, the chip's Configure gate, and code mode's card.
// Run by hand (through `heavy.sh test`; the page rules with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm
// test`:   node --conditions=source --disable-warning=ExperimentalWarning plugins/coding/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const C = "plugins/coding";
const PROJECT = [`${C}/test/project.test.ts`];
const APP = [`${C}/test/coding-app.test.ts`];
const RAIL = [`${C}/test/rail.test.ts`];
const FRAME = [`${C}/test/session-frame.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "the project's Defaults are fixed",
		file: `${C}/project.ts`,
		find: "input: { defaults }, fixed: true }",
		replace: "input: { defaults }, fixed: false }",
		tests: PROJECT,
	},
	{
		rule: "the project's Defaults start in its folder",
		file: `${C}/project.ts`,
		find: "location: { machine, folder: input.folder },",
		replace: 'location: { machine, folder: "/" },',
		tests: PROJECT,
	},
	{
		rule: "a model left out is the nearest defaults'",
		file: `${C}/project.ts`,
		find: "input.model !== undefined ? input.model : above.model",
		replace: "input.model ?? null",
		tests: PROJECT,
	},
	{
		rule: "shared is the nearest defaults'",
		file: `${C}/project.ts`,
		find: "shared: above.shared,",
		replace: "shared: true,",
		tests: PROJECT,
	},
	{
		rule: "a maker who may not use the machine is refused at once",
		file: `${C}/project.ts`,
		find: 'if (caller.kind !== "server")',
		replace: "if (false)",
		tests: PROJECT,
	},
	{
		rule: "a session focus draws the session frame",
		file: `${C}/coding-app.tsx`,
		find: "if (kind === SessionWorkspace.name) return",
		replace: "if (false) return",
		tests: APP,
	},
	{
		rule: "a project focus draws the project screen",
		file: `${C}/coding-app.tsx`,
		find: "if (kind === Project.name) return",
		replace: "if (false) return",
		tests: APP,
	},
	{
		rule: "the first-login ask shows only while no model reaches a new session",
		file: `${C}/first-login.tsx`,
		find: "rows.length > 0",
		replace: "rows.length >= 0",
		tests: APP,
	},
	{
		rule: "sessions aren't level rows",
		file: `${C}/rail-level.tsx`,
		find: "children.filter((row) => row.kind !== SessionWorkspace.name).sort(compareNames)",
		replace: "children.filter(() => true).sort(compareNames)",
		tests: RAIL,
	},
	{
		rule: "sessions newest first",
		file: `${C}/rail-level.tsx`,
		find: "return touchedAt(b) - touchedAt(a);",
		replace: "return touchedAt(a) - touchedAt(b);",
		tests: RAIL,
	},
	{
		rule: "an inert level row is text",
		file: `${C}/rail-level.tsx`,
		find: '{row.presence.kind === "inert" ? (',
		replace: "{false ? (",
		tests: RAIL,
	},
	{
		rule: "a level on the address's path is expanded",
		file: `${C}/rail-tree.tsx`,
		find: "toggled.get(id) ?? onPath.has(id)",
		replace: "toggled.get(id) ?? false",
		tests: [`${C}/test/rail-cost.test.ts`],
	},
	{
		rule: "a row's address keeps the app",
		file: `${C}/rail-row.tsx`,
		find: '{ kind: "workspace", workspace: row.id }, APP);',
		replace: '{ kind: "workspace", workspace: row.id });',
		tests: RAIL,
	},
	{
		rule: "the first transcript in plugin order is used",
		file: `${C}/session-parts.ts`,
		find: "transcript ??= entry.Transcript;",
		replace: "transcript = entry.Transcript;",
		tests: [`${C}/test/session-parts.test.ts`, ...FRAME],
	},
	{
		rule: "header items in plugin order",
		file: `${C}/session-parts.ts`,
		find: "header.push(entry);",
		replace: "header.unshift(entry);",
		tests: [`${C}/test/session-parts.test.ts`, ...FRAME],
	},
	{
		rule: "the frame writes the read mark from what the transcript showed",
		file: `${C}/session-frame.tsx`,
		find: "onShown={onShown}",
		replace: "onShown={undefined}",
		tests: FRAME,
	},
	{
		rule: "a read mark below the stored one is taken as done",
		file: `${C}/mark-read.ts`,
		find: 'messageOf(failure)?.key === "markBelow") return;',
		replace: 'messageOf(failure)?.key === "nothing") return;',
		tests: FRAME,
	},
	{
		rule: "the chip changes the model only with Configure",
		file: `${C}/model-chip.tsx`,
		find: 'withTicks(agent, "configure")',
		replace: 'withTicks(agent, "read")',
		tests: FRAME,
	},
	{
		rule: "code mode's card counts the script's failed calls",
		file: "plugins/transcript/script-detail.tsx",
		find: '(nested) => nested.status === "error"',
		replace: "() => false",
		tests: ["plugins/transcript/test/codemode-card.test.ts"],
	},
];

await mutate(MUTATIONS);
