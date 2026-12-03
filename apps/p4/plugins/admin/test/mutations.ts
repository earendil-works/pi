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
		fails: "Pi inert with no actions",
	},
	{
		rule: "ERNDL-1274: a tab key names its target (a thing with the workspace it is seen from), its face after `~`",
		file: `${A}/admin-route.ts`,
		find: 'return { kind: "thing", workspace, thing: other };',
		replace: 'return { kind: "thing", workspace: other, thing: workspace };',
		tests: [`${A}/test/admin-route.test.ts`],
		fails: "round-trips every tab key",
	},
	{
		rule: "ERNDL-1274: Rename, Archive and Delete of a workspace by its parent's ticks",
		file: `${A}/admin-actions.tsx`,
		find: 'const parentRename = parent && withTicks(parent, "rename");',
		replace: 'const parentRename = withTicks(ws, "rename");',
		tests: [`${A}/test/admin-actions.test.ts`],
		fails: "Pi none of its parent's",
	},
	{
		rule: "ERNDL-1274: Delete when it is the thing's only link, else Remove from here",
		file: `${A}/admin-actions.tsx`,
		find: "\t\t\tonlyHere\n",
		replace: "\t\t\t!onlyHere\n",
		tests: [`${A}/test/admin-actions.test.ts`],
		fails: "asks again with Delete",
	},
	{
		rule: "ERNDL-1274: the Plugins node and tab are the owner's only",
		file: `${A}/plugins-tab.tsx`,
		find: "if (!owner) return <NotAvailable />;",
		replace: "if (!owner) return null;",
		tests: [`${A}/test/plugins-tab.test.ts`],
		fails: "no one's but an owner's",
	},
	{
		rule: "ERNDL-1274: a closed node holds nothing",
		file: `${A}/admin-tree.tsx`,
		find: "{open && ref !== undefined ? (",
		replace: "{ref !== undefined ? (",
		tests: [`${A}/test/admin-tree.test.ts`],
		fails: "only while it is open",
	},
	{
		rule: "ERNDL-1274: closing a tab replaces the address (no Back step)",
		file: `${A}/admin-tabs.tsx`,
		find: 'route.replace({ kind: "tab", tab: next, face: shown.face }, shown.piece);',
		replace: 'route.go({ kind: "tab", tab: next, face: shown.face }, shown.piece);',
		tests: [`${A}/test/admin-tabs.test.ts`],
		fails: "closes a tab by hand",
	},
];

await mutate(MUTATIONS);
