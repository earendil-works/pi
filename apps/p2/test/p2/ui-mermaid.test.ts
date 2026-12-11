// Mermaid diagrams in Markdown (src/web/Mermaid.tsx) in Chromium: a page without a ```mermaid block never loads mermaid;
// an md artifact's `graph TD` block is drawn as SVG (strict: no HTML labels, no scripts), a new version redraws it, and
// an invalid block keeps its code with a quiet error line. Fake provider (`codemode <script>`), a disposable session.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import type { ToolResultMessage } from "@earendil-works/pi-ai";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { CHAT_PARTICIPANT, Chat, type ChatParticipant } from "../../plugins/chat/contract.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import { MERMAID_SCRIPT } from "../../src/runtime/mermaid-script.ts";
import { Browser, browserTests } from "./browser.ts";
import { type Fixture, holdWith, startFixture, until } from "./helpers.ts";

const diagram = (label: string) =>
	["# Access", "", "```mermaid", "graph TD", `  A[Owner] --> B[${label}]`, "  A --> C[Guest]", "```", ""].join("\n");
const INVALID = ["# Broken", "", "```mermaid", "graph TD", "  A[Owner --> ((", "```", ""].join("\n");
/** Whether the page fetched mermaid's script. */
const MERMAID_LOADED = `performance.getEntriesByType('resource').some((entry) => entry.name.endsWith(${JSON.stringify(MERMAID_SCRIPT)}))`;
/**
 * Records what the page reports as its errors (`/client-error`), except Chromium's "ResizeObserver loop completed with
 * undelivered notifications" (the notifications come the next frame).
 */
const CLIENT_ERRORS = `(() => {
	window.p2ClientErrors = [];
	const original = window.fetch;
	window.fetch = (input, init) => {
		if (String(input).endsWith("/client-error")) {
			const message = JSON.parse(init.body).message;
			if (!message.startsWith("ResizeObserver loop")) window.p2ClientErrors.push(message);
		}
		return original(input, init);
	};
})();`;
const pane = (id: string) => `document.querySelector('[data-view-pane=${JSON.stringify(id)}]')`;

describe("mermaid diagrams in Markdown", { skip: !browserTests, timeout: 120_000 }, () => {
	let fixture: Fixture;
	let browser: Browser;
	let session: string;
	let chat: ChatParticipant;
	let calls = 0;

	/** Runs `code` in code mode as the agent, and waits for its turn to end. */
	const script = async (code: string) => {
		calls++;
		await chat.send({ text: `codemode ${code}`, requestId: `script-${calls}` }, BACKGROUND_CONTEXT);
		const results = await until(chat.view, (value) => {
			const done = (value?.entries ?? []).flatMap((entry) =>
				(entry.model ?? []).filter(
					(message): message is ToolResultMessage =>
						message.role === "toolResult" && message.toolName === "codemode",
				),
			);
			return done.length === calls && !(value?.docs["pi.live"] as { run?: unknown })?.run;
		});
		const result = (results?.entries ?? [])
			.flatMap((entry) => entry.model ?? [])
			.filter((message): message is ToolResultMessage => message.role === "toolResult")
			.at(-1);
		assert.equal(result?.isError, false, JSON.stringify(result?.content));
	};
	const write = (id: string, content: string) =>
		script(
			`await tools.artifact__write({ id: "${id}", kind: "md", title: "${id}", content: ${JSON.stringify(content)} });`,
		);
	const open = (id: string) =>
		script(`await tools.view__open({ kind: "md", item: "${id}", title: "${id}", id: "${id}" });`);

	before(async () => {
		fixture = await startFixture({ web: true });
		writeFileSync(join(fixture.workspace, "notes.md"), "# Notes\n\n```ts\nconst x = 1;\n```\n");
		const owner = fixture.browser();
		const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
		session = (await sessions.create({ cwd: fixture.workspace, title: "Mermaid" }, BACKGROUND_CONTEXT)).id;
		chat = await holdWith(owner, Chat, { session, conversation: 1 }, ...CHAT_PARTICIPANT);
		await script(`await tools.view__open({ kind: "markdown", title: "Notes", item: "notes.md", id: "notes" });`);
		browser = await Browser.start();
		await browser.signIn(fixture.owner);
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: CLIENT_ERRORS });
	});
	after(async () => {
		await browser?.close();
		await fixture?.close();
	});

	it("loads no mermaid for Markdown without a diagram; other code stays highlighted", async () => {
		await browser.metrics(1400, 860);
		await browser.open(`http://127.0.0.1:${fixture.server.port}/s/${session}`);
		await browser.wait(`${pane("notes")}?.querySelector('pre, code')?.textContent.includes('const x = 1')`);
		// Highlighted as before: lowlight's spans.
		await browser.wait(`${pane("notes")}.querySelector('.hljs-keyword')?.textContent === 'const'`);
		await new Promise((resolve) => setTimeout(resolve, 500));
		assert.equal(await browser.evaluate<boolean>(MERMAID_LOADED), false);
		assert.equal(await browser.evaluate<boolean>("'mermaid' in globalThis"), false);
	});

	it("draws a graph TD block as SVG, strictly, and redraws it for a new version", async () => {
		await write("access", diagram("Device"));
		await open("access");
		await browser.wait(`${pane("access")}?.querySelector('[data-testid=mermaid] svg')`);
		assert.equal(await browser.evaluate<boolean>(MERMAID_LOADED), true);
		const labels = await browser.evaluate<string>(
			`${pane("access")}.querySelector('[data-testid=mermaid] svg').textContent`,
		);
		assert.match(labels, /Owner/);
		assert.match(labels, /Device/);
		// No HTML labels, no scripts, no event handlers in the drawing.
		assert.equal(
			await browser.evaluate<number>(
				`${pane("access")}.querySelectorAll('[data-testid=mermaid] foreignObject, [data-testid=mermaid] script').length`,
			),
			0,
		);
		assert.equal(
			await browser.evaluate<boolean>(
				`[...${pane("access")}.querySelectorAll('[data-testid=mermaid] *')].some((e) => [...e.attributes].some((a) => a.name.startsWith('on')))`,
			),
			false,
		);
		// Its code is not shown beside it.
		assert.equal(await browser.evaluate<boolean>(`${pane("access")}.textContent.includes('graph TD')`), false);
		await write("access", diagram("Phone"));
		await browser.wait(
			`${pane("access")}?.querySelector('[data-testid=mermaid] svg')?.textContent.includes('Phone')`,
		);
		assert.equal(
			await browser.evaluate<number>(
				"performance.getEntriesByType('resource').filter((e) => e.name.includes('/mermaid-')).length",
			),
			1,
		);
	});

	it("keeps an invalid diagram's code with a short error line", async () => {
		await write("broken", INVALID);
		await open("broken");
		await browser.wait(`${pane("broken")}?.querySelector('.mermaid-error')`);
		assert.match(
			await browser.evaluate<string>(`${pane("broken")}.querySelector('pre, code').textContent`),
			/graph TD/,
		);
		const error = await browser.evaluate<string>(`${pane("broken")}.querySelector('.mermaid-error').textContent`);
		assert.match(error, /^Diagram not drawn: /);
		assert.ok(error.length < 240, error);
		assert.equal(
			await browser.evaluate<number>(`${pane("broken")}.querySelectorAll('svg[aria-roledescription=error]').length`),
			0,
		);
		// The page goes on: the other diagram is still drawn, and the page reported no error.
		assert.deepEqual(await browser.evaluate<string[]>("window.p2ClientErrors"), []);
		assert.ok(
			await browser.evaluate<boolean>(`Boolean(${pane("access")}?.querySelector('[data-testid=mermaid] svg'))`),
		);
	});
});
