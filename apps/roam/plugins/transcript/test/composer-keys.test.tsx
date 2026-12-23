// The composer's keys as commands (`composer-keys.ts`, the field's and the panel's `onKeyDown` in `composer.tsx`) on
// page stand-ins, off a Mac (`mod` is Ctrl): by default Enter sends (steering), Alt+Enter queues, Ctrl+Enter (Elanor's
// own key) sends nothing, Shift+Enter adds a line; Escape stops only with nothing written. With Anna's changes (Send on
// Ctrl+Enter in place of Enter, Stop on Ctrl+. in place of Escape) Enter adds a line and Ctrl+Enter sends, Escape stops
// nothing and Ctrl+. stops. With chat mode, Enter sends as the mode says, Ctrl+Enter the other way and Ctrl+Shift+Enter
// switches the mode; the switch beside Attach shows it. The key that ends an input method's composition neither sends
// nor stops. The page's own sends in a browser: `composer.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type FacetSelf } from "@earendil-works/pi-roam/v1";
import type { SendPart, SendTo, WhenBusy } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useMemo, useState } from "react";
import { onPlatform } from "../../../test/platform.ts";
import { MessageComposer } from "../composer.tsx";
import type { ComposerProps } from "../contract.web.ts";

const pi = ids.workspace("pi");

/** Anna's changes: Send on Ctrl+Enter in place of Enter, Stop on Ctrl+. in place of Escape. */
const annaKeys = defineFacet((_host, self: FacetSelf) => {
	self.contribute(KeyRules, {
		admin: new Map(),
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

/** What the composer sent (its parts, how and to whom) and how often it stopped. */
type Seen = { readonly sent: [readonly SendPart[], WhenBusy][]; readonly to: SendTo[]; stops: number };

/** A session's composer with chat mode, starting on, its switch the person's (as the session's composer has it). */
function WithChat(props: Omit<ComposerProps, "chat">) {
	const [on, setOn] = useState(true);
	const chat = useMemo(() => ({ on, toggle: () => setOn((before) => !before) }), [on]);
	return <MessageComposer {...props} chat={chat} />;
}

/**
 * The composer in a session, the agent working (Stop given), with Anna's changes when `withAnnasKeys` and chat mode
 * (starting on) when `chat`; answers what it did.
 */
async function opened(withAnnasKeys: boolean, chat = false): Promise<Seen> {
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
	const seen: Seen = { sent: [], to: [], stops: 0 };
	const props: Omit<ComposerProps, "chat"> = {
		draft: "keys-test",
		where: { workspace: pi, session: ids.session("deploy") },
		send: async (parts, { whenBusy, to }) => {
			seen.sent.push([parts, whenBusy]);
			seen.to.push(to);
			return null;
		},
		stop: async () => {
			seen.stops += 1;
			return null;
		},
	};
	page.render(chat ? <WithChat {...props} /> : <MessageComposer {...props} />);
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
	onPlatform("Win32");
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

	// #13470: WebKit can deliver the key that ends a composition with `isComposing` false and `keyCode` 229.
	it("the key ending an input method's composition neither sends nor stops; the next press does", async () => {
		const seen = await opened(false);
		insertText(field(), "apple");
		await waitFor(() => assert.equal(field().textContent, "apple"));
		for (const held of [{}, { altKey: true }, { ctrlKey: true }])
			assert.ok(
				fireEvent.keyDown(field(), { key: "Enter", code: "Enter", keyCode: 229, ...held }),
				`left to the input method: ${JSON.stringify(held)}`,
			);
		assert.equal(seen.sent.length, 0, "Enter confirmed the text only");
		await page!.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(seen.sent.length, 1));
		assert.deepEqual(seen.sent, [[["apple"], "steer"]]);
		await waitFor(() => assert.equal(field().textContent, ""));
		assert.ok(
			fireEvent.keyDown(field(), { key: "Escape", code: "Escape", keyCode: 229 }),
			"Escape left to the input method",
		);
		assert.equal(seen.stops, 0, "Escape cancelled the composition only");
		await page!.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(seen.stops, 1));
	});

	// #13470, #13518: WebKit sends the key ending a composition after `compositionend`, with `isComposing` false,
	// and some engines report it without keyCode 229. A key within 50ms of the end is the composition's too.
	it("a composing key or one right after compositionEnd neither sends nor stops, without keyCode 229", async () => {
		const seen = await opened(false);
		insertText(field(), "apple");
		await waitFor(() => assert.equal(field().textContent, "apple"));
		fireEvent.compositionStart(field());
		assert.ok(fireEvent.keyDown(field(), { key: "Enter", code: "Enter" }), "a composing Enter is the input method's");
		fireEvent.compositionEnd(field());
		assert.ok(
			fireEvent.keyDown(field(), { key: "Enter", code: "Enter" }),
			"the Enter right after compositionEnd is the input method's too",
		);
		assert.equal(seen.sent.length, 0, "the Enter confirmed the text only");
		await new Promise((resolve) => setTimeout(resolve, 60));
		await page!.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(seen.sent.length, 1));
		assert.deepEqual(seen.sent, [[["apple"], "steer"]]);
		await waitFor(() => assert.equal(field().textContent, ""));
		fireEvent.compositionStart(field());
		assert.ok(
			fireEvent.keyDown(field(), { key: "Escape", code: "Escape" }),
			"a composing Escape is the input method's",
		);
		fireEvent.compositionEnd(field());
		assert.ok(
			fireEvent.keyDown(field(), { key: "Escape", code: "Escape" }),
			"the Escape right after compositionEnd is the input method's too",
		);
		assert.equal(seen.stops, 0, "Escape cancelled the composition only");
		await new Promise((resolve) => setTimeout(resolve, 60));
		await page!.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(seen.stops, 1));
	});

	it("without chat mode: every send goes to the agent, and there is no switch", async () => {
		const seen = await opened(false);
		await write("one", "{Enter}");
		await waitFor(() => assert.deepEqual(seen.to, ["agent"]));
		assert.ok(document.querySelector("[data-composer-chat-mode]") === null, "no switch");
	});

	it("with chat mode: Enter sends as the mode says, Ctrl+Enter the other way, Ctrl+Shift+Enter switches it", async () => {
		const seen = await opened(false, true);
		const mode = () => document.querySelector("[data-composer-chat-mode]")?.getAttribute("data-composer-chat-mode");
		assert.equal(mode(), "on");
		insertText(field(), "hi all");
		for (const shiftKey of [false, true])
			assert.ok(
				fireEvent.keyDown(field(), { key: "Enter", code: "Enter", keyCode: 229, ctrlKey: true, shiftKey }),
				"chat mode's keys left to the input method",
			);
		await page!.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(seen.to, ["people"]));
		await write("Pi, sum it up", "{Control>}{Enter}{/Control}");
		await waitFor(() => assert.deepEqual(seen.to, ["people", "agent"]));
		assert.equal(seen.sent[1]![1], "steer", "Send other steers");
		await page!.user.keyboard("{Control>}{Shift>}{Enter}{/Shift}{/Control}");
		await waitFor(() => assert.equal(mode(), "off"));
		assert.equal(field().textContent, "", "switching sends nothing");
		await write("to Pi", "{Enter}");
		await write("to people", "{Control>}{Enter}{/Control}");
		await waitFor(() => assert.deepEqual(seen.to, ["people", "agent", "agent", "people"]));
		await page!.user.click(document.querySelector<HTMLElement>("[data-composer-chat-mode]")!);
		await waitFor(() => assert.equal(mode(), "on"));
	});
});
