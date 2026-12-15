// The mutation check (testing.md rule 12; `test/mutate.ts`) for the layout plugin's rules. Run by hand (through
// `heavy.sh test`, with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/layout/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const L = "plugins/layout";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "Select all stands back while the focus is in a text field: Ctrl+A selects the field's text",
		file: `${L}/pane-commands.tsx`,
		find: "selectable && !inField",
		replace: "selectable",
		tests: [`${L}/test/pane-commands.test.tsx`],
		fails: "Ctrl+A in p3's field is the field's: defaultPrevented false",
	},
	{
		rule: "a focus to a zoom neighbour stays pending until its body shows",
		file: `${L}/pane-commands.tsx`,
		find: "if (document.activeElement === body) pending.current = undefined;",
		replace: "pending.current = undefined;",
		tests: [`${L}/test/pane-commands.test.tsx`],
		fails: "the DOM's focus on p3's body, once out of the zoom",
	},
	{
		rule: "a press on a pane's body itself starts at the view it hosts",
		file: "src/api/v1/web/scope-walk.ts",
		find: "return own !== undefined ? innermostDefault(own) : (scopeAround(focused) ?? scopes.page);",
		replace: "return scopeAround(focused) ?? scopes.page;",
		tests: [`${L}/test/pane-scopes.test.tsx`],
		fails: "a focus on the pane's body itself starts at its hosted view",
	},
	{
		rule: "the host's focused pane is where a press with nothing focused goes",
		file: `${L}/pane-splits.tsx`,
		find: "useDefaultCommandScope(focused !== undefined && active.includes(focused) ? scopeOf(focused) : undefined);",
		replace: "useDefaultCommandScope(undefined);",
		tests: [`${L}/test/pane-scopes.test.tsx`],
		fails: "the host's focused pane's handler runs",
	},
	{
		rule: "a pane's header is its pane's command scope",
		file: `${L}/pane-splits.tsx`,
		find: "<CommandScopeProvider scope={scopeOf(active.pane)}>{active.header}</CommandScopeProvider>",
		replace: "<>{active.header}</>",
		tests: [`${L}/test/pane-scopes.test.tsx`],
		fails: "the header's scope is its pane's",
	},
	{
		rule: "ERNDL-1254 polish: the pane grid is chips on a phone, splits on a desktop, by the viewport",
		file: `${L}/pane-layout.tsx`,
		find: "const narrow = useNarrowViewport();",
		replace: "const narrow = false;",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: `document.querySelector('[data-items] [data-pane-chip="p1"]') !== null`,
	},
	{
		rule: "ERNDL-1254 polish: a split pane's body is the query container of its view",
		file: `${L}/pane-splits.module.css`,
		find: "\tcontainer-type: inline-size;\n\tflex: 1;",
		replace: "\tflex: 1;",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: "the query follows the pane",
	},
	{
		rule: "ERNDL-1254 polish: a chip pane's body is the query container of its view",
		file: `${L}/pane-chips.module.css`,
		find: "\tcontainer-type: inline-size;\n\tflex: 1 1 auto;",
		replace: "\tflex: 1 1 auto;",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: "the query follows the pane",
	},
	{
		rule: "ERNDL-1734: a press inside another pane focuses it in place (by press), not as a step (by tab)",
		file: `${L}/pane-splits.tsx`,
		find: 'latest.onFocus(activePane, { by: "press" })',
		replace: 'latest.onFocus(activePane, { by: "tab" })',
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "a press in another pane's body",
	},
	{
		rule: "ERNDL-1734: a nested layout's band and dividers are that layout's, no press of the outer pane",
		file: `${L}/pane-splits.tsx`,
		find: '["[data-pane-tabs]", "[data-pane-divider]", CONTROLS]',
		replace: "[CONTROLS]",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: "a resize moves no history",
	},
	{
		rule: "ERNDL-1734: a press in nested panes focuses from the inside out",
		file: `${L}/pane-splits.tsx`,
		find: "for (const focus of focuses.reverse()) focus();",
		replace: "for (const focus of focuses) focus();",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: "one replace",
	},
	{
		rule: "ERNDL-1790: a press on a control (a link, a button, a control's role) is that control's act alone, no focus",
		file: `${L}/pane-splits.tsx`,
		find: '"[data-pane-divider]", CONTROLS]',
		replace: '"[data-pane-divider]"]',
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "a press on a control focuses nothing",
	},
	{
		rule: "ERNDL-1790: a file tree's row (a treeitem) is a control: a press on it focuses no pane",
		file: `${L}/pane-splits.tsx`,
		find: "\t'[role=\"treeitem\"]',\n",
		replace: "",
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "a press on a control focuses nothing",
	},
	{
		rule: "ERNDL-1770: only the primary button presses: a middle or right press moves no focus",
		file: `${L}/pane-splits.tsx`,
		find: "// focus.\n\t\t\tif (event.button !== 0) return;",
		replace: "// focus.",
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "only the primary button presses",
	},
	{
		rule: "ERNDL-1790: a tab dropped on a band lands before the drawn tab under the pointer (by its pane, not an index)",
		file: `${L}/pane-drag.ts`,
		find: 'return { kind: "tabs", paneGroup, before: (before?.dataset.paneTab as PaneId | undefined) ?? null };',
		replace: 'return { kind: "tabs", paneGroup, before: null };',
		tests: [`${L}/test/pane-edits.test.tsx`],
		fails: "the drop lands before the drawn tab under the pointer",
	},
	{
		rule: "ERNDL-1790: a drag under way when the layout unmounts hands nothing at release",
		file: `${L}/pane-splits.tsx`,
		find: "for (const detach of running) detach();",
		replace: "",
		tests: [`${L}/test/pane-edits.test.tsx`],
		fails: "no edit after the unmount",
	},
	{
		rule: "ERNDL-1790: a group the host gives no pane of takes no room",
		file: `${L}/pane-splits.tsx`,
		find: "const shown = split.children.flatMap((child, index) => (shows(child, shared.panes) ? [index] : []));",
		replace: "const shown = split.children.map((_, index) => index);",
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "no group of no given pane",
	},
	{
		rule: "ERNDL-1790: a group the host gives no pane of gives its room to the shown ones",
		file: `${L}/pane-splits.tsx`,
		find: "? { flexGrow: split.sizes[index]! / room }",
		replace: "? { flexGrow: split.sizes[index]! }",
		tests: ["plugins/coding/test/session-area.test.ts"],
		fails: "Chat fills the area",
	},
	{
		rule: "ERNDL-1790: a tab drag's release makes no tab press, also back on its own tab",
		file: `${L}/pane-splits.tsx`,
		find: "if (dragged) swallowClick(tab);",
		replace: "",
		tests: ["plugins/coding/test/session-area.test.ts"],
		fails: "a drag back onto its own tab moves no history",
	},
	{
		rule: "ERNDL-1790: a new group never gets a gone group's id",
		file: `${L}/tree.ts`,
		find: "const added = freshGroup([pane]);",
		// The id the tree made before: one past the largest `g<n>` in the tree, which a gone group's could be.
		replace:
			'const added: PaneGroup = { kind: "group", paneGroup: ("g" + (Math.max(0, ...groupsOf(tree).map((each) => Number(/^g(\\d+)$/.exec(each.paneGroup)?.[1] ?? 0))) + 1)) as PaneGroupId, tabs: [pane], active: pane };',
		tests: [`${L}/test/tree.test.ts`, "plugins/coding/test/area-grid.test.ts"],
		fails: "a new id for the new group",
	},
];

await mutate(MUTATIONS);
