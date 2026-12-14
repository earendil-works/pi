// The mutation check's rules for moving a workspace (ERNDL-1343; testing.md rule 12), each undone: the move's check
// and its group uses, the sweep by parent, the pre-move report's rules, a move's reach in the World, the page's
// destination rule, dialog, drop, drag, paged lists and follow. Spread into the things plugin's `mutations.ts`; the browser ones run with `P4_BROWSER_TESTS=1`.

import type { Mutation } from "../mutate.ts";

const MOVE = "test/things/move-workspace.test.ts";
const DIALOG = "plugins/things/test/move-dialog.test.ts";

/** Moving a workspace's rules, each undone (see the file's head). */
export const MOVES: readonly Mutation[] = [
	{
		rule: "ERNDL-1343: a workspace never moves into itself or below it",
		file: "src/things/tree.ts",
		find: "if (c.workspaces.get({ workspace: to })!.pathText.startsWith(line.pathText)) {",
		replace: "if (to === workspace) {",
		tests: [MOVE],
		fails: "a move below itself",
	},
	{
		rule: "ERNDL-1343: only the groups whose manager the workspace leaves lose their uses",
		file: "src/things/tree.ts",
		find: ".filter((at) => !staying.has(at));",
		replace: ".filter(() => true);",
		tests: [MOVE],
		fails: "only the uses in the subtree of groups whose manager it leaves are removed",
	},
	{
		rule: "ERNDL-1343: only the uses in the moved subtree are removed",
		file: "src/things/tree.ts",
		find: "return paths.get(workspace)?.startsWith(from) === true;",
		replace: "return paths.get(workspace) !== undefined;",
		tests: [MOVE],
		fails: "only the uses in the subtree of groups whose manager it leaves are removed",
	},
	{
		rule: "ERNDL-1343: the sweep clears what is left below a cut deepest first",
		file: "src/things/store.ts",
		find: "deepest = at = child;",
		replace: "return child;",
		tests: ["test/things/removal.test.ts"],
		fails: "the sweep clears a workspace after everything below it",
	},
	{
		rule: "ERNDL-1343: a removal through a parent is checked against the line at the write's turn",
		file: "src/things/tree.ts",
		find: "if (parent !== undefined && line?.parent !== parent) return notWorkspaceBelow(workspace, parent);",
		replace: "",
		tests: ["test/things/workspace-object.test.ts"],
		fails: "is not a workspace below",
	},
	{
		rule: "ERNDL-1343: the report compares what the workspace has now with `to`, not its parent",
		file: "src/things/move-report.ts",
		find: "const now = rules.accessOf(workspace);",
		replace: "const now = rules.accessOf(c.workspaces.get({ workspace })!.parent);",
		tests: [MOVE],
		fails: "a workspace hiding people from above loses nobody",
	},
	{
		rule: "ERNDL-1343: the report is refused exactly as the move",
		file: "src/things/store.ts",
		find: "moveWorkspaceCheck(args, c));\n\t\t\t\t\tif (permission !== undefined && !permission.allowed(reads.rules)) throw permission.refusal();",
		replace: "moveWorkspaceCheck(args, c));",
		tests: [MOVE],
		fails: "a report without Move at the destination",
	},
	{
		rule: "ERNDL-1343: the report says when archived sessions below are left out",
		file: "src/things/store.ts",
		find: "archived: await tree.archivedBelow(tx, found.from)",
		replace: "archived: false",
		tests: [MOVE],
		fails: "archived sessions below are said to be left out",
	},
	{
		rule: "ERNDL-1343: a failed contribution fails the report",
		file: "src/things/store.ts",
		find: "referencesRegistry.value.map((references) => references.references(read.losses.things, read.under, ctx)),",
		replace:
			"referencesRegistry.value.map((references) => references.references(read.losses.things, read.under, ctx).catch(() => [])),",
		tests: [MOVE],
		fails: "a failed choices read fails the report",
	},
	{
		rule: "ERNDL-1343: the contributions get one snapshot of the subtree, taken at the report's turn",
		file: "src/things/thing-references.ts",
		find: "\t}\n\treturn { workspaces, things, thingsOfKind };\n}",
		// The workspaces read from the World's index as a contribution iterates them, not taken at once.
		replace: `\t}
	const live = c.workspaces.index("under").get(root.pathText);
	const lazy = {
		get size() { return live.size; },
		has: (id: string) => workspaces.has(id),
		*[Symbol.iterator]() { for (const line of live.values()) yield line.workspace; },
	};
	return { workspaces: lazy as unknown as ReadonlySet<string>, things, thingsOfKind };
}`,
		tests: [MOVE],
		fails: "the subtree is one snapshot for the whole read",
	},
	{
		rule: "ERNDL-1343: a move reaches the views above its old place",
		file: "src/things/world-views.ts",
		find: "for (const path of [before.pathText, after.pathText]) {",
		replace: "for (const path of [after.pathText]) {",
		tests: ["test/things/world-views.test.ts"],
		fails: "the view at the old parent loses the moved session",
	},
	{
		rule: "ERNDL-1343: a move forgets the place keys at and below it",
		file: "src/things/world-views.ts",
		find: "this.#forgetPaths(after.pathText);\n\t\t// Its old parent",
		replace: "// Its old parent",
		tests: ["test/things/world-views.test.ts"],
	},
	{
		rule: "ERNDL-1343: a drag drops where it is released, hit-tested then",
		file: "src/things/move-drag.ts",
		find: "if (moving) at = targetAt(next.clientX, next.clientY);",
		replace: "",
		tests: ["plugins/things/test/move-drag.test.ts"],
		fails: "released over B: dropped there",
	},
	{
		rule: "a workspace of a kind no plugin registers is offered no destination (dialog and drag)",
		file: "src/things/move-read.ts",
		find: "kinds[moved.kind] !== undefined &&",
		replace: "",
		tests: ["test/things/move-read.test.ts"],
		fails: "a workspace of an unregistered kind goes nowhere",
	},
	{
		rule: "ERNDL-1343: a destination is never where the workspace is now (dialog and drag)",
		file: "src/things/move-read.ts",
		find: "destination.workspace !== moved.parent &&",
		replace: "",
		tests: [DIALOG, "plugins/things/test/move-drag.test.ts"],
		fails: "its parent's Move here is disabled",
	},
	{
		rule: "ERNDL-1343: the dialog opens on the destination given, at its level",
		file: "plugins/things/move-dialog.tsx",
		find: "useState<WorkspaceId | undefined>(start ?? parent);",
		replace: "useState<WorkspaceId | undefined>(parent);",
		tests: [DIALOG],
		fails: "opened on the destination's level, chosen",
	},
	{
		rule: "ERNDL-1343: a drop that takes something opens the dialog",
		file: "src/things/move-drop.ts",
		find: "if (!takesNothing(read.report) || read.offers.some((offer) => offer.byDefault)) {",
		replace: "if (read.offers.some((offer) => offer.byDefault)) {",
		tests: ["plugins/things/test/move-drop.test.ts"],
		fails: "a drop that takes something: the dialog, no move at once",
	},
	{
		rule: "ERNDL-1343: a drop with an option on by default opens the dialog",
		file: "src/things/move-drop.ts",
		find: "if (!takesNothing(read.report) || read.offers.some((offer) => offer.byDefault)) {",
		replace: "if (!takesNothing(read.report)) {",
		tests: ["plugins/things/test/move-drop.test.ts"],
		fails: "an option on by default: the dialog, no move at once",
	},
	{
		rule: "ERNDL-1343: a paged window told empty while more follow asks its next page itself",
		file: "src/things/lists-page.ts",
		find: "if (more === undefined || list === undefined || !empty) return;",
		replace: "return;",
		tests: ["plugins/things/test/lists-page.test.ts"],
		fails: 'a.rows[0].name === "m0"',
	},
	{
		rule: "ERNDL-1343: a page that showed a target follows its live path when it moved",
		file: "src/things/page-view.ts",
		find: 'const follows = route.kind === "target" && located.kind === "ready" && !real && wasShownAt(route.target, route.path);',
		replace: "const follows = false && wasShownAt(route.target, route.path);",
		tests: ["plugins/things/test/page-follow.test.ts"],
	},
];
