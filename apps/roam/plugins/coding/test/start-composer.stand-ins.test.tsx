// The coding app's start screen (`start-composer.tsx`) on page stand-ins (`coding-stand-ins.tsx`), at a phone's width
// and a desktop's: placed by another app through its token (`StartComposer`, `test/plugins/coding-start-probe`), the
// session its first message made goes to the app's `onStarted`, the address left alone, the message sent into that
// session's conversation (`test/conversation-stand-in.ts`); mentions dragged over it, away from its field, show the drop
// zone and go into its composer (files dropped: `plugins/transcript/test/attach.test.ts`). A send made before the
// place's Defaults answered waits for them: no session is made before, and it is made Private as they say. The privacy,
// the Defaults' wait and the first-login submit in a browser on the real server: `start-composer.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { MentionPart, MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { dragMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { fireEvent, waitFor } from "@testing-library/dom";
import { codingStandIns, P3, PI, sessionModels, sessionPlace } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { dragData } from "../../../test/drag-data.ts";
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
			page = await placed(viewport);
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
			assert.deepEqual([page.history.url, page.log.moves.length], [ADDRESS, moves], "nothing navigated");
			assert.deepEqual(page.errors, []);
		});

		it(`takes mentions dropped on it, away from the field, into its composer, as a session's conversation does (${form})`, async () => {
			page = await placed(viewport);
			const field = await present(FIELD);
			const data = dragData();
			dragMentions(data as DataTransfer, { from: P3, mentions: [FILE] }, "/w/a.txt");
			// Over the heading, away from the field: the start composer is the zone.
			fireEvent.dragOver(await present("[data-coding-start-composer] h2"), { dataTransfer: data });
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-attach-drop-scrim]")?.getAttribute("data-attach-drop-scrim"),
					"mentions",
				),
			);
			fireEvent.drop(field, { dataTransfer: data });
			await waitFor(() => assert.ok(field.textContent?.includes("a.txt"), "the dropped file's chip in the field"));
			assert.deepEqual(page.errors, []);
		});
	});
}

describe("the start screen's send before the place's Defaults answered", () => {
	it("waits for them: no session made before they answer, then made Private as they say", async () => {
		const answered = Promise.withResolvers<void>();
		page = await placed(DESKTOP, { answered: answered.promise });
		const field = await present(FIELD);
		await page.user.click(field);
		insertText(field, "Keep it to us");
		await waitFor(() => assert.ok(field.textContent?.includes("Keep it to us"), "the message typed"));
		await page.user.click(await present(SEND));
		await waitFor(() => assert.ok(!field.textContent?.includes("Keep it to us"), "the send took the message"));
		const make = () => page!.log.calls.find((call) => call.method === "makeWorkspace");
		assert.equal(make(), undefined, "no session made before the place's Defaults answered");
		answered.resolve();
		await waitFor(() => assert.ok(make() !== undefined, "the session made once they answered"));
		const input = (make()!.args as { readonly input: { readonly shared?: boolean } }).input;
		assert.equal(input.shared, false, "made Private, as the Defaults it waited for say");
		assert.deepEqual(page.errors, []);
	});
});

/** A file's mention as the Files pane's rows drag it. */
const FILE: MentionPart = {
	kind: "mention",
	type: "pi.files.file" as MentionTypeName,
	subject: { machine: "m1", path: "/w/a.txt" },
	label: "a.txt",
};

/** Where another app places the start screen: p3 in the probe app. */
const ADDRESS = `${pathTo([PI, P3])}?app=roam-coding-start-probe.app`;

/**
 * The start screen placed by the probe app at p3 at `viewport`, p3's Defaults with `MODEL` (sharing new sessions, or
 * keeping them Private with `held`, whose Defaults answer only once `held.answered` settles); a send makes `MADE`
 * there, as the server would, and its first message is taken.
 */
async function placed(viewport: Viewport, held?: { readonly answered: Promise<void> }): Promise<PageStandIns> {
	const value = { model: MODEL, shared: held === undefined, location: null, opensWith: null };
	conversations = await conversationStandIn(sessionOf(MADE), context);
	const opened: PageStandIns = await codingStandIns(
		{
			address: ADDRESS,
			viewport,
			facets: [{ name: "coding-start-probe", facet: startProbe }],
			thingsInP3: [{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["read"] }],
			kinds: [SessionDefaultsKind],
			conversations: [conversations],
			serve: [
				standIn(SessionDefaultsKind, ({ self, answer }) => ({
					defaults: () =>
						held === undefined
							? constant(value)
							: self.follow<typeof value>(async () => {
									await held.answered;
									return { value, detach: () => {} };
								}),
					setFields: (args, ctx) => answer("setFields", args, ctx),
				})),
				sessionModels(),
			],
			answers: (call) => {
				if (call.method === "makeWorkspace") {
					opened.behavior.addChild(P3, sessionPlace(MADE, "Started elsewhere"));
					return { workspace: MADE };
				}
				return call.method === "submit" ? null : undefined;
			},
		},
		context,
	);
	return opened;
}
