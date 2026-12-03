// The mutation check (testing.md rule 9; `test/mutate.ts`) for the transcript's rules (ERNDL-1267): images as
// references, Read opening the reader, the rows' identity cache, the live slices notified per key once per frame, the
// open block's lex, the DOM bound, anchoring by hand, the kept heights' bound, a row leaving the DOM unobserved,
// following only the reader's input, and rows memoized.
// Run by hand (through `heavy.sh test`; the page rules with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/transcript/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/transcript";
const PAGE = [`${T}/test/transcript-view.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "an entry with images is sent with references, never its bytes",
		file: `${T}/image-references.ts`,
		find: "if (!images && entry.edits === undefined) return entry as unknown as JsonValue;",
		replace: "return entry as unknown as JsonValue;",
		tests: [`${T}/test/image-references.test.ts`],
	},
	{
		rule: "a holder granted no Read follows no conversation",
		file: `${T}/worker.ts`,
		find: 'const followed = admitted.granted.has("read") ? self.get(Followed, { conversation }) : undefined;',
		replace: "const followed = self.get(Followed, { conversation });",
		tests: [`${T}/test/worker.test.ts`],
		fails: "no reader, no observation",
	},
	{
		rule: "an unchanged row is the same object (the row cache)",
		file: `${T}/row-cache.ts`,
		find: "kept.inputs.every((input, i) => input === inputs[i])",
		replace: "false",
		tests: [`${T}/test/rows.test.ts`],
	},
	{
		rule: "a value marks only the slices whose object changed",
		file: `${T}/live-store.ts`,
		find: "if (before.get(id) !== value) dirty.add(",
		replace: "dirty.add(",
		tests: [`${T}/test/live-store.test.ts`],
	},
	{
		rule: "listeners hear of the slices once per frame",
		file: `${T}/live-store.ts`,
		find: "if (this.#dirty.size > 0) this.#cancel ??= this.#schedule(() => this.#flush());",
		replace: "if (this.#dirty.size > 0) this.#flush();",
		tests: [`${T}/test/live-store.test.ts`],
		fails: "nothing before the frame",
	},
	{
		rule: "a streaming text lexes only its open block again",
		file: `${T}/blocks.ts`,
		find: "\t\t\tconsumed > 0 &&\n",
		replace: "\t\t\tfalse &&\n",
		tests: [`${T}/test/blocks.test.ts`],
	},
	{
		rule: "the kept heights are bounded to the 8 conversations shown last",
		file: `${T}/list/heights.ts`,
		find: "if (this.#conversations.size > KEPT_CONVERSATIONS) {",
		replace: "if (false) {",
		tests: [`${T}/test/heights.test.ts`],
	},
	{
		rule: "only the rows within 1.5 viewports each way are drawn",
		file: `${T}/list/virtual-list.tsx`,
		find: "const OVERSCAN = 1.5;",
		replace: "const OVERSCAN = 20;",
		tests: PAGE,
		fails: "rows outside the band",
	},
	{
		rule: "without overflow-anchor the list keeps the first visible row by hand",
		file: `${T}/list/virtual-list.tsx`,
		find: "if (index !== undefined) keep(layout.offset(index) - (element.scrollTop + s.pending) - s.anchor.top);",
		replace: "",
		tests: PAGE,
		fails: "the first visible row kept its place (",
	},
	{
		rule: "a row leaving the DOM is no longer observed (no height of 0)",
		file: `${T}/list/virtual-list.tsx`,
		find: "return () => observer?.unobserve(element);",
		replace: "return () => {};",
		tests: PAGE,
	},
	{
		rule: "only the reader's own input stops following the end",
		file: `${T}/list/virtual-list.tsx`,
		find: "if (s.user && Math.abs(element.scrollTop - s.programmatic) > 1 && s.following !== atEnd) {",
		replace: "if (Math.abs(element.scrollTop - s.programmatic) > 1 && s.following !== atEnd) {",
		tests: PAGE,
	},
	{
		rule: "an unchanged row never renders again (rows memoized)",
		file: `${T}/rows/row-view.tsx`,
		find: "export const RowView = memo(function RowView",
		replace: "export const RowView = (function RowView",
		tests: PAGE,
		fails: "row rendered",
	},
	// Left out: "the model's subscribe is one function for its life" (round 1's must 1: a `.bind` at each render let go of
	// the view and lost what was pending). Not observable from the page: the skeleton gate (`Held` in
	// `transcript-view.tsx`) keeps a subscription of its own while a conversation shows, so the view stays followed even
	// with the binds back, and the page case "without a composer, a running call committed with its entry shows running"
	// passes either way (it guards the scenario, not the cause). The guards of the cause are the next rule (closing the
	// live store settles what is pending: a re-subscription loses nothing) and the skeleton gate's subscription; a stable
	// `subscribe` is then a cost rule (no unsubscribe and subscribe per render).
	{
		rule: "closing the live store settles what is pending",
		file: `${T}/live-store.ts`,
		find: "\t\tthis.#cancel();\n\t\tthis.#flush();\n",
		replace: "\t\tthis.#cancel();\n\t\tthis.#cancel = undefined;\n",
		tests: [`${T}/test/live-store.test.ts`],
	},
	{
		rule: "the edge rule keeps a range only while it draws the viewport's rows",
		file: `${T}/list/virtual-list.tsx`,
		find: "const next = back && covers ? s.range : wanted;",
		replace: "const next = back ? s.range : wanted;",
		tests: PAGE,
		fails: "a row drawn in the viewport at",
	},
	{
		rule: "a finger's held correction counts in the reader's place",
		file: `${T}/list/virtual-list.tsx`,
		find: "const top = element.scrollTop + s.pending;",
		replace: "const top = element.scrollTop;",
		tests: PAGE,
		fails: "with a finger down",
	},
	{
		rule: "a resized viewport places the rows again and follows the end",
		file: `${T}/list/virtual-list.tsx`,
		find: "\t\t\t\t\tchanged = true;\n\t\t\t\t\tcontinue;\n",
		replace: "\t\t\t\t\tcontinue;\n",
		tests: PAGE,
		fails: "shrunk: the end",
	},
	{
		rule: "Escape stops only while nothing is written",
		file: `${T}/composer.tsx`,
		find: "|| stop === undefined || !empty) return;",
		replace: "|| stop === undefined) return;",
		tests: [`${T}/test/composer.test.ts`],
		fails: "Escape stops nothing",
	},
	{
		rule: "only a committed answer reports itself shown",
		file: `${T}/rows/answer-row.tsx`,
		find: "final={false}",
		replace: "final={false}\n\t\t\ttracker={useTranscript().shown}",
		tests: PAGE,
	},
	{
		rule: "only code mode's result lists nested calls",
		file: `${T}/cards.ts`,
		find: "call.name === CODEMODE_TOOL\n",
		replace: "true\n",
		tests: [`${T}/test/cards.test.ts`],
	},
	{
		rule: "a result whose call isn't loaded is a call of its own",
		file: `${T}/rows.ts`,
		find: "if (id !== undefined && !called.has(id)) activity.call(calls.ofResult(entry, id));",
		replace: "",
		tests: [`${T}/test/rows.test.ts`],
	},
	{
		rule: "a call known only by its result gets the generic card",
		file: `${T}/rows/call-row.tsx`,
		find: 'call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;',
		replace: "cards?.get(call.name)?.value.card;",
		tests: PAGE,
		fails: "an orphan result drew its tool's card",
	},
	{
		rule: "a call known only by its result counts in the generic words",
		file: `${T}/cards.ts`,
		find: 'let uncarded = calls.filter((call) => call.kind === "result").length;',
		replace: "let uncarded = 0;",
		tests: [`${T}/test/cards.test.ts`],
	},
	{
		rule: "a queued write goes out as its id and mode",
		file: `${T}/image-references.ts`,
		find: '(item.mode === "write" ? { id: item.id, mode: item.mode } : shownQueued(item))',
		replace: "shownQueued(item)",
		tests: [`${T}/test/image-references.test.ts`],
	},
	{
		rule: "a view with the same entries reuses their mapping",
		file: `${T}/image-references.ts`,
		find: "if (view.entries !== lastEntries) {",
		replace: "if (true) {",
		tests: [`${T}/test/image-references.test.ts`],
	},
	{
		rule: "a skeleton until the first view arrives",
		file: `${T}/conversation-model.ts`,
		find: '#state: ModelState = "waiting";',
		replace: '#state: ModelState = "ready";',
		tests: PAGE,
	},
	{
		rule: "a person's message is named neutrally",
		file: `${T}/messages.ts`,
		find: 'personMessage: "Message",',
		replace: 'personMessage: "You",',
		tests: PAGE,
	},
];

await mutate(MUTATIONS);
