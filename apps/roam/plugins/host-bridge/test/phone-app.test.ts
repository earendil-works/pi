// The page in a phone app (`spec/README.md`, "Native capabilities"), in Chromium (only when asked:
// `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on Pi Roam's real server: the composer's row of keys, what was
// shared into the app in a new session's composer, and the bar and the composer both in view over the on-screen
// keyboard.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import type { HostKey } from "../spec/native.ts";
import type { Values } from "../spec/schemas.ts";
import { AppPage, change } from "./app-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/** An iPhone's window (an iPhone 18 Pro's), and the part of it above its keyboard and the row of keys. */
const PHONE = { width: 402, height: 874, phone: true } as const;
const OVER_KEYBOARD = { ...PHONE, height: 494 } as const;

/** What the phone app gives: the status bar, two native controls at the bar's start, the home indicator. */
const VALUES: Values = {
	insets: { top: 111, right: 0, bottom: 34, left: 0 },
	titlebarArea: { x: 116, y: 59, width: 286, height: 52 },
	titlebarAreaInsetRight: 0,
	regions: [{ id: "back-forward", x: 8, y: 63, width: 44, height: 44 }],
};

const CAPABILITIES = ["signIn", "route", "haptic", "share", "keys", "compose"];

const FIELD = "[data-coding-start-composer] [data-message]";

describe("the page in a phone app", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let app: AppPage;

	before(async () => {
		pi = await testPi(context);
		app = new AppPage(pi);
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	beforeEach(async () => {
		await app.open(VALUES, PHONE, { capabilities: CAPABILITIES });
		await app.ready();
		await host({ kind: "navigate", key: "/?app=pi.coding.app", entry: "push" });
		await pi.browser.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
	});

	/** Sends the page `message` as the app does. */
	const host = (message: object) =>
		pi.browser.evaluate(
			`dispatchEvent(new CustomEvent("pi-host", { detail: ${JSON.stringify({ version: 1, ...message })} }))`,
		);
	/** Waits until the last message of `kind` satisfies `holds` (over `m`). */
	const last = (kind: string, holds: string) =>
		pi.browser.wait(
			`(() => { const m = window.__sent.findLast((each) => each.kind === "${kind}"); return m !== undefined && (${holds}); })()`,
		);
	const keys = () =>
		pi.browser.evaluate<string[]>(
			`(window.__sent.findLast((m) => m.kind === "keys").items ?? []).map((key) => key.id)`,
		);

	it("gives the composer's field its row of keys, which type and move in its lists", async () => {
		const { browser } = pi;
		await last("keys", "m.items === null");
		await browser.click(FIELD);
		await last("keys", "m.items !== null");
		assert.deepEqual(await keys(), ["trigger:@", "trigger:/"]);
		await browser.type(FIELD, "look");
		await last("keys", `m.items?.some((key) => key.id === "left")`);
		assert.deepEqual(await keys(), ["trigger:@", "left", "up", "down", "right"]);
		await host({ kind: "key", id: "trigger:@" });
		await browser.wait(`document.querySelector("[data-suggestions]") !== null`);
		assert.equal(await browser.text(FIELD), "look @");
		await last("keys", `m.items?.[0].id === "tab"`);
		assert.deepEqual(await keys(), ["tab", "esc", "up", "down"]);
		await host({ kind: "key", id: "esc" });
		await browser.wait(`document.querySelector("[data-suggestions]") === null`);
		await last("keys", `m.items?.some((key) => key.id === "left")`);
		await host({ kind: "key", id: "left" });
		await browser.type(FIELD, "x");
		await browser.evaluate("document.activeElement.blur()");
		await last("keys", "m.items === null");
		const row = (await app.sent()).flatMap((m) => (m.kind === "keys" ? (m.items ?? []) : []));
		assert.ok(row.some((key: HostKey) => key.id === "left" && key.symbol === "arrow.left" && key.repeats));
		assert.deepEqual(browser.errors, []);
	});

	it("puts what was shared into the app in a new session's composer and sends nothing", async () => {
		const { browser } = pi;
		await host({ kind: "navigate", key: pi.page, entry: "push" });
		await browser.wait(`location.pathname === ${JSON.stringify(pi.page)}`);
		const files = [{ name: "trace.txt", type: "text/plain", data: "aGk=" }];
		const share = { kind: "compose", id: "share-7", text: "What is this?", files };
		await host(share);
		await last("composed", `m.id === "share-7"`);
		await browser.wait(`document.querySelector(${JSON.stringify(FIELD)})?.textContent.includes("trace.txt")`);
		assert.ok((await browser.text(FIELD)).includes("What is this?"));
		assert.equal(await browser.evaluate("location.search"), "?app=pi.coding.app");
		assert.equal((await app.sent()).filter(({ kind }) => kind === "composed").length, 1);
		// The page loaded again before the app heard it: the app sends the share anew.
		await app.open(VALUES, PHONE, { capabilities: CAPABILITIES });
		await app.ready();
		await host({ kind: "navigate", key: "/?app=pi.coding.app", entry: "push" });
		await browser.wait(`document.querySelector(${JSON.stringify(FIELD)})?.textContent.includes("What is this?")`);
		await host(share);
		await last("composed", `m.id === "share-7"`);
		assert.equal((await browser.text(FIELD)).split("What is this?").length - 1, 1, "its words once");
		assert.deepEqual(browser.errors, []);
	});

	it("keeps the bar and the composer in view over the keyboard, beside the app's own controls", async () => {
		const { browser } = pi;
		await browser.click(FIELD);
		await browser.size(OVER_KEYBOARD);
		await browser.evaluate(change({ ...VALUES, insets: { ...VALUES.insets, bottom: 0 } }));
		await browser.wait(`innerHeight === ${OVER_KEYBOARD.height}`);
		await app.settled();
		const rects = await browser.evaluate<Record<"bar" | "field" | "rail" | "account", DOMRect>>(
			`Object.fromEntries(Object.entries(${JSON.stringify({
				bar: "[data-title-bar]",
				field: "[data-composer-field]",
				rail: "[data-coding-rail-open]",
				account: "[data-account]",
			})}).map(([name, at]) => [name, document.querySelector(at).getBoundingClientRect().toJSON()]))`,
		);
		assert.deepEqual([rects.bar.top, rects.bar.height], [59, 52]);
		assert.ok(rects.rail.left >= VALUES.titlebarArea.x, JSON.stringify(rects.rail));
		assert.ok(rects.account.right <= PHONE.width, JSON.stringify(rects.account));
		assert.ok(rects.field.top >= 111 && rects.field.bottom <= OVER_KEYBOARD.height, JSON.stringify(rects.field));
		assert.equal(await browser.evaluate("document.scrollingElement.scrollHeight <= innerHeight"), true);
		assert.deepEqual(browser.errors, []);
	});
});
