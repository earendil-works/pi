// The mutation check (testing.md rule 9; `test/mutate.ts`) for the layout plugin's rules. Run by hand (through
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
];

await mutate(MUTATIONS);
