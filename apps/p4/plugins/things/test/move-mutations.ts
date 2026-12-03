// The mutation check's rules for moving a workspace (ERNDL-1343; testing.md rule 9), each undone: the move's check
// and its group uses, the sweep by parent, the pre-move report's rules, a move's reach in the World, the page's drag
// and follow. Spread into the things plugin's `mutations.ts`; the browser ones run with `P4_BROWSER_TESTS=1`.

import type { Mutation } from "../../../test/mutate.ts";

const T = "plugins/things";
const MOVE = `${T}/test/move-workspace.test.ts`;

/** Moving a workspace's rules, each undone (see the file's head). */
export const MOVES: readonly Mutation[] = [
	{
		rule: "ERNDL-1343: a workspace never moves into itself or below it",
		file: `${T}/tree.ts`,
		find: "if (c.workspaces.get({ workspace: to })!.pathText.startsWith(line.pathText)) {",
		replace: "if (to === workspace) {",
		tests: [MOVE],
		fails: "a move below itself",
	},
	{
		rule: "ERNDL-1343: a workspace of a kind no plugin registers can't move",
		file: `${T}/tree.ts`,
		find: "if (data === undefined) {",
		replace: "if (data === null) {",
		tests: [MOVE],
		fails: "a workspace of an unregistered kind is refused notMovedHere",
	},
	{
		rule: "ERNDL-1343: only the groups whose manager the workspace leaves lose their uses",
		file: `${T}/tree.ts`,
		find: ".filter((at) => !staying.has(at));",
		replace: ".filter(() => true);",
		tests: [MOVE],
		fails: "only the uses in the subtree of groups whose manager it leaves are removed",
	},
	{
		rule: "ERNDL-1343: only the uses in the moved subtree are removed",
		file: `${T}/tree.ts`,
		find: "return paths.get(workspace)?.startsWith(from) === true;",
		replace: "return paths.get(workspace) !== undefined;",
		tests: [MOVE],
		fails: "only the uses in the subtree of groups whose manager it leaves are removed",
	},
	{
		rule: "ERNDL-1343: the sweep clears what is left below a cut deepest first",
		file: `${T}/store.ts`,
		find: "deepest = at = child;",
		replace: "return child;",
		tests: [`${T}/test/removal.test.ts`],
		fails: "the sweep clears a workspace after everything below it",
	},
	{
		rule: "ERNDL-1343: a removal through a parent is checked against the line at the write's turn",
		file: `${T}/tree.ts`,
		find: "if (parent !== undefined && line?.parent !== parent) throw notWorkspaceBelow(workspace, parent);",
		replace: "",
		tests: [`${T}/test/workspace-object.test.ts`],
		fails: "is not a workspace below",
	},
	{
		rule: "ERNDL-1343: the report compares what the workspace has now with `to`, not its parent",
		file: `${T}/move-report.ts`,
		find: "const now = rules.accessOf(workspace);",
		replace: "const now = rules.accessOf(c.workspaces.get({ workspace })!.parent);",
		tests: [MOVE],
		fails: "a workspace hiding people from above loses nobody",
	},
	{
		rule: "ERNDL-1343: who has an entry of their own in the workspace loses nothing",
		file: `${T}/move-report.ts`,
		find: "if (c.members.get({ workspace, partyKey: party }) === undefined) parties.push(party);",
		replace: "parties.push(party);",
		tests: [MOVE],
		fails: "only who has no entry of their own at W loses it",
	},
	{
		rule: "ERNDL-1343: a nearest-stacking thing the destination replaces with its own kind's is no loss",
		file: `${T}/move-report.ts`,
		find: "if (replaced.has(given.kind) || c.links.get({ workspace, thing }) !== undefined) continue;",
		replace: "if (c.links.get({ workspace, thing }) !== undefined) continue;",
		tests: [MOVE],
		fails: "B gives its own Defaults: A's is no loss",
	},
	{
		rule: "ERNDL-1343: the report is refused exactly as the move",
		file: `${T}/store.ts`,
		find: "if (permission !== undefined && !permission.allowed(reads.rules)) throw permission.refusal();",
		replace: "",
		tests: [MOVE],
		fails: "a report without Link at the destination",
	},
	{
		rule: "ERNDL-1343: the report says when archived sessions below are left out",
		file: `${T}/store.ts`,
		find: "archived: await tree.archivedBelow(tx, found.from)",
		replace: "archived: false",
		tests: [MOVE],
		fails: "archived sessions below are said to be left out",
	},
	{
		rule: "ERNDL-1343: a failed contribution fails the report",
		file: `${T}/store.ts`,
		find: "referencesRegistry.value.map((references) => references.references(read.losses.things, under, ctx)),",
		replace:
			"referencesRegistry.value.map((references) => references.references(read.losses.things, under, ctx).catch(() => [])),",
		tests: [MOVE],
		fails: "a failed choices read fails the report",
	},
	{
		rule: "ERNDL-1343: the contributions read the subtree by its root's identity",
		file: `${T}/thing-references.ts`,
		find: "const root = () => c.workspaces.get({ workspace })?.pathText;",
		replace: "const captured = c.workspaces.get({ workspace })?.pathText;\n\tconst root = () => captured;",
		tests: [MOVE],
		fails: "an ancestor's move during the read keeps the choice counted",
	},
	{
		rule: "ERNDL-1343: a move reaches the views above its old place",
		file: `${T}/world-views.ts`,
		find: "for (const path of [before.pathText, after.pathText]) {",
		replace: "for (const path of [after.pathText]) {",
		tests: [`${T}/test/world-views.test.ts`],
		fails: "the view at the old parent loses the moved session",
	},
	{
		rule: "ERNDL-1343: a move forgets the place keys at and below it",
		file: `${T}/world-views.ts`,
		find: "this.#forgetPaths(after.pathText);\n\t\t// Its old parent",
		replace: "// Its old parent",
		tests: [`${T}/test/world-views.test.ts`],
	},
	{
		rule: "ERNDL-1343: a drag drops where it is released, hit-tested then",
		file: `${T}/move-drag.ts`,
		find: "if (moving) at = targetAt(next.clientX, next.clientY);",
		replace: "",
		tests: [`${T}/test/move-drag.test.ts`],
		fails: "released over B after one move: moved there",
	},
	{
		rule: "ERNDL-1343: a page that showed a target follows its live path when it moved",
		file: `${T}/page-view.ts`,
		find: 'const follows = route.kind === "target" && rows.kind === "ready" && !real && wasShownAt(route.target, route.path);',
		replace: "const follows = false && wasShownAt(route.target, route.path);",
		tests: [`${T}/test/page-follow.test.ts`],
	},
];
