// The mutation check (testing.md rule 12; `test/mutate.ts`) for the host bridge's rules. Run by hand, with
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN` for the browser files, not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/host-bridge/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const H = "plugins/host-bridge";

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "appearance changes are reported once in an answered visit",
		file: `${H}/handshake.ts`,
		find: "if (this.#appearance === this.#toldAppearance) return;",
		replace: "",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "one appearance for a changed preference",
	},
	{
		rule: "appearance changes wait for the host's answer",
		file: `${H}/handshake.ts`,
		find: 'if (this.#visit.kind !== "waiting") this.#tellAppearance();',
		replace: "this.#tellAppearance();",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "nothing sent before the host answers",
	},
	{
		rule: "values before the visit's hello count for nothing",
		file: `${H}/handshake.ts`,
		find: 'if (this.#visit.kind === "waiting" || !this.#take(message, origin)) return;',
		replace: "if (!this.#take(message, origin)) return;",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "values before the hello reach no bridge",
	},
	{
		rule: "ready waits for the document's first content",
		file: `${H}/handshake.ts`,
		find: " || !this.#rendered) return;",
		replace: ") return;",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "no ready over an empty page",
	},
	{
		rule: "ready waits two frames after the hello",
		file: `${H}/handshake.ts`,
		find: "this.#cancelSettle = afterFrames(2, () => {",
		replace: "this.#cancelSettle = afterFrames(1, () => {",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "no ready before the second frame",
	},
	{
		rule: "values applied hold an owed ready two more frames",
		file: `${H}/handshake.ts`,
		find: 'if (this.#visit.kind === "owed" && this.#hooks.values !== undefined) this.#settle();',
		replace: "",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "the applied values' frame first",
	},
	{
		rule: "hellos close together get one ready",
		file: `${H}/handshake.ts`,
		find: '		this.#cancelSettle();\n		this.#visit = { kind: "owed", settled: false };',
		replace: '		this.#visit = { kind: "owed", settled: false };',
		tests: [`${H}/test/handshake.test.ts`],
		fails: "one ready for hellos close together",
	},
	{
		rule: "a stale hello keeps the page's newer number",
		file: `${H}/handshake.ts`,
		find: "if (message.sequence <= this.#sequence) return false;",
		replace: "",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "a stale hello's ready says the newer 5",
	},
	{
		rule: "a capability's message counts only while answered",
		file: `${H}/handshake.ts`,
		find: 'if (this.#visit.kind !== "waiting") this.#hooks.capability?.(message);',
		replace: "this.#hooks.capability?.(message);",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "a capability only while answered",
	},
	{
		rule: "a hidden document takes nothing (framed)",
		file: `${H}/transport.ts`,
		find: "if (hidden || event.source !== parent",
		replace: "if (event.source !== parent",
		tests: [`${H}/test/transport.test.ts`],
		fails: "nothing taken while hidden",
	},
	{
		rule: "only a host hello taken pins the shell's origin",
		file: `${H}/transport.ts`,
		find: '				if (message.kind === "hello") {\n					origin = event.origin;',
		replace: '				origin = event.origin;\n				if (message.kind === "hello") {',
		tests: [`${H}/test/transport.test.ts`],
		fails: "neither a change nor a hello the reader refused pins it",
	},
	{
		rule: "only hello goes before the origin is pinned",
		file: `${H}/transport.ts`,
		find: 'else if (message.kind === "hello") post(parent, message, "*");',
		replace: 'else post(parent, message, "*");',
		tests: [`${H}/test/transport.test.ts`],
		fails: "only hello before the origin is pinned",
	},
	{
		rule: "a removal of the plugin takes the properties off",
		file: `${H}/web.tsx`,
		find: 'if (reason.kind === "end") removeSafeAreas();',
		replace: "",
		tests: [`${H}/test/web.test.ts`],
		fails: "the removal takes the properties off",
	},
	{
		rule: "a link base on another origin than the host's is none",
		file: `${H}/signed-in.ts`,
		find: "if (url.origin !== origin || ",
		replace: "if (",
		tests: [`${H}/test/signed-in.test.ts`],
		fails: "a link base of another origin is none",
	},
	{
		rule: "the signed-out reader refuses a capability's name too long",
		file: `${H}/signed-out.ts`,
		find: " || codePointsEnd(name, CAPABILITY_NAME_MAX) < name.length)",
		replace: ")",
		tests: [`${H}/test/signed-out.test.ts`],
		fails: "no malformed hello answered",
	},
	{
		rule: "an editable region is a control",
		file: `${H}/controls.ts`,
		find: `	'[contenteditable]:not([contenteditable="false" i])',\n`,
		replace: "",
		tests: [`${H}/test/controls.test.ts`],
		fails: "control.x === 660",
	},
	{
		rule: "the outermost element marked no-drag is the control",
		file: `${H}/controls.ts`,
		find: "			return outer;",
		replace: "			return hit;",
		tests: [`${H}/test/controls.test.ts`],
		fails: "control.x === 520",
	},
	{
		rule: "values a bridge does not apply hold no ready",
		file: `${H}/handshake.ts`,
		find: 'this.#visit.kind === "owed" && this.#hooks.values !== undefined',
		replace: 'this.#visit.kind === "owed"',
		tests: [`${H}/test/handshake.test.ts`],
		fails: "values not applied hold no ready",
	},
	{
		rule: "a hello's newer values reach the bridge before the hello",
		file: `${H}/handshake.ts`,
		find: "				this.#take(message, origin);\n				this.#settle();\n				this.#hooks.hello(message);",
		replace:
			"				this.#settle();\n				this.#hooks.hello(message);\n				this.#take(message, origin);",
		tests: [`${H}/test/handshake.test.ts`],
		fails: "a hello's newer values come first",
	},
	{
		rule: "the reader runs only for a message in the envelope",
		file: `${H}/transport.ts`,
		find: "				if (envelope === undefined) return;\n				const message = read(envelope.message);",
		replace: "				const message = read(envelope?.message);",
		tests: [`${H}/test/transport.test.ts`],
		fails: "the reader never runs for them",
	},
];

await mutate(MUTATIONS);
