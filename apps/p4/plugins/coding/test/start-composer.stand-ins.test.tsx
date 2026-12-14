// The coding app's start screen (`start-composer.tsx`) on page stand-ins (`coding-stand-ins.tsx`), at a phone's width
// and a desktop's: placed by another app through its token (`StartComposer`, `test/plugins/coding-start-probe`), the
// session its first message made goes to the app's `onStarted`, the address left alone, the message sent into that
// session's conversation (`test/conversation-stand-in.ts`). The privacy, the Defaults' wait and the first-login submit
// in a browser on the real server: `start-composer.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { codingStandIns, P3, PI, sessionModels, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import startProbe from "../../../test/plugins/coding-start-probe/web.tsx";

/** The start screen's field and its Send. */
const FIELD = "[data-coding-start-composer] [data-message]";
const SEND = "[data-coding-start-composer] [data-composer-send]";

/** The session the start screen's make makes. */
const MADE = ids.session("made");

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

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the start screen placed by another app (${form})`, () => {
		it(`placed by another app, hands the session it started to onStarted and leaves the address (${form})`, async () => {
			conversations = await conversationStandIn(sessionOf(MADE), context);
			const address = `${pathTo([PI, P3])}?app=p4-coding-start-probe.app`;
			page = await codingStandIns(
				{
					address,
					viewport,
					facets: [{ name: "coding-start-probe", facet: startProbe }],
					thingsInP3: [{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }],
					kinds: [SessionDefaultsKind],
					conversations: [conversations],
					serve: [
						standIn(SessionDefaultsKind, ({ answer }) => ({
							defaults: () => constant({ model: MODEL, shared: true, location: null, opensWith: null }),
							setFields: (args, ctx) => answer("setFields", args, ctx),
						})),
						sessionModels(),
					],
					// The make makes the session in p3, as the server would; its first message is taken.
					answers: (call) => {
						if (call.method === "makeWorkspace") {
							page!.behavior.addChild(P3, sessionPlace(MADE, "Started elsewhere"));
							return { workspace: MADE };
						}
						return call.method === "submit" ? null : undefined;
					},
				},
				context,
			);
			const moves = page.log.moves.length;
			const field = await present(FIELD);
			await page.user.click(field);
			insertText(field, "Started elsewhere");
			await waitFor(() => assert.ok(field.textContent?.includes("Started elsewhere"), "the message typed"));
			await page.user.click(await present(SEND));
			const started = await present("[data-test-started]");
			assert.equal(started.dataset.testStarted, MADE, "the session made is the one handed over");
			const made = page.log.calls.find((call) => call.method === "makeWorkspace");
			assert.deepEqual(
				[made?.params, (made?.args as { readonly kind?: unknown } | undefined)?.kind],
				[{ workspace: P3 }, SessionWorkspace.name],
				"a session made in p3",
			);
			await waitFor(() =>
				assert.ok(
					page!.log.calls.some(
						(call) => call.method === "submit" && JSON.stringify(call.args).includes("Started elsewhere"),
					),
					"the message sent into it",
				),
			);
			assert.deepEqual([page.history.url, page.log.moves.length], [address, moves], "nothing navigated");
			assert.deepEqual(page.errors, []);
		});
	});
}
