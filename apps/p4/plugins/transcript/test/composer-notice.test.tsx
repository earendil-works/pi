// The composer's notice and state from the placing view (`composer.tsx`, `ComposerProps.notice` and `state`) on page
// stand-ins: read by their words, so a placing view that renders again with new objects of the same words (each piece
// of a streaming answer) renders not the composer's root; new words show; the notice's × calls the newest `onClose`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MessageComposer } from "../composer.tsx";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** Where the composer is: a workspace, no session. */
const WHERE = { workspace: pi };

describe("the composer's notice and state", () => {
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

	it("new objects of the same words render not the composer's root; new words show; × calls the newest onClose", async () => {
		const closed: string[] = [];
		const view = (pass: string, text: string) => (
			<MessageComposer
				draft="notice-test"
				where={WHERE}
				send={async () => null}
				notice={{ text, onClose: () => closed.push(pass) }}
				state={{ text: "No model to answer", live: false }}
			/>
		);
		page.render(view("first", "Refused"));
		await waitFor(() => assert.ok(document.querySelector("[data-composer-state]") !== null));
		await waitFor(() => assert.ok(document.body.textContent?.includes("Refused")));
		page.rendered("DraftRoot");
		page.render(view("second", "Refused"));
		await new Promise((resolve) => setTimeout(resolve, 20));
		assert.deepEqual(page.rendered("DraftRoot"), [], "the same words: the root renders not");
		page.render(view("third", "Refused again"));
		await waitFor(() => assert.ok(document.body.textContent?.includes("Refused again")));
		await page.user.click(document.querySelector('[data-notice="negative"] button')!);
		await waitFor(() => assert.deepEqual(closed, ["third"]));
	});
});
