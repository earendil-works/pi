// What changed in a held conversation while it had no readers is history on return, not a live arrival.

import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { attributeValues, PAINTED, recordAttribute, recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { beforeLoad } from "../../../test/transcript-page.ts";

it("returns with the whole answer and current Stop, revealing only new arrivals", { skip: BROWSER_SKIP }, async () => {
	const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-answer"]);
	const { page, deployFix, loose } = w;
	const { browser, server } = page;
	const answer = (text: string) =>
		server.host.root(
			async (ctx) => (await ctx.get(TranscriptAnswer, { session: deployFix })).answer({ text }, ctx),
			context,
		);
	const run = (running: boolean) =>
		server.host.root(
			async (ctx) =>
				(await ctx.get(TranscriptAnswer, { session: deployFix })).run(
					{ conversation: ids.conversation("1"), running },
					ctx,
				),
			context,
		);
	try {
		await answer("Already here.");
		await run(true);
		await recordFrames(page);
		await recordAttribute(page, "data-revealing");
		// The held reference must have received the answer *before* the switch. An answer still in flight should reveal.
		await beforeLoad(
			browser,
			`window.WebSocket = class extends WebSocket {
			constructor(...args) {
				super(...args);
				this.addEventListener("message", event => {
					if (new TextDecoder().decode(event.data).includes(window.expected)) window.received = window.expected;
				});
			}
		};`,
		);
		await page.open(w.at([w.pi, w.p3, deployFix]));
		await browser.wait(`document.querySelector('[data-transcript]')?.innerText.includes('Already here.')`);
		await browser.settled("[data-composer-stop]");
		for (const running of [false, true]) {
			const text = running ? "Another answer while away." : "Finished while away.";
			await browser.evaluate(`window.expected = ${JSON.stringify(text)}`);
			await browser.click(`[data-coding-row='${loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${loose}'] [data-message]")`);
			await run(running);
			await answer(text);
			await browser.wait(`window.received === ${JSON.stringify(text)}`);
			await browser.evaluate(PAINTED);
			await browser.evaluate(`(() => {
				window.frame = undefined;
				const watch = new MutationObserver(() => {
					const session = document.querySelector("[data-coding-session='${deployFix}']");
					if (!session) return;
					watch.disconnect();
					const check = () => ({
						answer: session.querySelector('[data-transcript]')?.innerText.includes(${JSON.stringify(text)}) ?? false,
						field: session.querySelector('[data-message]')?.isContentEditable ?? false,
						stop: !!session.querySelector('[data-composer-stop]'),
						hidden: Array.from(CSS.highlights.get('elanor-reveal-hidden') ?? [], range => range.toString())
					});
					window.mount = check();
					requestAnimationFrame(() => { window.frame = check(); });
				});
				watch.observe(document.body, { childList: true, subtree: true });
			})()`);
			await browser.click(`[data-coding-row='${deployFix}']`);
			await browser.wait("!!window.frame");
			await browser.screenshot(join(SHOTS, running ? "conversation-running.png" : "conversation-return.png"));
			const ready = { answer: true, field: true, stop: running, hidden: [] };
			assert.deepEqual(await browser.evaluate("[window.mount, window.frame]"), [ready, ready]);
			assert.deepEqual(await attributeValues(page, "data-revealing"), [], "history never reveals");
		}
		const holds = await sentHolds(page);
		assert.equal(
			holds.filter((h) => h.contract === "pi.sessions.agent-conversation" && h.params.includes(deployFix)).length,
			1,
		);
		await browser.settled("[data-composer-stop]");
		await answer("Arrived while watching.");
		await browser.wait(`document.querySelector('[data-transcript]')?.innerText.includes('Arrived while watching.')`);
		assert.ok((await attributeValues(page, "data-revealing")).length > 0, "new arrivals still reveal");
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await w.close();
	}
});
