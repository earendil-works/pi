// The control under the app's pointer (`controls.ts`) in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with
// `CHROMIUM_BIN`), in an app (`app-page.ts`): what is a control, what the window drags from, the box answered, a
// resting pointer followed within frames, and the cost of a look.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import type { Point } from "../spec/schemas.ts";
import { VERSION } from "../spec/wire.ts";
import { AppPage, areas, change, isBox, LAST_ANSWER, pointer, SETTLED } from "./app-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

describe("the control under the pointer", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let browser: Browser;
	let app: AppPage;

	before(async () => {
		pi = await testPi(context);
		browser = pi.browser;
		app = new AppPage(pi);
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	describe("the answer", () => {
		/** A point of the titlebar area with no control under it, found as the app would not: by asking the page. */
		const emptyPoint = async (): Promise<Point> => {
			const found = await browser.evaluate<Point | null>(`(() => {
				for (let x = 100; x < 1200; x += 20) {
					const hit = document.elementFromPoint(x, 20);
					if (hit !== null && hit.closest("a[href], button, input, [role], [tabindex]") === null) return { x, y: 20 };
				}
				return null;
			})()`);
			assert.ok(found !== null, "an empty point in the bar");
			return found;
		};

		it("is answered at once for the app's point, with the values' number: a control's box, none over the bar's empty part", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			assert.equal(await app.answers(), 0, "nothing before the app's pointer");
			const menu = await browser.box("[data-account]");
			const at = { x: Math.round(menu.x + menu.width / 2), y: Math.round(menu.y + menu.height / 2) };
			const box = {
				x: Math.floor(menu.x),
				y: Math.floor(menu.y),
				width: Math.ceil(menu.x + menu.width) - Math.floor(menu.x),
				height: Math.ceil(menu.y + menu.height) - Math.floor(menu.y),
			};
			await app.move(at);
			await app.answered(isBox("control", box));
			const empty = await emptyPoint();
			await app.move(empty);
			await app.answered("control === null");
			const answer = () => browser.evaluate(LAST_ANSWER);
			const ask = await browser.evaluate<number>("window.__ask");
			assert.deepEqual(await answer(), { kind: "pointer", version: VERSION, sequence: 1, ask, control: null });
			// Values changed meanwhile: the answers say their number.
			await browser.evaluate(change(areas(DESKTOP.width)));
			await app.move(at);
			await app.answered("control !== null");
			assert.equal(((await answer()) as { sequence: number }).sequence, 2);
			// Two free points in one task: each is answered, the second though its answer is the first's (else the
			// window drags only from the first free point the pointer lands on).
			const second = { x: empty.x, y: empty.y + 1 };
			const before = await app.answers();
			await browser.evaluate(`${pointer(empty)}; ${pointer(second)}`);
			await app.answered("control === null");
			const lastTwo = (await app.sent()).filter((m) => m.kind === "pointer").slice(before);
			const last = await browser.evaluate<number>("window.__ask");
			assert.deepEqual(
				lastTwo.map((m) => m.kind === "pointer" && m.ask),
				[last - 1, last],
			);
		});

		it("is a link, a role, an editable region, or the outermost element marked --app-region: no-drag, not a plain element", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await app.place(
				`Object.assign(document.createElement("a"), { href: "#" })`,
				"left: 400px; top: 0; width: 40px; height: 30px",
			);
			await app.place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "button"); return e; })()`,
				"left: 460px; top: 0; width: 40px; height: 30px",
			);
			await app.place(
				`(() => { const e = document.createElement("div"); const child = document.createElement("span"); child.style.cssText = "display: block; width: 20px; height: 20px"; e.append(child); return e; })()`,
				"left: 520px; top: 0; width: 60px; height: 30px; --app-region: no-drag",
			);
			await app.place(
				`document.createElement("div")`,
				"left: 600px; top: 0; width: 40px; height: 30px; background: red",
			);
			// A plain-text editor.
			await app.place(
				`(() => { const e = document.createElement("div"); e.setAttribute("contenteditable", "plaintext-only"); e.append(document.createElement("span")); e.firstChild.textContent = "edit"; return e; })()`,
				"left: 660px; top: 0; width: 60px; height: 30px",
			);
			await app.place(
				`(() => { const e = document.createElement("div"); e.contentEditable = "true"; e.innerHTML = '<svg width="40" height="30" style="display: block"><rect width="40" height="30" fill="gray"/></svg>'; return e; })()`,
				"left: 940px; top: 0; width: 40px; height: 30px",
			);
			await app.place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "menuitemcheckbox"); e.tabIndex = -1; return e; })()`,
				"left: 1000px; top: 0; width: 40px; height: 30px",
			);
			// An image map's area, a role of two tokens.
			await app.place(
				`(() => { const e = document.createElement("div"); e.innerHTML = '<img usemap="#bar-map" width="30" height="30" style="display: block" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2230%22 height=%2230%22/%3E"><map name="bar-map"><area shape="rect" coords="0,0,30,30" href="#"></map>'; return e; })()`,
				"left: 1150px; top: 0; width: 30px; height: 30px",
			);
			await app.place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "switch checkbox"); e.tabIndex = -1; return e; })()`,
				"left: 1195px; top: 0; width: 30px; height: 30px",
			);
			// A role in another case, which the browser reads as that role.
			await app.place(
				`(() => { const e = document.createElement("div"); e.setAttribute("role", "Button"); e.tabIndex = -1; return e; })()`,
				"left: 1240px; top: 0; width: 30px; height: 30px",
			);
			const cases = [
				[410, { x: 400, y: 0, width: 40, height: 30 }],
				[470, { x: 460, y: 0, width: 40, height: 30 }],
				// The marked container, not its child the point is on.
				[525, { x: 520, y: 0, width: 60, height: 30 }],
				[610, null],
				[670, { x: 660, y: 0, width: 60, height: 30 }],
				// An SVG in an editable region; a row of a menu moved through by keys.
				[950, { x: 940, y: 0, width: 40, height: 30 }],
				[1010, { x: 1000, y: 0, width: 40, height: 30 }],
				// An area's box is the browser's to say: a control at least.
				[1160, "area"],
				[1200, { x: 1195, y: 0, width: 30, height: 30 }],
				[1245, { x: 1240, y: 0, width: 30, height: 30 }],
			] as const;
			for (const [x, box] of cases) {
				await app.move({ x, y: 10 });
				await app.answered(
					box === null ? "control === null" : box === "area" ? "control !== null" : isBox("control", box),
				);
			}
		});

		it("is whatever the page has not marked for dragging: a scroller, a resize handle, a plain element, where nothing is hit", async () => {
			// A scroller's scrollbar, a resize handle and the document's scrollbar are no elements the page can tell
			// apart: the window drags only where the page marks it.
			await app.open(areas(DESKTOP.width));
			await app.ready();
			// A strip scrolling across the bar, a resizable box and a plain element, none in a marked region.
			await browser.evaluate(`(() => {
				const strip = document.createElement("div");
				strip.style.cssText = "position: fixed; z-index: 99999; left: 400px; top: 0; width: 200px; height: 40px; overflow-x: scroll";
				strip.append(Object.assign(document.createElement("div"), { style: "width: 1000px; height: 10px" }));
				const box = document.createElement("div");
				box.style.cssText = "position: fixed; z-index: 99999; left: 620px; top: 0; width: 100px; height: 36px; resize: both; overflow: hidden";
				const plain = document.createElement("div");
				plain.style.cssText = "position: fixed; z-index: 99999; left: 740px; top: 0; width: 40px; height: 30px";
				document.body.append(strip, box, plain);
			})()`);
			const cases = [
				[500, { x: 400, y: 0, width: 200, height: 40 }],
				[715, { x: 620, y: 0, width: 100, height: 36 }],
				[750, { x: 740, y: 0, width: 40, height: 30 }],
			] as const;
			for (const [x, box] of cases) {
				await app.move({ x, y: 20 });
				await app.answered(isBox("control", box));
			}
			// Where the page's hit test finds nothing (the document's scrollbar): a dot at the point.
			const right = await browser.evaluate<number>("document.documentElement.clientWidth");
			await app.move({ x: right + 4, y: 20 });
			await app.answered(isBox("control", { x: right + 4, y: 20, width: 1, height: 1 }));
			// Marked for dragging inside a region marked no-drag: free again.
			await app.place(
				`(() => { const e = document.createElement("div"); const inner = document.createElement("div"); inner.style.cssText = "width: 40px; height: 30px; --app-region: drag"; e.append(inner); return e; })()`,
				"left: 800px; top: 0; width: 80px; height: 30px; --app-region: no-drag",
			);
			await app.move({ x: 810, y: 10 });
			await app.answered("control === null");
			await app.move({ x: 860, y: 10 });
			await app.answered(isBox("control", { x: 800, y: 0, width: 80, height: 30 }));
		});

		it("reads a point's mark once a look, and none for a control", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await app.place(
				`Object.assign(document.createElement("div"), { id: "marked" })`,
				"left: 400px; top: 0; width: 100px; height: 30px; --app-region: no-drag",
			);
			await app.place(
				`Object.assign(document.createElement("button"), { id: "control" })`,
				"left: 520px; top: 0; width: 40px; height: 30px; --app-region: no-drag",
			);
			const reads = await browser.evaluate<number[]>(`(() => {
				const marked = document.getElementById("marked");
				const control = document.getElementById("control");
				const style = window.getComputedStyle;
				const reads = [0, 0];
				window.getComputedStyle = (element, ...rest) => {
					if (element === marked) reads[0]++;
					if (element === control) reads[1]++;
					return style(element, ...rest);
				};
				try {
					${pointer({ x: 410, y: 15 })};
					${pointer({ x: 530, y: 15 })};
				} finally {
					window.getComputedStyle = style;
				}
				return reads;
			})()`);
			assert.deepEqual(reads, [1, 0], "once for a marked element, none for a control");
		});

		it("is, for a control of no box of its own or a part outside its control's box, the box of what was hit", async () => {
			// A link of `display: contents` around two spans; a link's badge outside it.
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await browser.evaluate(`(() => {
				const link = Object.assign(document.createElement("a"), { href: "#" });
				link.style.display = "contents";
				for (const left of [400, 500]) {
					const span = document.createElement("span");
					span.style.cssText = "position: fixed; z-index: 99999; top: 4px; width: 40px; height: 24px; left: " + left + "px";
					link.append(span);
				}
				document.body.append(link);
				const badged = Object.assign(document.createElement("a"), { href: "#" });
				badged.style.cssText = "position: fixed; z-index: 99999; left: 600px; top: 4px; width: 40px; height: 24px";
				const badge = document.createElement("span");
				badge.style.cssText = "position: absolute; left: 44px; top: 0; width: 10px; height: 10px";
				badged.append(badge);
				document.body.append(badged);
			})()`);
			const cases = [
				[410, { x: 400, y: 4, width: 40, height: 24 }],
				[470, null],
				[520, { x: 500, y: 4, width: 40, height: 24 }],
				[648, { x: 644, y: 4, width: 10, height: 10 }],
			] as const;
			for (const [x, box] of cases) {
				await app.move({ x, y: 8 });
				await app.answered(box === null ? "control === null" : isBox("control", box));
			}
		});
	});

	describe("a resting pointer", () => {
		/** A point of the titlebar area with no control under it, found as the app would not: by asking the page. */
		const emptyPoint = async (): Promise<Point> => {
			const found = await browser.evaluate<Point | null>(`(() => {
				for (let x = 100; x < 1200; x += 20) {
					const hit = document.elementFromPoint(x, 20);
					if (hit !== null && hit.closest("a[href], button, input, [role], [tabindex]") === null) return { x, y: 20 };
				}
				return null;
			})()`);
			assert.ok(found !== null, "an empty point in the bar");
			return found;
		};

		it("follows within frames whatever changes under a resting pointer, answering only a change", async () => {
			// An element added, a stylesheet switched on, the focus, a :hover, a
			// transition; none of them tells the page with a new pointer.
			await app.open(areas(DESKTOP.width));
			await app.ready();
			const at = { x: 420, y: 16 };
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
			await app.move(at);
			await app.answered("control === null");
			const box = isBox("control", { x: 400, y: 4, width: 50, height: 24 });
			// Added, then removed.
			await app.place(
				`Object.assign(document.createElement("button"), { id: "added" })`,
				"left: 400px; top: 4px; width: 50px; height: 24px",
			);
			await app.answered(box);
			await browser.evaluate(`document.getElementById("added").remove()`);
			await app.answered("control === null");
			// A stylesheet switched on: no element changes (Chord switches a plugin's new stylesheet on this way).
			await browser.evaluate(`(() => {
				const sheet = new CSSStyleSheet({ media: "not all" });
				sheet.replaceSync("#styled { display: block !important }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				window.__sheet = sheet;
				const b = Object.assign(document.createElement("button"), { id: "styled" });
				b.style.cssText = "display: none; position: fixed; z-index: 99999; left: 400px; top: 4px; width: 50px; height: 24px";
				document.body.append(b);
			})()`);
			await app.settled();
			const before = await app.answers();
			await browser.evaluate(`window.__sheet.media.mediaText = "all"`);
			await app.answered(box);
			await browser.evaluate(`window.__sheet.media.mediaText = "not all"`);
			await app.answered("control === null");
			await app.frames(5);
			assert.equal((await app.answers()) - before, 2, "one answer for each change, none for the frames after");
			// The focus elsewhere shows a button under the pointer (`:focus-within`).
			await browser.evaluate(`(() => {
				const bar = document.createElement("div");
				bar.id = "focusing";
				bar.style.cssText = "position: fixed; z-index: 99999; left: 300px; top: 4px; width: 200px; height: 24px; pointer-events: none";
				const field = document.createElement("input");
				field.style.cssText = "position: absolute; left: 0; width: 60px; pointer-events: auto";
				const clear = document.createElement("button");
				clear.style.cssText = "position: absolute; left: 100px; width: 50px; height: 24px; pointer-events: auto";
				bar.append(field, clear);
				const sheet = new CSSStyleSheet();
				sheet.replaceSync("#focusing:not(:focus-within) button { visibility: hidden }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				document.body.append(bar);
			})()`);
			await app.settled();
			await app.answered("control === null");
			await browser.evaluate(`document.querySelector("#focusing input").focus()`);
			await app.answered(box);
			await browser.evaluate(`document.getElementById("focusing").remove()`);
			await app.answered("control === null");
			// A :hover of the element under the pointer shows a button there.
			await browser.evaluate(`(() => {
				const toolbar = document.createElement("div");
				toolbar.id = "toolbar";
				toolbar.style.cssText = "position: fixed; z-index: 99999; left: 400px; top: 4px; width: 180px; height: 24px";
				const b = document.createElement("button");
				b.style.cssText = "width: 50px; height: 24px; padding: 0; border: 0";
				toolbar.append(b);
				const sheet = new CSSStyleSheet();
				sheet.replaceSync("#toolbar:not(:hover) button { visibility: hidden }");
				document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
				document.body.append(toolbar);
			})()`);
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x + 1, y: at.y });
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
			await app.answered(box);
			await browser.evaluate(`document.getElementById("toolbar").remove()`);
			await app.answered("control === null");
			// A transition brings a button under it.
			await app.place(
				`Object.assign(document.createElement("button"), { id: "sliding" })`,
				"left: 400px; top: 200px; width: 50px; height: 24px; transition: transform 300ms linear",
			);
			await app.settled();
			await browser.evaluate(`document.getElementById("sliding").style.transform = "translateY(-196px)"`);
			await app.answered(box);
		});

		it("costs one look a frame while the pointer is in the area, and none before it came or once it left", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await app.settled();
			// Text streaming and a resize with no pointer in the area.
			const idle = await browser.evaluate<{ points: number; frames: number }>(`(async () => {
				const points = window.__points;
				const frames = window.__frames;
				const below = document.createElement("p");
				document.body.append(below);
				for (let i = 0; i < 50; i++) {
					below.textContent = "streaming " + i;
					await new Promise((done) => setTimeout(done, 0));
				}
				dispatchEvent(new Event("resize"));
				await ${SETTLED};
				return { points: window.__points - points, frames: window.__frames - frames };
			})()`);
			assert.ok(idle.frames >= 2, `frames began meanwhile: ${JSON.stringify(idle)}`);
			assert.equal(idle.points, 0, "no look with no pointer in the area");
			const at = await emptyPoint();
			// Many moves before it rests: still one look a frame (not a loop per move).
			for (let i = 0; i < 10; i++) await app.move({ x: at.x, y: at.y + (i % 2) });
			await app.move(at);
			const resting = await browser.evaluate<{ points: number; frames: number }>(`(async () => {
				const points = window.__points;
				const frames = window.__frames;
				await new Promise((done) => {
					let left = 10;
					const frame = () => (--left === 0 ? done() : requestAnimationFrame(frame));
					requestAnimationFrame(frame);
				});
				return { points: window.__points - points, frames: window.__frames - frames };
			})()`);
			assert.ok(resting.frames >= 10, `frames began while it rests: ${JSON.stringify(resting)}`);
			assert.ok(
				resting.points >= resting.frames - 1 && resting.points <= resting.frames + 2,
				JSON.stringify(resting),
			);
			await app.move(null);
			const left = await browser.evaluate<{ points: number; frames: number }>(`(async () => {
				const points = window.__points;
				const frames = window.__frames;
				await ${SETTLED};
				return { points: window.__points - points, frames: window.__frames - frames };
			})()`);
			assert.ok(left.frames >= 2, `frames began once it left: ${JSON.stringify(left)}`);
			assert.equal(left.points, 0, "no look once the pointer left");
		});
	});
});
