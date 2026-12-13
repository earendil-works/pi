// The mutation check (testing.md rule 12; `test/mutate.ts`) for the layout plugin's rules. Run by hand (through
// `heavy.sh test`, with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/layout/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const L = "plugins/layout";

/** The mutations, one per rule the design names. */
const MUTATIONS: readonly Mutation[] = [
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
		find: 'at.closest("[data-pane-tabs], [data-pane-divider]") === null',
		replace: "true",
		tests: [`${L}/test/pane-layout.test.ts`],
		fails: "a divider press moves no history",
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
		rule: "ERNDL-1770: a press whose click opens something is that open alone, no focus of its own",
		file: `${L}/pane-splits.tsx`,
		find: "if (moves.current.moves === at) focus();",
		replace: "focus();",
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "the press's click opened: no focus",
	},
	{
		rule: "ERNDL-1770: a press's click that opened counts as a move also once Back returned to its entry",
		file: `${L}/pane-splits.tsx`,
		find: "if (seen.current.screen !== screen) seen.current = { screen, moves: seen.current.moves + 1 };",
		replace: "seen.current = { screen, moves: screen.length };",
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "the press's click opened, Back or not: no focus",
	},
	{
		rule: "ERNDL-1770: a press's focus waits for its click to be over, also a click the view stopped",
		file: `${L}/pane-splits.tsx`,
		find: 'page.addEventListener("click", clicked, true);',
		replace: 'page.addEventListener("click", clicked, false);',
		tests: [`${L}/test/pane-focus.test.tsx`],
		fails: "a stopped click's press focuses",
	},
];

await mutate(MUTATIONS);
