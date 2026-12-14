// The composer's sends and stop (`composer.tsx`, its calls through `useAction`'s `overlap`) on page stand-ins: a second
// message sent while the first one's send is still out goes at once, in order, nothing dropped and Send never held;
// Stop goes while a send is out. The page's own sends in a browser: `composer.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { SendPart } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MessageComposer } from "../composer.tsx";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** Where the composer is: a workspace, no session. */
const WHERE = { workspace: pi };

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

describe("the composer's sends", () => {
	let page: PageStandIns;
	const nativeAbort = globalThis.AbortController;

	beforeEach(async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		// Elanor's parts add listeners with an AbortSignal: jsdom takes only its own realm's.
		globalThis.AbortController = window.AbortController;
		// jsdom has no animations; the composer's scroller asks for them.
		Element.prototype.getAnimations = () => [];
	});

	afterEach(async () => {
		await page.close(context);
		globalThis.AbortController = nativeAbort;
	});

	/** Writes `text` into the field and presses Send. */
	async function send(text: string): Promise<void> {
		if (document.activeElement !== field()) await page.user.click(field());
		insertText(field(), text);
		// Send is never held for a send that is out: only an empty field holds it.
		const button = () => document.querySelector<HTMLButtonElement>("[data-composer-send]");
		await waitFor(() => assert.equal(button()?.disabled, false));
		await page.user.click(button()!);
	}

	// ERNDL-1793: the composer's sends overlap (`overlap`), never busy.
	it("sends a second message while the first is out: both go, in order, nothing dropped", async () => {
		const sent: (readonly SendPart[])[] = [];
		const answers: (() => void)[] = [];
		page.render(
			<MessageComposer
				draft="sends-test"
				where={WHERE}
				send={(parts) =>
					new Promise((resolve) => {
						sent.push(parts);
						answers.push(() => resolve(null));
					})
				}
			/>,
		);
		await page.screen.findByRole("textbox", { name: "Message" });
		await send("first");
		await waitFor(() => assert.equal(sent.length, 1));
		await send("second");
		await waitFor(() => assert.equal(sent.length, 2, "the second went with the first still out"));
		assert.deepEqual(sent, [["first"], ["second"]]);
		for (const answer of answers) answer();
		assert.deepEqual(page.errors, []);
	});

	it("stops while a send is out", async () => {
		const stops: number[] = [];
		let answer = () => {};
		page.render(
			<MessageComposer
				draft="stop-test"
				where={WHERE}
				send={() =>
					new Promise((resolve) => {
						answer = () => resolve(null);
					})
				}
				stop={async () => {
					stops.push(1);
					return null;
				}}
			/>,
		);
		await page.screen.findByRole("textbox", { name: "Message" });
		await send("work");
		await waitFor(() => assert.ok(document.querySelector("[data-composer-stop]") !== null, "Stop shows"));
		await page.user.click(document.querySelector<HTMLButtonElement>("[data-composer-stop]")!);
		await waitFor(() => assert.equal(stops.length, 1, "Stop went with the send still out"));
		answer();
		assert.deepEqual(page.errors, []);
	});
});
