// The composer's keys as commands (`composer-keys.ts`, the field's and the panel's `onKeyDown` in `composer.tsx`) on
// page stand-ins, off a Mac (`mod` is Ctrl): by default Enter sends (steering), Alt+Enter queues, Ctrl+Enter (Elanor's
// own key) sends nothing, Shift+Enter adds a line; Escape stops only with nothing written. With Anna's changes (Send on
// Ctrl+Enter in place of Enter, Stop on Ctrl+. in place of Escape) Enter adds a line and Ctrl+Enter sends, Escape stops
// nothing and Ctrl+. stops. The page's own sends in a browser: `composer.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type FacetSelf } from "@earendil-works/p4/v1";
import type { SendPart, WhenBusy } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { KeyRules } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { MessageComposer } from "../composer.tsx";

const pi = ids.workspace("pi");

/** Anna's changes: Send on Ctrl+Enter in place of Enter, Stop on Ctrl+. in place of Escape. */
const annaKeys = defineFacet((_host, self: FacetSelf) => {
	self.contribute(KeyRules, {
		pi: new Map(),
		person: new Map([
			["pi.transcript.send", { add: ["mod+enter"], remove: ["enter"] }],
			["pi.transcript.stop", { add: ["mod+."], remove: ["escape"] }],
		]),
	});
});

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

let page: PageStandIns | undefined;

beforeEach(() => {
	// Off a Mac: `mod` is Ctrl. The platform is read at each press.
	Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
});

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** What the composer sent (its parts and how) and how often it stopped. */
type Seen = { readonly sent: [readonly SendPart[], WhenBusy][]; stops: number };

/** The composer in a session, the agent working (Stop given), with Anna's changes when `withAnnasKeys`; answers what it did. */
async function opened(withAnnasKeys: boolean): Promise<Seen> {
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			as: { person: ids.person("anna"), name: "Anna" },
			// The transcript plugin declares the keys (`Commands`): a key matches only a declared command.
			builtIns: ["transcript", "preferences"],
			facets: withAnnasKeys ? [{ name: "anna-keys", facet: annaKeys }] : [],
		},
		context,
	);
	// jsdom has no animations; the composer's scroller asks for them.
	Element.prototype.getAnimations = () => [];
	const seen: Seen = { sent: [], stops: 0 };
	page.render(
		<MessageComposer
			draft="keys-test"
			where={{ workspace: pi, session: ids.session("deploy") }}
			send={async (parts, whenBusy) => {
				seen.sent.push([parts, whenBusy]);
				return null;
			}}
			stop={async () => {
				seen.stops += 1;
				return null;
			}}
		/>,
	);
	await page.screen.findByRole("textbox", { name: "Message" });
	await page.user.click(field());
	return seen;
}

/** Writes `text` into the empty field, then presses `keys` (user-event's syntax). */
async function write(text: string, keys: string): Promise<void> {
	insertText(field(), text);
	await waitFor(() => assert.equal(field().textContent, text));
	await page!.user.keyboard(keys);
}

describe("the composer's keys", () => {
	it("by default: Enter sends, Alt+Enter queues, Ctrl+Enter sends nothing, Escape stops only with nothing written", async () => {
		const seen = await opened(false);
		await write("one", "{Enter}");
		await waitFor(() => assert.deepEqual(seen.sent, [[["one"], "steer"]]));
		await write("two", "{Alt>}{Enter}{/Alt}");
		await waitFor(() => assert.equal(seen.sent.length, 2));
		assert.deepEqual(seen.sent[1], [["two"], "followUp"]);
		await write("three", "{Control>}{Enter}{/Control}");
		await page!.user.keyboard("{Escape}");
		assert.equal(seen.sent.length, 2, "Elanor's own key held back: only Send's and Queue's keys send");
		assert.equal(seen.stops, 0, "something written keeps the run going");
		assert.equal(field().textContent, "three");
	});

	it("with Anna's changes: Enter adds a line, Ctrl+Enter sends, Ctrl+. stops and Escape doesn't", async () => {
		const seen = await opened(true);
		await write("one", "{Enter}");
		assert.deepEqual(seen.sent, [], "Enter is no longer Send");
		await page!.user.keyboard("{Control>}{Enter}{/Control}");
		await waitFor(() => assert.equal(seen.sent.length, 1));
		assert.equal(seen.sent[0]![1], "steer");
		await waitFor(() => assert.equal(field().textContent, ""));
		await page!.user.keyboard("{Escape}");
		assert.equal(seen.stops, 0, "Escape is no longer Stop");
		await page!.user.keyboard("{Control>}[Period]{/Control}");
		await waitFor(() => assert.equal(seen.stops, 1));
	});
});
