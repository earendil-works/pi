// The mutation check (testing.md rule 12; `test/mutate.ts`) for the terminals plugin's rules of who may do what: a
// person with Read alone on a terminal's machine watches it (their keys, sizes and colours dropped, their
// acknowledgements kept), attaches with Read but opens, closes and renames only with Use, a close or open cut while it
// waited does nothing, and an attached socket ends when every access goes and is attached again when the access changes
// or can't be followed; the pane's view starts over at a change of access, and a watcher pans over a screen larger than
// the pane. Its server cases need the pi-env daemon (`npm --prefix packages/env run build:daemon`), its pane cases
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`. Run by hand, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/terminals/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const T = "plugins/terminals";
const VIEWER = [`${T}/test/viewer.test.ts`];
const OBJECT = [`${T}/test/terminals-object.test.ts`];
// In a browser: `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
const WATCHING = [`${T}/test/pane-watching.test.ts`];
const ATTACH = [`${T}/test/attach.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "a watcher's keys never reach the program",
		file: `${T}/viewer.ts`,
		find: 'if (this.#access === "use") this.#terminal.write(data);',
		replace: "this.#terminal.write(data);",
		tests: VIEWER,
		fails: "a watcher's keys reached the program",
	},
	{
		rule: "a watcher's resize never sizes the terminal",
		file: `${T}/viewer.ts`,
		find: 'if (this.#access === "use") this.#terminal.resize(message.cols, message.rows);',
		replace: "this.#terminal.resize(message.cols, message.rows);",
		tests: VIEWER,
		fails: "a watcher's resize sized the terminal",
	},
	{
		rule: "a watcher's colours never make the terminal's palette",
		file: `${T}/viewer.ts`,
		find: `if (this.#access === "use") {
					this.#terminal.theme`,
		replace: `if (this.#access === "read" || this.#access === "use") {
					this.#terminal.theme`,
		tests: VIEWER,
		fails: "a watcher's colours made the palette",
	},
	{
		rule: "a person with Read attaches, one with no access is refused",
		file: `${T}/terminals-object.ts`,
		find: 'if (machineAccess(caller, answer) === "none") {',
		replace: 'if (machineAccess(caller, answer) !== "use") {',
		tests: OBJECT,
	},
	{
		rule: "an attach is refused to a person with no access to the machine",
		file: `${T}/terminals-object.ts`,
		find: 'if (machineAccess(caller, answer) === "none") {',
		replace: 'if (caller.kind === "server") {',
		tests: OBJECT,
	},
	{
		rule: "opening needs Use on the machine",
		file: `${T}/terminals-object.ts`,
		find: `// The rule before the machine is reached for its home: no one learns of a machine they may not use.
					await checkUse(things, session, at.machine, caller, ctx);`,
		replace: "// The rule before the machine is reached for its home: no one learns of a machine they may not use.",
		tests: OBJECT,
	},
	{
		rule: "an attached socket ends for good once every access goes",
		file: `${T}/attach.ts`,
		find: 'if (now === "none") lost.abort();',
		replace: 'if (now === "none") socket.close(CLOSE_ACCESS, "access");',
		tests: OBJECT,
	},
	{
		rule: "an attached socket ends to be attached again when the access changes",
		file: `${T}/attach.ts`,
		find: 'else if (now !== access) socket.close(CLOSE_ACCESS, "access");',
		replace: "",
		tests: OBJECT,
	},
	{
		rule: "a view refused for want of access starts over when the access changes",
		file: `${T}/terminals-pane.tsx`,
		// The source's template literal, spelled in pieces: no placeholder in a string here.
		find: "key={`$" + "{shown.terminal}:$" + "{access}`}",
		replace: "key={shown.terminal}",
		tests: WATCHING,
	},
	{
		rule: "a watcher's screen larger than the pane pans",
		file: `${T}/terminal-session.ts`,
		find: 'area.toggleAttribute("data-pans", area.scrollWidth > area.clientWidth || area.scrollHeight > area.clientHeight);',
		replace: "",
		tests: WATCHING,
	},
	{
		rule: "a close cut while it asked the machine kills nothing",
		file: `${T}/terminals-object.ts`,
		find: `// Cut while the machine was asked: the call was answered already, nothing is killed.
					ctx.abortSignal?.throwIfAborted();`,
		replace: "",
		tests: OBJECT,
	},
	{
		rule: "an attached socket is attached again when a read of the rule fails",
		file: `${T}/attach.ts`,
		find: `if (call.kind === "failed") {
			socket.close(CLOSE_ACCESS, "access");`,
		replace: 'if (call.kind === "failed") {',
		tests: ATTACH,
		fails: "a failed read left the socket open",
	},
	{
		rule: "an attached socket is attached again when its watch of the rule ended",
		file: `${T}/attach.ts`,
		find: 'if (ended.kind !== "stopped") socket.close(CLOSE_ACCESS, "access");',
		replace: "",
		tests: ATTACH,
		fails: "an ended watch left the socket open",
	},
	{
		rule: "an open cut before its row is written opens nothing",
		file: `${T}/host.ts`,
		find: "opening.cut?.throwIfAborted();",
		replace: "",
		tests: OBJECT,
	},
];

await mutate(MUTATIONS);
