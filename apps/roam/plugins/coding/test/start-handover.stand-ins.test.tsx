// The start screen's send handed over to the session it made (`start-composer.tsx`, the transcript's
// `handed-sends.tsx`) on page stand-ins (`coding-stand-ins.tsx`), its conversation Durable's own
// (`test/conversation-stand-in.ts`): the session opens as soon as it is made, the message shown in its transcript while
// its submit is out, and gone once it was answered; a refused first message comes back into the session's composer with
// why; a message the session's composer sends meanwhile goes once the first one's submit answered. Files handed over with it: `start-attach.test.ts`
// (a browser), `plugins/files/test/attach.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, type StandInCall, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, P3, PI, sessionModels, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";

/** The start screen's field and its Send. */
const FIELD = "[data-coding-start-composer] [data-message]";
const SEND = "[data-coding-start-composer] [data-composer-send]";

/** The session the start screen's make makes. */
const MADE = ids.session("made");

/** The made session's frame, its composer's field and its Send. */
const FRAME = `[data-coding-session='${MADE}']`;
const SESSION_FIELD = `${FRAME} [data-composer] [data-message]`;
const SESSION_SEND = `${FRAME} [data-composer] [data-composer-send]`;

/** The model p3's Defaults name: what the start screen's make sends. */
const MODEL = { provider: "test-provider", model: "test-model", thinking: "off" } as ModelChoice;

/** p3's Defaults, sharing new sessions, with `MODEL`. */
const defaults = ids.thing("defaults", SessionDefaultsKind);

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	// The harness closes also when the page's close throws (its errors), after the page.
	const previous = conversations;
	conversations = undefined;
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await previous?.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The submits the page made, their said words. */
const submits = () =>
	page!.log.calls.filter((call) => call.method === "submit").map((call) => JSON.stringify(call.args));

/** Writes `text` into the field `selector` finds and sends it with the Send `send` finds. */
async function sendFrom(selector: string, send: string, text: string): Promise<void> {
	const field = await present(selector);
	await page!.user.click(field);
	insertText(field, text);
	await waitFor(() => assert.ok(field.textContent?.includes(text), "the message typed"));
	await page!.user.click(await present(send));
}

/**
 * The coding app's start screen at p3, p3's Defaults with `MODEL`; a send makes `MADE` there, as the server would, and
 * each submit is answered by `submit`.
 */
async function opened(submit: (call: StandInCall) => Promise<unknown>): Promise<PageStandIns> {
	const value = { model: MODEL, shared: true, location: null, opensWith: null };
	conversations = await conversationStandIn(sessionOf(MADE), context);
	const made: PageStandIns = await codingStandIns(
		{
			address: at([PI, P3]),
			viewport: DESKTOP,
			thingsInP3: [{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }],
			kinds: [SessionDefaultsKind],
			conversations: [conversations],
			serve: [
				standIn(SessionDefaultsKind, ({ answer }) => ({
					defaults: () => constant(value),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
				sessionModels(),
			],
			answers: (call) => {
				if (call.method === "makeWorkspace") {
					made.behavior.addChild(P3, sessionPlace(MADE, "Session"));
					return { workspace: MADE };
				}
				return call.method === "submit" ? submit(call) : undefined;
			},
		},
		context,
	);
	return made;
}

describe("the start screen's send handed over to its session", () => {
	it("opens the session at once, the message in its transcript while its submit is out, gone once answered", async () => {
		const answered = Promise.withResolvers<null>();
		page = await opened(() => answered.promise);
		await sendFrom(FIELD, SEND, "Tidy the build");
		await present(FRAME);
		const handed = await present(FRAME);
		await waitFor(() => assert.match(handed.textContent ?? "", /Tidy the build/, "the message shown in the session"));
		assert.match(handed.textContent ?? "", /Sending…/, "said to be on its way");
		await waitFor(() => assert.equal(submits().length, 1, "submitted"));
		assert.match(submits()[0]!, /Tidy the build/);
		answered.resolve(null);
		await waitFor(() => assert.ok(!(document.querySelector(FRAME)?.textContent ?? "").includes("Sending…"), "gone"));
		assert.deepEqual(page.errors, []);
	});

	it("puts a refused first message back into the session's composer, with why", async () => {
		page = await opened(async () => {
			throw new Error("The model is busy.");
		});
		await sendFrom(FIELD, SEND, "Tidy the build");
		const field = await present(SESSION_FIELD);
		await waitFor(() => assert.match(field.textContent ?? "", /Tidy the build/, "back in the session's composer"));
		const notice = await present(`${FRAME} [data-composer] [data-notice="negative"]`);
		assert.match(notice.textContent ?? "", /The model is busy/);
		assert.deepEqual(page.errors, []);
	});

	it("sends a message of the session's composer after the first one", async () => {
		const first = Promise.withResolvers<null>();
		page = await opened(async (call) =>
			JSON.stringify(call.args).includes("Tidy the build") ? first.promise : null,
		);
		await sendFrom(FIELD, SEND, "Tidy the build");
		await waitFor(() => assert.equal(submits().length, 1, "the first submitted"));
		await sendFrom(SESSION_FIELD, SESSION_SEND, "And the tests");
		// The second waits until the first one's submit answered: they never race for the worker.
		await waitFor(() => assert.ok(!document.querySelector(SESSION_FIELD)?.textContent?.includes("And the tests")));
		assert.equal(submits().length, 1, "the second waits");
		first.resolve(null);
		await waitFor(() => assert.equal(submits().length, 2, "the second submitted"));
		assert.match(submits()[0]!, /Tidy the build/);
		assert.match(submits()[1]!, /And the tests/);
		assert.deepEqual(page.errors, []);
	});
});
