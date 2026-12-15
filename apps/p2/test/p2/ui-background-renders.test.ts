// What the page re-renders while other sessions work, and on a keystroke. With many subagents working, the sessions'
// list, statuses and subagents change several times a second; each change re-rendered every session's sidebar item
// and the whole open chat (transcript, top bar, composer), which kept a phone's main thread busy and made typing lag.
// A session's change now re-renders its own item only, and the open chat not at all; a keystroke re-renders no
// sidebar item. Counted with React's DevTools hook: a host element's props change only when the component rendering
// it ran, so an element of each part tells whether that part rendered (the page's bundle is minified: no names).
// Fake provider, disposable sessions.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ConversationView } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { CHAT_PARTICIPANT, Chat, type ChatParticipant } from "../../plugins/chat/contract.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import { Subagents } from "../../plugins/subagents/contract.ts";
import { Browser, browserTests, COMPOSER } from "./browser.ts";
import { type Fixture, holdWith, startFixture, until } from "./helpers.ts";

/** Sessions besides the two the test uses: the sidebar's items that must not follow another session's change. */
const OTHERS = 20;

/**
 * React's DevTools hook, counting per watched part the commits that gave its element new props: `window.p2Renders`
 * by part (`row:<session id>` for a session's sidebar item, `composer`), `window.p2Commits` all commits.
 */
const RENDERS = `(() => {
	const seen = new WeakMap();
	window.p2Renders = {};
	window.p2Commits = 0;
	const partOf = (element) =>
		element.matches("li.session-row") ? "row:" + element.dataset.session : element.matches(".composer") ? "composer" : undefined;
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		supportsFiber: true,
		isDisabled: false,
		renderers: new Map(),
		inject() { return 1; },
		onCommitFiberRoot(_id, root) {
			window.p2Commits++;
			const stack = [root.current];
			while (stack.length) {
				const fiber = stack.pop();
				if (fiber.tag === 5 && fiber.stateNode instanceof Element) {
					const part = partOf(fiber.stateNode);
					if (part) {
						const before = seen.get(fiber.stateNode);
						if (before !== undefined && before !== fiber.memoizedProps) window.p2Renders[part] = (window.p2Renders[part] ?? 0) + 1;
						seen.set(fiber.stateNode, fiber.memoizedProps);
					}
				}
				if (fiber.sibling) stack.push(fiber.sibling);
				if (fiber.child) stack.push(fiber.child);
			}
		},
		onCommitFiberUnmount() {},
		onPostCommitFiberRoot() {},
		checkDCE() {},
	};
})();`;

/** Whether the conversation's turn is over and its newest entry says `text`. */
const answered = (value: ConversationView | null | undefined, text: string) =>
	!(value?.docs["pi.live"] as { run?: unknown } | undefined)?.run &&
	JSON.stringify(value?.entries.at(-1) ?? null).includes(text);

describe("renders while other sessions work", { skip: !browserTests, timeout: 180_000 }, () => {
	let fixture: Fixture;
	let browser: Browser;
	let open: string;
	let busy: string;
	let helper: ChatParticipant;
	let busyChat: ChatParticipant;

	before(async () => {
		fixture = await startFixture({ web: true });
		const owner = fixture.browser();
		const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
		for (let index = 0; index < OTHERS; index++)
			await sessions.create({ cwd: fixture.workspace, title: `Other ${index}` }, BACKGROUND_CONTEXT);
		busy = (await sessions.create({ cwd: fixture.workspace, title: "Busy" }, BACKGROUND_CONTEXT)).id;
		open = (await sessions.create({ cwd: fixture.workspace, title: "Open" }, BACKGROUND_CONTEXT)).id;
		const openChat = await holdWith(owner, Chat, { session: open, conversation: 1 }, ...CHAT_PARTICIPANT);
		await openChat.send({ text: "hello", requestId: "hello" }, BACKGROUND_CONTEXT);
		await until(openChat.view, (value) => answered(value, "Echo: hello"));
		// The busy session has a subagent: its turns change the session's subagents, status and list entry.
		busyChat = await holdWith(owner, Chat, { session: busy, conversation: 1 }, ...CHAT_PARTICIPANT);
		const spawn = { action: "spawn", name: "helper", message: "hello helper", tools: ["read"] };
		await busyChat.send({ text: `subagent ${JSON.stringify(spawn)}`, requestId: "spawn" }, BACKGROUND_CONTEXT);
		const agents = await holdWith(owner, Subagents, {}, "children");
		const children = await until(agents.children, (value) => value?.[busy]?.length === 1);
		const child = children?.[busy]?.[0];
		assert.ok(child);
		helper = await holdWith(owner, Chat, { session: busy, conversation: child.conversationId }, ...CHAT_PARTICIPANT);
		await until(helper.view, (value) => answered(value, "Echo: hello helper"));
		await until(busyChat.view, (value) => !(value?.docs["pi.live"] as { run?: unknown } | undefined)?.run);
		browser = await Browser.start();
		await browser.signIn(fixture.owner);
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RENDERS });
		// Wide: the sidebar shows beside the chat.
		await browser.metrics(1280, 800);
		await browser.open(`http://127.0.0.1:${fixture.server.port}/s/${open}`);
		await browser.wait(`document.querySelector('.messages')?.textContent.includes('Echo: hello')`);
		await browser.wait(`document.querySelectorAll('li.session-row').length >= ${OTHERS}`);
		await browser.wait(`document.querySelector(${JSON.stringify(COMPOSER)})`);
		// Settled: nothing left from the load.
		await new Promise((resolve) => setTimeout(resolve, 1500));
	});
	after(async () => {
		await browser?.close();
		await fixture?.close();
	});

	/** The renders counted since the last call, by part. */
	const take = () =>
		browser.evaluate<Record<string, number>>(
			"(() => { const counted = window.p2Renders; window.p2Renders = {}; return counted; })()",
		);
	/** The renders of the sidebar items of sessions other than `except`. */
	const otherRows = (counted: Record<string, number>, ...except: string[]) =>
		Object.entries(counted)
			.filter(([part]) => part.startsWith("row:") && !except.includes(part.slice("row:".length)))
			.reduce((sum, [, count]) => sum + count, 0);

	it("another session's subagent working re-renders that session's item only, and not the open chat", async () => {
		const rows = await browser.evaluate<number>("document.querySelectorAll('li.session-row').length");
		await take();
		const commits = await browser.evaluate<number>("window.p2Commits");
		for (let turn = 1; turn <= 4; turn++) {
			await helper.send({ text: `work ${turn}`, requestId: `work-${turn}` }, BACKGROUND_CONTEXT);
			await until(helper.view, (value) => answered(value, `Echo: work ${turn}`));
			await busyChat.send({ text: `main ${turn}`, requestId: `main-${turn}` }, BACKGROUND_CONTEXT);
			await until(busyChat.view, (value) => answered(value, `Echo: main ${turn}`));
		}
		await new Promise((resolve) => setTimeout(resolve, 500));
		const counted = await take();
		const updates = (await browser.evaluate<number>("window.p2Commits")) - commits;
		// The page followed the busy session: its item changed with each turn.
		assert.ok(updates >= 8, `${updates} commits`);
		assert.ok((counted[`row:${busy}`] ?? 0) >= 4, JSON.stringify(counted));
		// The other items did not, beyond one pass of the sidebar's clock (its ages tick each minute). Before, each
		// commit re-rendered every item: `rows` times the commits.
		assert.ok(
			otherRows(counted, busy) <= rows,
			`${otherRows(counted, busy)} renders of other items: ${updates} commits`,
		);
		// The open chat did not follow another session's work.
		assert.ok((counted.composer ?? 0) <= 1, JSON.stringify(counted));
	});

	it("a keystroke re-renders no sidebar item", async () => {
		const rows = await browser.evaluate<number>("document.querySelectorAll('li.session-row').length");
		await browser.click(COMPOSER);
		await take();
		const commits = await browser.evaluate<number>("window.p2Commits");
		const keys = "typing";
		for (const key of keys) {
			const code = `Key${key.toUpperCase()}`;
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key, code, text: key });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code });
		}
		await browser.wait(`document.querySelector(${JSON.stringify(COMPOSER)}).textContent.includes('typing')`);
		const counted = await take();
		const typed = (await browser.evaluate<number>("window.p2Commits")) - commits;
		// The draft is the composer's: each keystroke renders it (a commit or two), the sidebar not at all.
		assert.ok(typed <= keys.length * 3, `${typed} commits for ${keys.length} keys`);
		assert.ok((counted.composer ?? 0) >= keys.length, JSON.stringify(counted));
		assert.ok(otherRows(counted) <= rows, JSON.stringify(counted));
	});
});
