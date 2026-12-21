// A framed page's state, read from its parent's tab (`shell-page.ts`, `signed-out.test.ts`): the parent cannot read a
// frame of another origin, so DevTools evaluates in an isolated world of the frame (its DOM, not its scripts' globals).

import assert from "node:assert/strict";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";

/** The value of `expression` in the tab's first frame. */
export async function inFrame<T>(browser: Browser, expression: string): Promise<T> {
	const { frameTree } = (await browser.call("Page.getFrameTree")) as {
		readonly frameTree: { readonly childFrames?: readonly { readonly frame: { readonly id: string } }[] };
	};
	const frameId = frameTree.childFrames?.[0]?.frame.id;
	assert.ok(frameId !== undefined, "the framed page");
	const { executionContextId } = (await browser.call("Page.createIsolatedWorld", { frameId, worldName: "test" })) as {
		readonly executionContextId: number;
	};
	const answer = (await browser.call("Runtime.evaluate", {
		expression,
		contextId: executionContextId,
		returnByValue: true,
		awaitPromise: true,
	})) as { readonly result: { readonly value: T } };
	return answer.result.value;
}

/** Waits until `expression` holds in the tab's first frame. */
export function frameWait(browser: Browser, expression: string): Promise<boolean> {
	return eventually(() => inFrame<boolean>(browser, `Boolean(${expression})`), Boolean);
}

/**
 * A frame expression that counts the messages the frame's window receives in `data-received` on its root: a listener
 * added after the page's own, so a count reached means the page's listener ran for them.
 */
export const COUNT_RECEIVED = `(() => {
	document.documentElement.dataset.received = "0";
	addEventListener("message", () => { document.documentElement.dataset.received = String(Number(document.documentElement.dataset.received) + 1); });
})()`;
