// What a sign-in attempt needs of the person (`attempt-needs.ts`), the rule the sign-in form and the sign-in press
// share: a question asked in place; a pasted code that is only the fallback of a wait the browser comes back from by
// itself kept under "Doesn't work?"; asked in place off the default way, or where this browser can't reach the return
// address (its host said); "Doesn't work?" offered only for a wait in the browser on the default way with a paste or
// another way; nothing asked of a finished or ended attempt.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { attemptNeeds } from "../attempt-needs.ts";
import type { Attempt, AttemptId, Chose, FlowName, Notice, Prompt, PromptId } from "../contract.ts";

/** The page's origin. */
const PAGE = "https://pi.example.com";

/** A return address the page's browser comes back to, and one on a loopback it can't reach. */
const REACHED = `${PAGE}/x/pi.auth/callback`;
const STRANDED = "http://localhost:53692/callback";

/** The address step, waiting in the browser. */
const OPENED: Notice = { type: "auth_url", url: "https://provider.example.com/authorize" };

/** A device code's step. */
const CODE: Notice = { type: "device_code", userCode: "ABCD-1234", verificationUri: "https://provider.example.com" };

/** The pasted-code question, for return address `returnTo`. */
function pasteFor(returnTo: string | undefined): Extract<Prompt, { readonly type: "manual_code" }> {
	// SAFETY: a prompt id as the server makes one.
	return { prompt: "p1" as PromptId, type: "manual_code", said: { kind: "known", key: "pasteAddress" }, returnTo };
}

/** A key asked in place. */
// SAFETY: as above.
const KEY: Prompt = { prompt: "p2" as PromptId, type: "secret", said: { kind: "known", key: "pasteAddress" } };

/** The flow's choice answered by `option`, its default `browser`, with a device code as the other way. */
function choseBy(option: string): Chose {
	return {
		option,
		default: "browser",
		others: [{ option: "device", label: { kind: "known", key: "pasteAddress" } }],
	};
}

/** A working attempt. */
type Working = Extract<Attempt, { readonly status: "working" }>;

/** A working attempt asking `prompt` after `notices`, its choice answered as `chose`. */
function working(prompt: Prompt | null, notices: Notice[], chose: Chose | null = null): Working {
	return {
		status: "working",
		// SAFETY: names as the server makes them.
		attempt: "a1" as AttemptId,
		// SAFETY: as above.
		flow: "pi.providers.test" as FlowName,
		method: "oauth",
		thing: null,
		target: "",
		chose,
		prompt,
		notices,
	};
}

describe("what an attempt needs of the person", () => {
	it("asks a question in place, nothing offered under Doesn't work?", () => {
		const needs = attemptNeeds(working(KEY, []), PAGE);
		assert.equal(needs.asking, KEY);
		assert.equal(needs.paste, undefined);
		assert.equal(needs.offersHelp, false);
	});

	it("keeps the paste of a wait the browser comes back from under Doesn't work?", () => {
		const paste = pasteFor(REACHED);
		const needs = attemptNeeds(working(paste, [OPENED]), PAGE);
		assert.equal(needs.asking, null);
		assert.equal(needs.paste, paste);
		assert.equal(needs.unreachable, undefined);
		assert.equal(needs.offersHelp, true);
	});

	it("asks the paste in place where this browser can't reach the return address, saying its host", () => {
		const paste = pasteFor(STRANDED);
		const needs = attemptNeeds(working(paste, [OPENED]), PAGE);
		assert.equal(needs.asking, paste);
		assert.equal(needs.paste, undefined);
		assert.equal(needs.unreachable, "localhost:53692");
		assert.equal(needs.offersHelp, false);
	});

	it("asks the paste in place off the default way, offering no Doesn't work?", () => {
		const paste = pasteFor(REACHED);
		const needs = attemptNeeds(working(paste, [OPENED], choseBy("code")), PAGE);
		assert.equal(needs.asking, paste);
		assert.equal(needs.paste, undefined);
		assert.equal(needs.offersHelp, false);
	});

	it("offers the choice's other ways under Doesn't work? on the default way, with no paste", () => {
		const needs = attemptNeeds(working(null, [OPENED], choseBy("browser")), PAGE);
		assert.deepEqual(
			needs.others.map(({ option }) => option),
			["device"],
		);
		assert.equal(needs.offersHelp, true);
	});

	it("offers no Doesn't work? without a wait in the browser", () => {
		const needs = attemptNeeds(working(null, [CODE], choseBy("browser")), PAGE);
		assert.equal(needs.asking, null);
		assert.equal(needs.offersHelp, false);
	});

	it("asks nothing of a finished or ended attempt, nor of none", () => {
		const { prompt: _, ...common } = working(KEY, [OPENED, CODE], choseBy("browser"));
		const ended: Attempt = {
			...common,
			status: "ended",
			failure: { said: { kind: "known", key: "pasteAddress" }, retry: "same" },
		};
		for (const attempt of [{ ...common, status: "done" } as const, ended, undefined]) {
			const needs = attemptNeeds(attempt, PAGE);
			assert.equal(needs.asking, null);
			assert.equal(needs.paste, undefined);
			assert.equal(needs.offersHelp, false);
		}
	});
});
