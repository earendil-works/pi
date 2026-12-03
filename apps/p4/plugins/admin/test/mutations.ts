// The mutation check (testing.md rule 9; `test/mutate.ts`) for Super Admin's rules. Run by hand (through
// `heavy.sh test`, with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/admin/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const A = "plugins/admin";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "ERNDL-1274: an inert node offers no actions",
		file: `${A}/admin-actions.tsx`,
		find: "if (!node.present || ws === undefined) return { items: [], dialog: null };",
		replace: "if (ws === undefined) return { items: [], dialog: null };",
		tests: [`${A}/test/admin-tree.test.ts`],
		fails: "an inert node has no menu",
	},
	{
		rule: "ERNDL-1274: a tab key names its target (a thing with the workspace it is seen from), its face after `~`",
		file: `${A}/admin-route.ts`,
		find: 'return { kind: "thing", workspace, thing: other };',
		replace: 'return { kind: "thing", workspace: other, thing: workspace };',
		tests: [`${A}/test/admin-route.test.ts`],
		fails: "a tab key round-trips",
	},
	{
		rule: "ERNDL-1274: Rename, Archive and Delete of a workspace by its parent's ticks",
		file: `${A}/admin-actions.tsx`,
		find: 'const parentRename = parent && withTicks(parent, "rename");',
		replace: 'const parentRename = withTicks(ws, "rename");',
		tests: [`${A}/test/admin-actions.test.ts`],
		fails: "Pi offers none of its parent's actions",
	},
	{
		rule: "ERNDL-1274: Delete when it is the thing's only link, else Remove from here",
		file: `${A}/admin-actions.tsx`,
		find: "\t\t\tonlyHere\n",
		replace: "\t\t\t!onlyHere\n",
		tests: [`${A}/test/admin-actions.test.ts`],
		fails: "a thing linked twice offers Remove from here",
	},
	{
		rule: "ERNDL-1274: the Plugins tab holds control.plugins for an owner only",
		file: `${A}/plugins-tab.tsx`,
		find: "useHeld(ControlPlugins, owner ? {} : undefined,",
		replace: "useHeld(ControlPlugins, {},",
		tests: [`${A}/test/plugins-tab.test.ts`],
		fails: "a non-owner never holds control.plugins",
	},
	{
		rule: "ERNDL-1274: the Plugins node is the owner's only",
		file: `${A}/admin-tree.tsx`,
		find: "{admin.owner ? <PluginsNode /> : null}",
		replace: "<PluginsNode />",
		tests: [`${A}/test/admin-tree.test.ts`],
		fails: "no Plugins node for a non-owner",
	},
	{
		rule: "ERNDL-1274: a closed node holds nothing",
		file: `${A}/admin-tree.tsx`,
		find: "{open && ref !== undefined ? (",
		replace: "{ref !== undefined ? (",
		tests: [`${A}/test/admin-tree.test.ts`],
		fails: "a closed node holds no list",
	},
	{
		rule: "ERNDL-1274: closing a tab replaces the address (no Back step)",
		file: `${A}/admin-tabs.tsx`,
		find: 'route.replace({ kind: "tab", tab: next, face: shown.face }, shown.piece);',
		replace: 'route.go({ kind: "tab", tab: next, face: shown.face }, shown.piece);',
		tests: [`${A}/test/admin-tabs.test.ts`],
		fails: "closing a tab adds no history entry",
	},
	{
		rule: "ERNDL-1274 round 1: a stored grid shows from the render that meets its key (never written over unread)",
		file: "plugins/layout/grid-store.ts",
		find: "(meeting?.stored ?? options.initial)",
		replace: "options.initial",
		tests: [`${A}/test/admin-tabs.test.ts`],
		fails: ".map((tab) => tab.dataset.paneTab).length === 2",
	},
	{
		rule: "ERNDL-1274 round 1: People in Who is here's order, hidden last",
		file: `${A}/admin-tree.tsx`,
		find: "if (a.hidden !== b.hidden) return a.hidden ? 1 : -1;",
		replace: "",
		tests: [`${A}/test/admin-tree.test.ts`],
		fails: "People in Who is here's order",
	},
	{
		rule: "ERNDL-1274 round 1: a denied tab names nothing, by its own admission",
		file: `${A}/admin-tabs.tsx`,
		find: ': pick.kind === "denied"\n\t\t\t\t? t("notAvailable")',
		replace: ': false\n\t\t\t\t? t("notAvailable")',
		tests: [`${A}/test/tab-faces.test.ts`],
		fails: '[role=\'tab\']")?.textContent === "Not available"',
	},
	{
		rule: "ERNDL-1274 round 1: the face a tab shows is written in place",
		file: `${A}/admin-tabs.tsx`,
		find: "const changed = resolved !== undefined && !sameFace(resolved, written);",
		replace: "const changed = resolved !== undefined && written === undefined;",
		tests: [`${A}/test/tab-faces.test.ts`],
		fails: '~v.notes.notes?app=admin.app"',
	},
	{
		rule: "ERNDL-1274 recheck: a key met again reads its record again",
		file: "plugins/layout/grid-store.ts",
		find: "written !== undefined && written.meeting === meeting ? written.grid",
		replace: "written !== undefined ? written.grid",
		tests: ["plugins/layout/test/grid-store.test.ts"],
		fails: "met again, the record is read again",
	},
	{
		rule: "ERNDL-1274 recheck: grid changes in one commit compose",
		file: `${A}/admin-tabs.tsx`,
		find: "\t\tlatest.current.grid = next;\n",
		replace: "",
		tests: [`${A}/test/tab-faces.test.ts`],
		fails: ".every((settings) => settings)",
	},
	{
		rule: "ERNDL-1509: a tab's content renders again only for its own key, face, piece and host",
		file: `${A}/admin-tabs.tsx`,
		find: "}, (a, b) => samePart(a, b) && a.host === b.host && samePiece(a.piece, b.piece));",
		replace: "}, () => false);",
		tests: [`${A}/test/tab-renders.test.ts`],
		fails: "Coding's tab rendered for Recipes' opening",
	},
	{
		rule: "ERNDL-1509: Open in app names the app the page host picks for the target's full page",
		file: `${A}/admin-tabs.tsx`,
		find: 'const NO_FACE = { kind: "none" } as const;',
		replace: 'const NO_FACE = { kind: "view", view: "" } as const;',
		tests: [`${A}/test/open-in-app.test.ts`],
		fails: "[data-admin-open-app='test-app.app']",
	},
	{
		rule: "ERNDL-1509: Open in app is a push, Back returning to the tab",
		file: `${A}/admin-tabs.tsx`,
		find: "onClick={() => navigate(app.path)}",
		replace: "onClick={() => location.replace(app.path)}",
		tests: [`${A}/test/open-in-app.test.ts`],
		fails: "location.pathname + location.search ===",
	},
];

await mutate(MUTATIONS);
