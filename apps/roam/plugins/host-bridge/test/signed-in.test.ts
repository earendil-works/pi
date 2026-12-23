// The signed-in page's bridge (`signed-in.ts`) in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`),
// on Pi Roam's real server: in an app (`app-page.ts`) and framed by the shell's stand-in (`shell-page.ts`). The
// handshake's rules are `handshake.test.ts`'s; here they run end to end, with the reader, the capabilities and the link
// base; and the host keeps the page's sign-in, so the person's own modal route offers no Sign out (a browser tab's
// does).

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { BROWSER_SKIP, type Browser, DESKTOP, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { Theme } from "@earendil-works/pi-roam/v1/web/chrome";
import { meOver, recordFrames } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import type { Appearance } from "../spec/schemas.ts";
import { VERSION } from "../spec/wire.ts";
import { AppPage, areas, change, expected, READY, show } from "./app-page.ts";
import { AREAS, ShellPage } from "./shell-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/**
 * The chrome's `localStorage` key for the theme a page starts with (its `remembered-theme.ts`, `pi.chrome`'s id
 * `remembered-theme`), written as the page writes it: a test reaches another plugin only through its contracts.
 */
const REMEMBERED_THEME = "pi.chrome.remembered-theme";

describe("the signed-in page's bridge", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let browser: Browser;
	let app: AppPage;
	let shell: ShellPage;

	before(async () => {
		pi = await testPi(context);
		browser = pi.browser;
		app = new AppPage(pi);
		shell = await ShellPage.start(pi, context);
	}, BUILDS);

	after(async () => {
		await shell?.close();
		await pi?.close(context);
	});

	const saveTheme = async (value: Appearance) => {
		const principal = await owner(pi.server, context);
		await pi.server.host.root(
			async (ctx) => {
				const theme = await ctx.get(MyPreferences, { key: Theme.name });
				await theme.set({ version: Theme.version, value }, ctx);
			},
			context,
			{ principal },
		);
	};

	describe("in an app", () => {
		for (const [name, viewport, options] of [
			["WebView2 desktop", DESKTOP, { webview2: true }],
			["WebKit phone", PHONE, {}],
		] as const) {
			it(`greets with the theme this browser saw last, at once, and follows the person's in ${name}`, async () => {
				await saveTheme("dark");
				try {
					await browser.colorScheme("light");
					// Nothing remembered: the first page greets with the default, then tells the person's theme.
					await browser.open(`${pi.origin}/_pi-roam/signed-in`);
					await browser.evaluate(`localStorage.removeItem(${JSON.stringify(REMEMBERED_THEME)})`);
					await app.open(areas(viewport.width), viewport, options);
					await app.ready();
					assert.deepEqual((await app.sent())[0], { kind: "hello", version: VERSION, appearance: "system" });
					await browser.wait('window.__sent.some((m) => m.kind === "appearance" && m.preference === "dark")');
					await browser.wait('document.documentElement.dataset.colorScheme === "dark"');
					// The next page greets with it at once and draws it before the preference answers.
					await app.open(areas(viewport.width), viewport, options);
					await app.ready();
					assert.deepEqual((await app.sent())[0], { kind: "hello", version: VERSION, appearance: "dark" });
					await browser.wait('document.documentElement.dataset.colorScheme === "dark"');
					await saveTheme("light");
					await browser.wait('window.__sent.some((m) => m.kind === "appearance" && m.preference === "light")');
					await browser.wait('document.documentElement.dataset.colorScheme === "light"');
					await saveTheme("system");
					await browser.wait('window.__sent.some((m) => m.kind === "appearance" && m.preference === "system")');
					await browser.wait("document.documentElement.dataset.colorScheme === undefined");
					await browser.colorScheme("dark");
					await app.frames(2);
					assert.deepEqual(
						(await app.sent()).filter((m) => m.kind === "appearance"),
						[
							{ kind: "appearance", version: VERSION, preference: "light" },
							{ kind: "appearance", version: VERSION, preference: "system" },
						],
					);
				} finally {
					await saveTheme("system");
					await browser.colorScheme("light");
				}
			});
		}

		it("offers no Sign out in the person's own modal route, which a browser tab offers", async () => {
			for (const [first, offered] of [
				[undefined, true],
				[areas(DESKTOP.width), false],
			] as const) {
				await app.open(first);
				await browser.click(ACCOUNT);
				// The side navigation drawn, with Sign out at its foot where it is offered.
				await browser.wait(`document.querySelector("[data-me-section='profile']") !== null`);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector("[data-me-sign-out]") !== null`),
					offered,
					first === undefined ? "a browser tab offers it" : "an app does not",
				);
			}
		});

		it("leaves a page as it is: no bridge, no properties, no messages", async () => {
			await app.open(undefined);
			assert.equal(await app.listeners("pi-host"), 0);
			assert.deepEqual(await app.set(), expected(undefined));
			assert.deepEqual(await app.sent(), []);
		});

		it("the app's values come after hello, with its appearance, and are followed, once the first contentful paint was reported and the next frame began, by ready with their number", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			assert.deepEqual(await app.sent(), [
				{ kind: "hello", version: VERSION, appearance: "system" },
				{ kind: "ready", version: VERSION, sequence: 1 },
			]);
			assert.deepEqual(await app.shapes(), [READY]);
		});

		it("a capability the app does not name is not used: no answer about the pointer, no route, a navigate taken quietly as nothing", async () => {
			const consoleBefore = browser.console.length;
			await app.open(areas(DESKTOP.width), DESKTOP, { capabilities: [] });
			await app.ready();
			await app.move({ x: 600, y: 20 });
			const path = await browser.evaluate<string>("location.pathname + location.search");
			await browser.evaluate(
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "navigate", version: 1, key: "${pi.page}?tab=1", entry: "push" } }))`,
			);
			await app.frames(4);
			await app.settled();
			assert.deepEqual(
				(await app.sent()).map((m) => m.kind),
				["hello", "ready"],
			);
			assert.deepEqual(await browser.evaluate("window.__told"), []);
			assert.equal(await browser.evaluate("location.pathname + location.search"), path);
			assert.deepEqual(
				browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: ")),
				[],
			);
		});

		it("malformed values are ignored and reported, in the app's hello and a change, and the values before them kept", async () => {
			await app.open({ ...areas(DESKTOP.width), insets: { top: -1, right: 0, bottom: 0, left: 0 } });
			await browser.wait("window.__frames > window.__contentfulAt + 3 && window.__sequence === 1");
			await app.settled();
			assert.deepEqual(
				await app.sent(),
				[{ kind: "hello", version: VERSION, appearance: "system" }],
				"no answer or ready without values",
			);
			assert.deepEqual(await app.set(), expected(undefined));
			assert.equal(await app.listeners("pi-host"), 1);
			const good = areas(DESKTOP.width, 40);
			await browser.evaluate(show(good));
			await app.ready();
			assert.deepEqual(await app.set(), expected(good));
			await browser.evaluate(change({ ...good, insets: { ...good.insets, top: -1 } }));
			assert.deepEqual(await app.set(), expected(good));
			const reports = browser.console.filter((line) => line.includes("host-bridge: "));
			assert.equal(reports.filter((line) => line.includes("a malformed message from the host")).length, 2);
		});

		it("an app's hello in another version is ignored quietly: the page stays as it is, and says only hello", async () => {
			const consoleBefore = browser.console.length;
			await app.open(areas(DESKTOP.width), DESKTOP, { version: 2 });
			await browser.wait("window.__frames > window.__contentfulAt + 3 && window.__sequence === 1");
			// A pointer in the area would be answered, were values in this version there.
			await app.move({ x: 600, y: 20 });
			await app.settled();
			assert.deepEqual(await app.sent(), [{ kind: "hello", version: VERSION, appearance: "system" }]);
			assert.deepEqual(await app.set(), expected(undefined));
			assert.equal(await app.readyCount(), 0);
			assert.deepEqual(
				browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: ")),
				[],
			);
		});

		it("the pointer is answered no more once the app's next hello does not name pointer, also for a resting pointer", async () => {
			// The resting pointer's looks must end with the capability, or a change under it is answered.
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await app.place(
				`Object.assign(document.createElement("button"), { id: "resting" })`,
				"left: 590px; top: 10px; width: 20px; height: 20px",
			);
			await app.move({ x: 600, y: 20 });
			await app.answered("control !== null");
			await browser.evaluate(
				`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "hello", version: 1, sequence: ++window.__sequence, values: window.__current, capabilities: [] } }))`,
			);
			await app.ready(2);
			const before = await app.answers();
			await browser.evaluate(`document.getElementById("resting").remove()`);
			await app.frames(4);
			await app.settled();
			assert.equal(await app.answers(), before, "no answer after the capability went");
		});

		it("the pointer is answered before the first ready once the values came", async () => {
			// An app may give the resting pointer right after its hello (again after each hello it sends).
			await app.open(areas(DESKTOP.width), DESKTOP, { pointerAtStart: { x: 600, y: 20 } });
			await app.ready();
			const kinds = (await app.sent()).map((m) => m.kind);
			assert.ok(kinds.indexOf("pointer") >= 0 && kinds.indexOf("pointer") < kinds.indexOf("ready"), kinds.join());
		});
	});

	it("greets with the remembered theme and answers ready while the theme hold is delayed, then follows its value without another hello", async () => {
		await saveTheme("dark");
		try {
			await recordFrames({ browser });
			await shell.withFrameScript(
				`localStorage.setItem(${JSON.stringify(REMEMBERED_THEME)}, "light");
				window.gate.match = ${JSON.stringify(Theme.name)};
				addEventListener("release-theme", () => {
					document.documentElement.dataset.heldTheme = String(window.gate.held.length > 0);
					window.releaseGate();
				});`,
				async () => {
					// Home with its app named: decided and drawn with no answer of the server's, while the theme's hold
					// (and every frame after it) is held back, so the page paints and answers ready.
					await shell.openShell("/?app=pi.home.app");
					assert.deepEqual((await shell.got())[0]?.message, {
						kind: "hello",
						version: VERSION,
						appearance: "light",
					});
					await browser.evaluate("__hello()");
					await shell.posted('m.kind === "ready"');
					assert.equal(await shell.inFrame("document.documentElement.dataset.colorScheme"), "light");
					// DevTools reads the frame from an isolated world; the event reaches its real script.
					await shell.inFrame('dispatchEvent(new Event("release-theme"))');
					assert.equal(await shell.inFrame("document.documentElement.dataset.heldTheme"), "true");
					await shell.posted('m.kind === "appearance" && m.preference === "dark"');
					await shell.frameWait('document.documentElement.dataset.colorScheme === "dark"');
					assert.equal((await shell.got()).filter(({ message }) => message.kind === "hello").length, 1);
					// The frames after this case start with nothing remembered.
					await shell.inFrame(`localStorage.removeItem(${JSON.stringify(REMEMBERED_THEME)})`);
				},
			);
		} finally {
			await saveTheme("system");
		}
	});

	describe("framed", () => {
		beforeEach(() => shell.openShell());

		/** The account's `href` in the frame, once the chrome drew it. */
		async function accountHref(): Promise<string | null> {
			await shell.frameWait(`document.querySelector(${JSON.stringify(ACCOUNT)}) !== null`);
			return shell.inFrame<string | null>(
				`document.querySelector(${JSON.stringify(ACCOUNT)})?.getAttribute("href") ?? null`,
			);
		}

		it("does not give a framing parent the phone's key row even if it asks", async () => {
			await browser.evaluate(
				`__post({ kind: "hello", version: 1, sequence: __next(), values: ${JSON.stringify(AREAS)}, capabilities: ["keys"] })`,
			);
			await shell.posted('m.kind === "ready"');
			assert.deepEqual(
				(await shell.got()).map(({ message }) => message.kind),
				["hello", "ready"],
			);
		});

		it("applies the shell's hello and answers ready with its number, after its route; a change is not answered", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			assert.deepEqual(await shell.got(), [
				{ origin: pi.origin, message: { kind: "hello", version: VERSION, appearance: "system" } },
				{
					origin: pi.origin,
					message: {
						kind: "route",
						version: VERSION,
						key: await shell.inFrame("location.pathname + location.search"),
						title: await shell.inFrame("document.title"),
						entry: "replace",
					},
				},
				{ origin: pi.origin, message: { kind: "ready", version: VERSION, sequence: 1 } },
			]);
			assert.equal(await shell.property("--titlebar-area-x"), "180px");
			assert.equal(await shell.property("--titlebar-area-height"), "48px");
			await browser.evaluate(
				`__post({ kind: "values", version: 1, sequence: __next(), values: { ...${JSON.stringify(AREAS)}, titlebarArea: { x: 200, y: 0, width: 900, height: 48 } } })`,
			);
			await shell.frameWait(`document.documentElement.style.getPropertyValue("--titlebar-area-x") === "200px"`);
			// A later hello's answer comes after any the change could have had: only the hello's is there.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready" && m.sequence === 3`);
			assert.deepEqual(await shell.readies(), [1, 3]);
		});

		it("says only hello when restored after the handshake, its route and ready once the shell answers", async () => {
			// The visit the hidden document ended reports no route between the restored document's hello and the shell's
			// answer: only hello until answered.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			await shell.inFrame(`(() => {
				dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
				dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
				history.pushState(null, "", "${pi.page}?restore=1");
				parent.postMessage({ channel: "pi-host", message: { kind: "marker" } }, "*");
			})()`);
			await browser.wait(`__got.some(({ data }) => data.message.kind === "marker")`);
			// A change before the shell's answer is not this visit's.
			await browser.evaluate(
				`__post({ kind: "values", version: 1, sequence: __next(), values: {
					...${JSON.stringify(AREAS)},
					titlebarArea: { x: 300, y: 0, width: 800, height: 48 },
				} })`,
			);
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready" && m.sequence === 3`);
			const framed = await browser.evaluate<string[]>(
				`__got.filter(({ from }) => from === "frame")
					.map(({ data: { message } }) => message.kind === "route" ? "route " + message.key : message.kind)`,
			);
			assert.deepEqual(framed, [
				"hello",
				`route ${pi.page}`,
				"ready",
				"hello",
				"marker",
				`route ${pi.page}?restore=1`,
				"ready",
			]);
			assert.equal(await shell.property("--titlebar-area-x"), "180px");
			// The port and the window are separate queues: the hidden document's bye is waited for on its own.
			await browser.wait("window.__ports.length === 1");
			assert.deepEqual(await browser.evaluate("window.__ports"), [1], "the bye on the first hello's port");
			assert.deepEqual(await shell.kinds("port"), ["bye"]);
		});

		it("offers no Sign out in the person's own modal route", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			await shell.frameWait(`document.querySelector(${JSON.stringify(ACCOUNT)}) !== null`);
			await shell.inFrame(`document.querySelector(${JSON.stringify(ACCOUNT)}).click()`);
			await shell.frameWait(`document.querySelector("[data-me-section='profile']") !== null`);
			assert.equal(await shell.inFrame<boolean>(`document.querySelector("[data-me-sign-out]") === null`), true);
		});

		it("takes the shell's link base for the page's links, never one of another origin", async () => {
			const base = `${shell.origin}/pi/acme/p1`;
			// The account links to the person's own modal route over the page shown (Pi's Settings face).
			const own = meOver(pi.page);
			await browser.evaluate(`__hello(${JSON.stringify(base)})`);
			await shell.posted(`m.kind === "ready"`);
			await eventually(accountHref, (href) => href === `${base}${own}`);
			// A link base of another origin is none: the href is the route itself.
			await browser.evaluate(`__hello("https://evil.example/pi")`);
			await shell.posted(`m.kind === "ready" && m.sequence === 2`);
			const href = await eventually(accountHref, (found) => found !== null && found !== `${base}${own}`);
			assert.equal(href, own, "a link base of another origin is none");
		});

		it("gives the account its href under the link base: Copy Link copies what Ctrl opens", async () => {
			// What a person copies must be what a Ctrl click opens.
			const base = `${shell.origin}/pi/acme/p1`;
			await browser.evaluate(`__hello(${JSON.stringify(base)})`);
			await shell.posted(`m.kind === "ready"`);
			await eventually(accountHref, (href) => href === `${base}${meOver(pi.page)}`);
			const ctrl = await shell.inFrame<{ href: string; prevented: boolean }>(`(() => {
				const a = document.querySelector(${JSON.stringify(ACCOUNT)});
				// Last on the way up, after the page's handlers (React's root): whether they left the click to the browser;
				// then the test keeps the browser from opening the tab.
				let prevented = true;
				const last = (event) => { prevented = event.defaultPrevented; event.preventDefault(); };
				addEventListener("click", last, { once: true });
				a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
				return { href: a.href, prevented };
			})()`);
			// The href is the shell's page of the person's own modal route, and the page leaves the Ctrl click to the browser.
			assert.deepEqual(ctrl, { href: `${base}${meOver(pi.page)}`, prevented: false });
			// A plain click moves the page in place, to its own route (the frame's origin).
			const moved = `${pi.page}?tab=1`;
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "${moved}", entry: "push" })`);
			await shell.posted(`m.kind === "route" && m.key === "${moved}"`);
			await eventually(accountHref, (href) => href === `${base}${meOver(moved)}`);
			await shell.inFrame(`document.querySelector(${JSON.stringify(ACCOUNT)}).click()`);
			await shell.frameWait(
				`location.pathname + location.search === ${JSON.stringify(meOver(moved))} && location.origin === ${JSON.stringify(pi.origin)}`,
			);
			// Without a link base the href is the route itself.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready" && m.sequence === 2`);
			await eventually(accountHref, (href) => href === meOver(moved));
		});
	});
});

/** The account in the bar: a link to the person's own modal route, which the chrome draws under the link base. */
const ACCOUNT = "[data-title-bar] [data-account]";
