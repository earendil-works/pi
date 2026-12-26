// The mutation check (testing.md rule 12; `test/mutate.ts`) for the html-widgets plugin's rules: a frame that loads before
// the view's effects ran is still heard, and its load counted; the frame fills its pane; a file a widget asks to save is
// asked about one at a time, only while the widget shows, and saved as bytes of no type.
// Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/html-widgets/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const FRAME = "plugins/html-widgets/widget-frame.tsx";
const VIEW = ["plugins/html-widgets/test/widget-view.component.test.tsx"];
const DOWNLOAD = "plugins/html-widgets/download.tsx";
const DOWNLOADS = ["plugins/html-widgets/test/download.test.tsx"];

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
	{
		rule: "a frame's files are asked about one at a time",
		file: DOWNLOAD,
		find: "if (open.current !== undefined) {",
		replace: "if (false) {",
		tests: DOWNLOADS,
		fails: "two.txt: pi.download: another file waits for the person's answer",
	},
	{
		rule: "a widget behind another pane asks nothing",
		file: FRAME,
		find: "if (frame.current?.checkVisibility() !== true) {",
		replace: "if (false) {",
		tests: DOWNLOADS,
		fails: "hidden.txt: pi.download: the widget is behind another pane",
	},
	{
		rule: "a widget's file is saved as bytes of no type",
		file: DOWNLOAD,
		find: 'file.slice(0, file.size, "application/octet-stream")',
		replace: "file",
		tests: DOWNLOADS,
		fails: "application/octet-stream",
	},
];

await mutate(MUTATIONS);
