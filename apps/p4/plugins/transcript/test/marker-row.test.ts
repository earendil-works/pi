// Context markers in Chromium: no inline note, and the marker and its action both fit at large text sizes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/p4/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	ROOT_CONVERSATION as conversation,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { ANSWER, noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { SessionView } from "../contract.ts";

const NOTE = "Next: check the build configuration.";
const MARKER = "[data-transcript-marker=handoff]";

it(
	"keeps completed markers and their actions readable on a narrow phone with large text",
	{ skip: BROWSER_SKIP },
	async () => {
		const world = await codingWorld({ ...PHONE, width: 320, height: 1450 }, "light", "owner", [ANSWER]);
		try {
			const { server, browser, as } = world.page;
			const session = world.deployFix;
			const provider = await testModelProvider(
				server,
				{ workspace: world.pi, by: as, script: ["Ready.", callAnswer("handoff", { text: NOTE })] },
				context,
			);
			await asAgents(
				server.host,
				session,
				async (agent, ctx) => {
					await agent.setModel!(
						{ conversation, model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						ctx,
					);
					await agent.setCompaction!({ conversation, compaction: { keepRecentTokens: 1 } }, ctx);
				},
				context,
			);
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session });
				for (const text of ["Fix the build.", "Run the tests."]) {
					await writer.input({ text, author: { kind: "person", person: as.person, name: as.name } }, ctx);
					await writer.answer({ text: "Done." }, ctx);
				}
			}, context);
			await server.host.root(
				async (ctx) => {
					const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "configure")!;
					await feed.compact({}, ctx);
				},
				context,
				{ principal: as },
			);
			const path = world.at([world.pi, world.p3, session]);
			await world.page.open(path);
			await browser.wait(`document.querySelector('[data-transcript-marker=compacted] button')`);
			await browser.type("[data-message]", "Hand off the build.");
			await browser.click("[data-composer-send]");
			await browser.wait(`document.querySelector('${MARKER} button')`);
			for (const scale of [100, 200, 250]) {
				await browser.evaluate(`document.documentElement.style.fontSize = "${scale}%"`);
				await browser.evaluate("document.fonts.ready.then(() => true)");
				const fits = await browser.evaluate<boolean[]>(`
					[...document.querySelectorAll('[data-transcript-view-context]')].map(action => {
						const marker = action.closest('[data-transcript-marker]');
						const label = marker.firstElementChild;
						const box = marker.getBoundingClientRect();
						const button = action.getBoundingClientRect();
						return label.clientWidth > 0 && label.scrollWidth <= label.clientWidth &&
							button.width > 0 && button.left >= box.left && button.right <= box.right &&
							(${scale} !== 100 || label.getBoundingClientRect().right <= button.left);
					})`);
				assert.deepEqual(fits, [true, true], `label and action at ${scale}%`);
			}
			// The short German button needs a name that says what it opens.
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de-DE"] })',
			});
			await world.page.open(path);
			const summary = "[data-transcript-marker=compacted] button";
			await browser.wait(`document.querySelector('${summary}')?.textContent === "Ansehen"`);
			assert.equal(
				await browser.evaluate(`document.querySelector('${summary}').getAttribute("aria-label")`),
				"Zusammenfassung ansehen",
			);
			noErrors(world);
		} finally {
			await world.close();
		}
	},
);

describe("the handoff marker on a page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`marks the handoff without showing the note on ${viewport.phone ? "a phone" : "a desktop"}`, async () => {
			const page = await openPage({ plugins: [TEST_MODEL_PROVIDER], viewport, as: owner }, context);
			try {
				const { browser, server } = page;
				const store = await thingsStore(server.host, context);
				const provider = await testModelProvider(
					server,
					{
						workspace: store.pi,
						by: page.as,
						// The faux provider selects by the number of answers in context, zero again after the handoff.
						script: ["Ready.", callAnswer("handoff", { text: NOTE })],
					},
					context,
				);
				const session = await store.makeWorkspace(
					{
						workspace: store.pi,
						kind: SessionWorkspace.name,
						name: "Build fix",
						input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by: { kind: "person", person: page.as.person },
					},
					context,
				);
				const send = async (text: string) => {
					await browser.type("[data-message]", text);
					await browser.click("[data-composer-send]");
				};
				await page.open(pathTo([store.pi, session], `?view=${SessionView}`));
				await send("Get ready to fix the build.");
				await browser.wait(
					`document.querySelector("[data-transcript-answer=final]")?.textContent.includes("Ready.")`,
				);
				await send("Hand off your work.");
				await browser.wait(
					`document.querySelector("${MARKER}")?.checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
				);
				assert.equal(await browser.text(MARKER), "Context handed off");
				assert.ok(!(await browser.text("[data-transcript-scroller]")).includes(NOTE));
				await browser.wait(
					`[...document.querySelectorAll("[data-transcript-activity]")].some((line) => line.textContent.includes("Context handoff"))`,
				);
				await browser.leave();
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
