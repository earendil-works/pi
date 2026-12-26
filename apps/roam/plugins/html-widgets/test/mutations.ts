// The mutation check (testing.md rule 12; `test/mutate.ts`) for the html-widgets plugin's rules: a frame that loads before
// the view's effects ran is still heard, and its load counted; the frame fills its pane.
// Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/html-widgets/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const FRAME = "plugins/html-widgets/widget-frame.tsx";
const VIEW = ["plugins/html-widgets/test/widget-view.component.test.tsx"];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a widget fills a session's pane: the pane leaves out its inset around the view",
		file: "plugins/html-widgets/widget-view.tsx",
		find: ' data-main-foot=""',
		replace: "",
		tests: VIEW,
		fails: "the frame is its pane's box",
	},
	{
		rule: "the view listens to a frame's bridge from the commit that puts the frame in: its one ready is heard",
		file: FRAME,
		find: "	useLayoutEffect(() => {\n		if (url === undefined) return;\n		const sent",
		replace: "	useEffect(() => {\n		if (url === undefined) return;\n		const sent",
		tests: VIEW,
		fails: "the state once it listens",
	},
	{
		rule: "a frame's loads are counted from the commit that puts it in: its second load asks a new address",
		file: FRAME,
		find: "	useLayoutEffect(() => {\n		if (url !== undefined) loads.current = 0;",
		replace: "	useEffect(() => {\n		if (url !== undefined) loads.current = 0;",
		tests: VIEW,
		fails: "a new address for the load again",
	},
];

await mutate(MUTATIONS);
