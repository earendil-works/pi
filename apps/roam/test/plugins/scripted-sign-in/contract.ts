// The scripted sign-in's names, which its server facet and the tests share (test code): a sign-in flow that does what a
// case says, step by step, so that a page meets each state a provider's flow may bring about. The case drives it from
// the test process (`test/scripted-sign-in.node.ts`).

import { arr, lit, method, obj, opt, plugin, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { FlowName } from "@earendil-works/pi-roam/v1/auth";

const scripted = plugin("roam-test-scripted-sign-in");

/**
 * The flow: made here (test code), not a kind's. It signs in by `oauth`, in the browser, and by `key` and `code`, both
 * labelled "Paste a code instead". Its failures are pi-ai's.
 */
export const SCRIPTED_FLOW = "roam-test-scripted-sign-in.login" as FlowName;

/** How the flow signs in. */
export type ScriptedMethod = "oauth" | "key" | "code";

/** A question the flow asks; a pasted code's `returnTo`: the address the browser comes back to. */
const ScriptedQuestion = union([
	obj({ type: lit("secret"), message: str() }),
	obj({ type: lit("manual_code"), message: str(), returnTo: str() }),
	obj({
		type: lit("select"),
		message: str(),
		options: arr(obj({ id: str(), label: str() })),
		default: opt(str()),
	}),
]);
export type ScriptedQuestion = Static<typeof ScriptedQuestion>;

/** A device code the flow shows: the code, the address it is entered at, that address with the code filled in. */
const ScriptedCode = obj({ does: lit("shows-code"), code: str(), uri: str(), complete: opt(str()) });

/** What the flow tells the person: the provider's address, a note, or a device code. */
const ScriptedNotice = union([
	obj({ does: lit("opens"), url: str() }),
	obj({ does: lit("notes"), message: str() }),
	ScriptedCode,
]);
export type ScriptedNotice = Static<typeof ScriptedNotice>;

/**
 * What the flow does next: tells a notice (a device code among them), asks (and goes on once answered), waits (for
 * good unless it is told to finish), or fails. After its last step it finishes, its credential made up.
 */
const ScriptedStep = union([
	obj({ does: lit("opens"), url: str() }),
	obj({ does: lit("notes"), message: str() }),
	ScriptedCode,
	obj({ does: lit("asks"), question: ScriptedQuestion }),
	obj({ does: lit("waits") }),
	obj({ does: lit("fails"), message: str() }),
]);
export type ScriptedStep = Static<typeof ScriptedStep>;

/** What each method's next start does; a method left out waits. */
const SignInScript = obj({ oauth: opt(arr(ScriptedStep)), key: opt(arr(ScriptedStep)), code: opt(arr(ScriptedStep)) });
export type SignInScript = Static<typeof SignInScript>;

/** What drives the flow (server code). */
export const SignInDriver = scripted.local("driver", {
	version: 1,
	params: {},
	members: {
		/** Sets what the starts from now on do. */
		script: method(obj({ script: SignInScript })),
		/** Has the attempt started last tell `notice`, whatever it is at. */
		tells: method(obj({ notice: ScriptedNotice })),
		/** Finishes the attempt started last at once, as a browser's return ends a question. */
		finishes: method(obj({})),
	},
});
