// Switch from Deploy fix to Loose ends. Hold Locate at the gate or let the press finish before the click:
// the dock keeps its place whether the screen or the conversation arrives first.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, binaryCodec } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	owner,
	PHONE,
	SHOTS,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import {
	at,
	floodHeld,
	gatedFrames,
	gateFrames,
	heldFrames,
	PAINTED,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { eventually } from "../../../test/until.ts";

const title = "[data-title-bar-slot=title]";
const drawer = "[data-coding-drawer]";
const closed = `document.querySelector('[data-coding-drawer-kept]')?.hidden === true`;
const opening = "[data-coding-app] main output[data-coding-opening]";
const progress = "[data-transcript-loading][aria-busy=true][role=progressbar]";
// Stop only the placeholder's clock; the drawer, the page and the server keep theirs.
const pauseLoading = `document.head.appendChild(document.createElement('style')).textContent =
	'[data-transcript-loading] { animation-play-state: paused !important }'`;
const message = "[data-coding-session] [data-message]";
const row = (session: string) => `[data-coding-row='${session}']`;

describe("feedback before a session switch resolves", { skip: BROWSER_SKIP }, () => {
	it("dims the outgoing screen and highlights the pending row when the phone drawer reopens", async () => {
		await switching(PHONE, async ({ page, loose }) => {
			const b = page.browser;
			assert.match(await b.text(title), /Deploy fix/, "the kept session keeps its title");
			await touch(b, "[data-coding-rail-open]");
			await b.settled(drawer);
			await checkRow(b);
			await touch(b, row(loose));
			await b.wait(closed);
			assert.equal(await b.text(opening), "Opening Loose ends…");
			const held = await heldFrames(page);
			assert.equal(held.filter((f) => f.kind === "hold" && f.contract === "pi.things.locate").length, 1);
		});
	});

	it("returns session commands to the drawer button after a touch switch (phone)", async () => {
		await switching(PHONE, async ({ page, loose }) => {
			const b = page.browser;
			const focused = `document.activeElement.matches('[data-coding-rail-open]')`;
			const modifiers = (await b.evaluate<boolean>("/Mac|iPhone|iPad/.test(navigator.platform)")) ? 4 : 2;
			const session = ["Pin session", "Rename session", "Archive session", "Browse files", "Open terminal"];
			const commands = async () => {
				assert.ok(await b.evaluate(focused), "the drawer returned focus to its button");
				for (const type of ["keyDown", "keyUp"])
					await b.call("Input.dispatchKeyEvent", {
						type,
						key: "k",
						code: "KeyK",
						windowsVirtualKeyCode: 75,
						modifiers,
					});
				await b.wait(`document.querySelector('[data-command-row="Open settings"]')`);
				await b.settled("[data-command-menu]");
				const rows = await b.evaluate<string[]>(
					`Array.from(document.querySelectorAll('[data-command-row]'), r => r.dataset.commandRow)`,
				);
				await b.escape();
				await b.wait(`!document.querySelector('[data-command-menu]')`);
				return session.filter((command) => rows.includes(command));
			};
			assert.deepEqual(await commands(), [], "not the outgoing session's commands");
			await releaseFrames(page);
			await b.wait(`document.querySelector("[data-coding-session='${loose}'] [data-transcript]")`);
			assert.deepEqual(await commands(), session, "the new session's commands without moving focus");
		});
	});

	it("announces the full German destination without showing any hint (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const b = w.page.browser;
			await b.call("Page.addScriptToEvaluateOnNewDocument", {
				source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de"] })',
			});
			const name = "Offene Aufgaben ".repeat(7).trim();
			await w.store((s, ctx) => s.renameWorkspace({ workspace: w.loose, name }, ctx));
			await start(w, PHONE);
			await touch(b, row(w.loose));
			await gatedFrames(w.page);
			await b.wait(closed);
			const status = `Wird geöffnet: ${name}…`;
			await checkWait(b, status);
			// SAFETY: Browser.call returns untyped CDP results. getFullAXTree returns AXNodes; only the
			// string roles, names and parent links defined on those nodes are read here.
			const { nodes } = (await b.call("Accessibility.getFullAXTree")) as {
				nodes: { nodeId: string; parentId?: string; role?: { value: string }; name?: { value: string } }[];
			};
			const text = nodes.find((node) => node.role?.value === "StaticText" && node.name?.value === status);
			assert.ok(text && nodes.some((node) => node.nodeId === text.parentId && node.role?.value === "status"));
			await touch(b, "[data-coding-rail-open]");
			await b.settled(drawer);
			await checkRow(b, name);
		} finally {
			await releaseFrames(w.page);
			await w.close();
		}
	});

	it("distinguishes the pending row from the displayed selection (desktop)", async () => {
		await switching(DESKTOP, async ({ page, store, loose }) => {
			const b = page.browser;
			// Move off the link: the click alone leaves its ordinary hover fill behind.
			await b.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
			await checkRow(b);
			const name = "Loose ends ".repeat(12).trim();
			await store((s, ctx) => s.renameWorkspace({ workspace: loose, name }, ctx));
			await b.wait(`document.querySelector('${opening}').textContent === 'Opening ${name}…'`);
			await checkRow(b, name);
		});
	});

	it("keeps the previous draft but takes no input for it, and Back restores it before the answer (phone)", async () => {
		await switching(PHONE, async (w) => {
			const b = w.page.browser;
			await b.evaluate(`document.querySelector('${message}').focus()`);
			assert.equal(await b.evaluate(`document.activeElement.matches('${message}')`), false);
			await b.back();
			await at(w.page, w.at([w.pi, w.p3, w.deployFix]));
			await b.wait(`!document.querySelector('${opening}').textContent`);
			assert.equal(await b.evaluate(`window.field === document.querySelector('${message}')`), true);
			await b.evaluate(`window.field.focus()`);
			assert.equal(await b.evaluate(`document.activeElement === window.field`), true);
			assert.match(await b.text(message), /draft for Deploy fix/);
			await b.forward();
			await b.wait(`document.querySelector('${opening}').textContent === 'Opening Loose ends…'`);
		});
	});

	it("preloads on a press but never announces a cancelled touch (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const b = w.page.browser;
			await start(w, PHONE);
			await touch(b, row(w.loose), "touchCancel");
			await gatedFrames(w.page);
			await b.evaluate(PAINTED);
			assert.ok(await b.evaluate(`!!document.querySelector('${drawer}')`));
			assert.equal(await b.text(opening), "");
			assert.ok(await b.evaluate(`!document.querySelector('[data-coding-row] [aria-busy=true]')`));
			await at(w.page, w.at([w.pi, w.p3, w.deployFix]));
		} finally {
			await releaseFrames(w.page);
			await w.close();
		}
	});

	it("lets the pressed session's agent go on release outside, cancellation, drag or window blur", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/held-flood"]);
		const { page, loose } = w;
		const b = page.browser;
		try {
			await start(w, DESKTOP);
			await releaseFrames(page);
			await b.wait(`document.documentElement.dataset.heldFlood === "0"`);
			const link = `document.querySelector("${row(loose)}")`;
			const press = `new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerId: 7 })`;
			let floods = 0;
			for (const end of [
				`document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7 }))`,
				`${link}.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 7 }))`,
				`${link}.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() }))`,
				`window.dispatchEvent(new Event('blur'))`,
			]) {
				const startAt = (await sentFrames(page)).length;
				await b.evaluate(`${link}.dispatchEvent(${press})`);
				const agent = await eventually(
					async () =>
						(await sentFrames(page))
							.slice(startAt)
							.find((f) => f.kind === "hold" && f.contract === "pi.sessions.agent" && f.params.includes(loose)),
					(f) => f !== undefined,
				);
				assert.ok(agent?.kind === "hold");
				await b.evaluate(end);
				// Evict lingering holds. A still-mounted press would pin the agent past the flood.
				await floodHeld(page);
				await b.wait(`document.documentElement.dataset.heldFlood === "${++floods}"`);
				const sent = await sentFrames(page);
				assert.ok(
					sent.some((f) => f.kind === "release" && f.id === agent.id),
					end,
				);
				assert.ok(
					!sent.some(
						(f) => f.kind === "hold" && f.contract === "pi.sessions.presence" && f.params.includes(loose),
					),
				);
			}
			await at(page, w.at([w.pi, w.p3, w.deployFix]));
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("keeps the previous session after Locate until the immediate click has both answer and field", async () => {
		// Keep the worker that wrote the answer running: this exercises reply order, not a cold worker start.
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-answer"], [], [], 5 * 60_000);
		const { page, loose } = w;
		const b = page.browser;
		try {
			const text = "Only in Loose ends.";
			await page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session: loose })).answer({ text }, ctx),
				BACKGROUND_CONTEXT,
			);
			await afterLocate(w);
			await checkRow(b);
			assert.ok(await b.evaluate(`!!document.querySelector("${row(w.deployFix)}[data-active]")`));
			// Let the conversation through but not the agent, looked up once its list answers.
			await b.evaluate(`(() => {
				window.first = new Promise(done => {
					const watch = new MutationObserver(() => {
						const next = document.querySelector("[data-coding-session='${loose}']");
						if (!next) return;
						watch.disconnect();
						done({ answer: next.querySelector('[data-transcript]')?.innerText.includes('${text}') ?? false,
							field: next.querySelector('[data-message]')?.isContentEditable ?? false });
					});
					watch.observe(document.body, { childList: true, subtree: true });
				});
				window.releaseGate();
				window.gate.match = "pi.sessions.agent";
			})()`);
			await gatedFrames(page);
			await checkWait(b, "Opening Loose ends…");
			assert.ok(
				!(await sentHolds(page)).some((f) => f.contract === "pi.sessions.presence" && f.params.includes(loose)),
			);
			await releaseFrames(page);
			await b.wait(`document.querySelector("[data-coding-session='${loose}'] [data-message]")`);
			assert.deepEqual(await b.evaluate("window.first"), { answer: true, field: true });
			assert.equal(await b.text(opening), "");
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	it("reselecting the drawn session after Locate never enters the superseded session", async () => {
		const w = await codingWorld(DESKTOP);
		const { page, loose } = w;
		const b = page.browser;
		try {
			await afterLocate(w);
			await b.click(row(w.deployFix));
			await at(page, w.at([w.pi, w.p3, w.deployFix]));
			await releaseFrames(page);
			await b.call("Emulation.setVirtualTimePolicy", { policy: "advance", budget: 250 });
			await b.wait(`!document.querySelector('${opening}').textContent`);
			assert.ok(
				await b.evaluate(
					`window.field === document.querySelector('${message}') && !window.field.closest('[inert]')`,
				),
			);
			assert.match(await b.text(message), /draft for Deploy fix/);
			assert.ok(
				!(await sentHolds(page)).some((f) => f.contract === "pi.sessions.presence" && f.params.includes(loose)),
			);
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	it("shows available rows at the deadline even when only the agent is outstanding", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/transcript-answer"]);
		const { page, loose } = w;
		const b = page.browser;
		try {
			const text = "Ready before the agent.";
			await page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session: loose })).answer({ text }, ctx),
				BACKGROUND_CONTEXT,
			);
			await start(w, DESKTOP);
			const click = await pressLoose(w);
			await admitPress(w, "except-agent");
			// Locate already answered on the press. The click must still wait on the field, but never indefinitely.
			await b.call("Emulation.setVirtualTimePolicy", { policy: "pause" });
			await b.call("Input.dispatchMouseEvent", { ...click, type: "mouseReleased" });
			await at(page, w.at([w.pi, loose]));
			await checkWait(b, "Opening Loose ends…");
			await b.call("Emulation.setVirtualTimePolicy", { policy: "advance", budget: 201 });
			await b.wait(`document.querySelector("[data-coding-session='${loose}'] [data-transcript]")`);
			assert.match(await b.text("[data-transcript]"), /Ready before the agent/);
			assert.equal(await b.text(opening), "");
			assert.ok(await b.evaluate(`!!document.querySelector('[data-composer-placeholder][inert]')`));
			assert.ok(await b.evaluate(`!document.querySelector('${progress}, [data-message]')`));
			await releaseFrames(page);
			await b.wait(`document.querySelector('[data-message]')`);
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	it("cancels a press cleanly while only the shared provider's models are ready", async () => {
		const w = await codingWorld(DESKTOP);
		const { page, loose } = w;
		const b = page.browser;
		try {
			const by = await owner(page.server, BACKGROUND_CONTEXT);
			await testModelProvider(page.server, { workspace: w.pi, by }, BACKGROUND_CONTEXT);
			const provider = await testModelProvider(
				page.server,
				{ workspace: loose, by, name: "Destination" },
				BACKGROUND_CONTEXT,
			);
			await start(w, DESKTOP);
			await b.wait(`document.querySelector('[data-composer-state-action]')`);
			await gateFrames(page, "pi.providers.model-provider-models");
			await pressLoose(w);
			await gatedFrames(page);
			const [rows] = await heldFrames(page);
			assert.ok(rows?.kind === "hold" && rows.params.includes(provider));
			await b.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: 1, y: 1, button: "left", clickCount: 1 });
			await b.evaluate(PAINTED);
			await at(page, w.at([w.pi, w.p3, w.deployFix]));
			assert.deepEqual(b.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	it("shows the field before the deadline even with the destination provider's models outstanding", async () => {
		const w = await codingWorld(DESKTOP);
		const { page, loose } = w;
		const b = page.browser;
		try {
			const by = await owner(page.server, BACKGROUND_CONTEXT);
			await start(w, DESKTOP);
			const click = await pressLoose(w);
			await admitPress(w);
			// A provider joins during the press, after the field's own reads have all answered.
			await gateFrames(page, "pi.providers.model-provider-models");
			const provider = await testModelProvider(page.server, { workspace: loose, by }, BACKGROUND_CONTEXT);
			await gatedFrames(page);
			const [rows] = await heldFrames(page);
			assert.ok(rows?.kind === "hold" && rows.params.includes(provider));
			await b.call("Emulation.setVirtualTimePolicy", { policy: "pause" });
			await b.call("Input.dispatchMouseEvent", { ...click, type: "mouseReleased" });
			await b.wait(`document.querySelector("[data-coding-session='${loose}'] [data-message]")?.isContentEditable`);
			assert.equal(await b.text("[data-composer-state]"), "");
			await releaseFrames(page);
			await b.wait(`document.querySelector('[data-composer-state-action]')`);
			assert.equal(await b.text("[data-composer-state-action]"), "Choose model");
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	for (const input of ["Enter", "touch", "press with a different provider"]) {
		it(`opens with the provider's warning and picker on ${input}`, async () => {
			const viewport = input === "touch" ? PHONE : DESKTOP;
			const w = await codingWorld(viewport);
			const { page, loose } = w;
			const b = page.browser;
			try {
				const by = await owner(page.server, BACKGROUND_CONTEXT);
				const different = input === "press with a different provider";
				await testModelProvider(page.server, { workspace: different ? w.p3 : w.pi, by }, BACKGROUND_CONTEXT);
				const provider = different
					? await testModelProvider(page.server, { workspace: loose, by, name: "Destination" }, BACKGROUND_CONTEXT)
					: undefined;
				await start(w, viewport);
				await b.wait(`document.querySelector('[data-composer-state-action]')`);
				await b.evaluate(`(() => {
					window.first = new Promise(done => {
						const watch = new MutationObserver(() => {
							const dock = document.querySelector("[data-coding-session='${loose}'] [data-main-foot]");
							// A deadline placeholder is not the field. Measure the first actual composer.
							if (!dock?.querySelector('[data-message]')) return;
							watch.disconnect();
							const read = () => ({
								height: Math.round(dock.getBoundingClientRect().height),
								warning: dock.querySelector('[data-composer-state]')?.textContent.includes('No model is chosen'),
								action: dock.querySelector('[data-composer-state-action]')?.textContent,
								picker: dock.querySelector('[data-composer-footer] [data-providers-model-trigger]')?.checkVisibility()
							});
							const mount = read();
							requestAnimationFrame(() => done([mount, read()]));
						});
						watch.observe(document.body, { childList: true, subtree: true });
					});
				})()`);
				if (provider !== undefined) {
					const click = await pressLoose(w);
					await admitPress(w, "all", provider);
					await gateFrames(page, "");
					await b.call("Input.dispatchMouseEvent", { ...click, type: "mouseReleased" });
				} else {
					if (input === "Enter") {
						// Neither focus nor a modified click should start a switch here.
						await b.evaluate(`(() => {
							const link = document.querySelector("${row(loose)}");
							link.focus();
							document.addEventListener('click', e => e.preventDefault(), { once: true });
							link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
						})()`);
						await b.evaluate(PAINTED);
						assert.deepEqual(await heldFrames(page), []);
						await b.enter();
					} else await touch(b, row(loose));
					await gatedFrames(page);
					const held = (await heldFrames(page)).filter((f) => f.kind === "hold");
					const models = held.find(
						(f) => f.contract === "pi.providers.session-models" && f.params.includes(loose),
					);
					assert.ok(models, "the model list starts alongside Locate");
					assert.ok(
						held.some(
							(f) =>
								f.contract === "pi.things.things-list" &&
								f.params.includes("pi.sessions.agent") &&
								f.params.includes(loose),
						),
						"the agent list starts alongside Locate",
					);
					// The field cannot appear until the agent answers. Let the model list bind first.
					await recordReplies(b);
					await b.evaluate('window.releaseGate(); window.gate.match = "pi.sessions.agent"');
					await waitForReplies(b, new Set([models.id]));
					await releaseFrames(page);
				}
				const first = await b.evaluate("window.first");
				await releaseFrames(page);
				await b.wait(`document.querySelector('[data-coding-here="0"][data-coding-here-granted="0"]')`);
				await b.wait(`document.querySelector('[data-composer-state-action]')`);
				const final = {
					height: Math.round((await b.box("[data-main-foot]")).height),
					warning: true,
					action: "Choose model",
					picker: true,
				};
				assert.deepEqual(first, [final, final]);
				const holds = await sentHolds(page);
				assert.equal(
					holds.filter(
						(f) =>
							f.contract === "pi.things.things-list" &&
							f.params.includes(loose) &&
							f.params.includes("pi.sessions.agent"),
					).length,
					1,
					"the field reuses the activated session's agent list",
				);
				assert.equal(
					holds.filter((f) => f.contract === "pi.providers.session-models" && f.params.includes(loose)).length,
					1,
				);
				assert.equal(
					holds.filter((f) => f.contract === "pi.providers.model-provider-models").length,
					different ? 2 : 1,
				);
				assert.deepEqual(b.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await releaseFrames(page);
				await w.close();
			}
		});
	}

	it("shows the answer, writable field, warning, picker and Share from the first switch after reload", async () => {
		const w = await codingWorld(DESKTOP, "dark", "owner", ["test/plugins/transcript-answer"]);
		const { page, loose } = w;
		const b = page.browser;
		try {
			// The same provider in both sessions: its models are already on the page.
			await testModelProvider(
				page.server,
				{ workspace: w.pi, by: await owner(page.server, BACKGROUND_CONTEXT) },
				BACKGROUND_CONTEXT,
			);
			const text = "Only in Loose ends.";
			await page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session: loose })).answer({ text }, ctx),
				BACKGROUND_CONTEXT,
			);
			await start(w, DESKTOP);
			await b.wait(`document.querySelector('[data-composer-state-action]')`);
			const click = await pressLoose(w);
			const pressed = await admitPress(w);
			// Nothing asked for after the click can rescue the first paint.
			await gateFrames(page, "");
			await b.evaluate(`(() => {
				window.missing = new Set();
				window.statusWatch = new MutationObserver(() => window.missing.add('unexpected opening status'));
				window.statusWatch.observe(document.querySelector('${opening}'), { childList: true, subtree: true, characterData: true });
				const check = session => {
					if (!session.querySelector('[data-transcript]')?.innerText.includes('${text}')) window.missing.add('answer');
					const dock = session.querySelector('[data-main-foot]');
					for (const selector of ['[data-message]', '[data-composer-state-action]',
						'[data-composer-footer] [data-providers-model-trigger]', '[data-coding-here-share]']) {
						const control = dock?.querySelector(selector);
						if (!control?.checkVisibility({visibilityProperty: true, opacityProperty: true}) ||
							control.closest('[inert], :disabled, [aria-disabled=true]') ||
							(selector === '[data-message]' && !control.isContentEditable)) window.missing.add(selector);
					}
				};
				window.watch = new MutationObserver(() => {
					const session = document.querySelector("[data-coding-session='${loose}']");
					if (!session) return;
					check(session);
					window.firstFrame ??= new Promise(done => requestAnimationFrame(() => { check(session); done(); }));
				});
				window.watch.observe(document.body, { childList: true, subtree: true });
			})()`);
			await b.call("Input.dispatchMouseEvent", { ...click, type: "mouseReleased" });
			await b.wait("!!window.firstFrame");
			await b.evaluate("window.firstFrame");
			await b.screenshot(join(SHOTS, "session-switch-pressed.png"));
			assert.deepEqual(
				await b.evaluate("(window.watch.disconnect(), window.statusWatch.disconnect(), [...window.missing])"),
				[],
				"nothing missing from the first mount",
			);
			assert.match(await b.text("[data-composer-state]"), /No model is chosen/);
			assert.equal(await b.text("[data-composer-state-action]"), "Choose model");
			assert.equal(
				await b.evaluate(`document.querySelector('[data-coding-here-share]').ariaLabel`),
				"Invite people to this session",
			);
			assert.ok(
				await b.evaluate(
					`document.querySelector('[data-coding-here-share]').matches('[data-coding-here=""]:not([data-coding-here-granted])')`,
				),
				"no counts before either list answers",
			);
			await releaseFrames(page);
			await b.wait(`document.querySelector('[data-coding-here="0"][data-coding-here-granted="0"]')`);
			await b.settled("[data-message]");
			const completed = await sentHolds(page);
			for (const { contract, params } of pressed) {
				assert.equal(completed.filter((f) => f.contract === contract && f.params === params).length, 1, contract);
			}
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await releaseFrames(page);
			await w.close();
		}
	});

	for (const viewport of [
		{ ...DESKTOP, height: 1100 },
		{ ...PHONE, height: 568 },
	]) {
		const look = viewport.phone ? "short phone, reduced motion" : "tall desktop";
		it(`waits before showing the skeleton on an initial open (${look})`, async () => {
			const w = await codingWorld(viewport);
			const { page } = w;
			const b = page.browser;
			try {
				if (viewport.phone) {
					await b.call("Emulation.setEmulatedMedia", {
						features: [{ name: "prefers-reduced-motion", value: "reduce" }],
					});
				}
				await recordFrames(page);
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `window.gate.match = "pi.sessions.agent-conversation";
						document.addEventListener('DOMContentLoaded', () => { ${pauseLoading} });`,
				});
				await page.open(w.at([w.pi, w.loose]));
				await gatedFrames(page);
				// On first open the plugin's stylesheet can arrive after the progress bar itself.
				await b.wait(`document.querySelector('${progress}')?.getAnimations().length`);
				assert.deepEqual(
					await b.evaluate(`(() => {
					const bar = document.querySelector('${progress}');
					const [clock] = bar.getAnimations();
					const at = time => {
						clock.currentTime = time;
						return getComputedStyle(bar).opacity;
					};
					const initial = at(0);
					const fast = at(199);
					const mid = at(300);
					const slow = at(400);
					return { initial, fast, slow, fade: mid > 0 && mid < 1 };
				})()`),
					{ initial: "0", fast: "0", slow: "1", fade: !viewport.phone },
				);
				await releaseFrames(page);
				await b.wait(`document.querySelector('[data-transcript]')`);
				assert.deepEqual(b.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await releaseFrames(page);
				await w.close();
			}
		});

		it(`keeps the dock and shows the skeleton above it only for slow loads (${look})`, async () => {
			await switching(viewport, async (w) => {
				const { page } = w;
				const b = page.browser;
				if (viewport.phone) {
					await b.call("Emulation.setEmulatedMedia", {
						features: [{ name: "prefers-reduced-motion", value: "reduce" }],
					});
				}
				await b.evaluate(pauseLoading);
				// Watch from the destination's first commit, including the interval before Share arrives.
				await b.evaluate(`(() => {
					let height;
					window.bars = new Set();
					window.gap = false;
					window.watch = new MutationObserver(() => {
						const session = document.querySelector("[data-coding-session='${w.loose}']");
						if (!session) return;
						const bar = session.querySelector('${progress}');
						if (bar) window.bars.add(bar);
						const dock = session.querySelector('[data-main-foot]');
						if (dock?.querySelector('[data-message]')) return;
						if (!dock?.querySelector('[data-composer-placeholder]')) window.gap = true;
						else {
							height ??= dock.clientHeight;
							if (dock.clientHeight < height) window.gap = true;
						}
					});
					window.watch.observe(document.body, { childList: true, subtree: true });
				})()`);
				// Let Locate through, not the conversation.
				await releaseFrames(page, 1);
				await at(page, w.at([w.pi, w.loose]));
				await b.wait(`document.querySelector('${progress}')`);
				if (viewport.phone) {
					// In landscape just 22px remain above the dock, less than the usual 24px bottom gap.
					await b.size({ ...viewport, width: 568, height: 320 });
					const visible = await b.evaluate(`(async () => {
						const bar = document.querySelector('${progress}');
						const [clock] = bar.getAnimations();
						if (clock) clock.currentTime = 200;
						await ${PAINTED};
						const box = bar.getBoundingClientRect();
						const last = bar.lastElementChild.querySelector('[inert]:last-child :empty');
						const line = last.getBoundingClientRect();
						const shown = last.checkVisibility({opacityProperty: true}) && line.height > 0 &&
							line.top >= box.top && line.bottom <= box.bottom;
						if (clock) clock.currentTime = 0;
						return shown;
					})()`);
					assert.ok(visible, "the last skeleton bar fits above the dock in landscape");
					await b.size(viewport);
					await b.evaluate(PAINTED);
				}
				const sample = await b.evaluate(`(() => {
					const bar = document.querySelector('${progress}');
					const dock = document.querySelector('[data-main-foot]');
					const [clock] = bar.getAnimations();
					const at = time => {
						if (clock) clock.currentTime = time;
						return getComputedStyle(bar).opacity;
					};
					const box = bar.getBoundingClientRect();
					// The 200 ms delay is spent on the outgoing screen. Only the fade remains.
					const delay = getComputedStyle(bar).animationDelay;
					const initial = at(0);
					const mid = at(100);
					const slow = at(200);
					if (${viewport.phone}) at(0);
					const field = dock.querySelector('[data-composer-placeholder]');
					const prompts = Array.from(bar.querySelectorAll('[data-align=end]'), row =>
						row.firstElementChild.getBoundingClientRect());
					const end = bar.lastElementChild.getBoundingClientRect();
					return {
						delay, initial, slow, fade: mid > 0 && mid < 1, label: bar.getAttribute('aria-label'),
						still: !${viewport.phone} || bar.getAnimations({subtree: true}).every(a => a === clock),
						stable: box.height > 0 && box.height === bar.getBoundingClientRect().height,
						quiet: !!field?.matches('[inert][aria-hidden=true]:empty') && !dock.querySelector('[data-message]'),
						// The last row ends a flow gap (24px) and the pane gap (8px) before the dock.
						fills: box.top >= 0 && dock.getBoundingClientRect().top - end.bottom === 32,
						clipped: prompts[0].top < box.top && getComputedStyle(bar).overflowY !== 'visible',
						varied: prompts[0].width < prompts[2].width && prompts[2].width < prompts[1].width,
						aligned: prompts.every(prompt => prompt.right === end.right),
					};
				})()`);
				assert.deepEqual(sample, {
					delay: "0s",
					initial: viewport.phone ? "1" : "0",
					slow: "1",
					fade: !viewport.phone,
					label: "Loading the conversation",
					still: true,
					stable: true,
					quiet: true,
					fills: true,
					clipped: viewport.phone,
					varied: true,
					aligned: true,
				});
				const reserved = await b.box("[data-composer-placeholder]");
				await releaseFrames(page);
				await b.wait(`document.querySelector('[data-transcript] [data-row-key]')`);
				await b.settled("[data-composer-field]");
				assert.deepEqual(await b.box("[data-composer-field]"), reserved, "field replaces its outline in place");
				assert.equal(
					await b.evaluate(`!!document.querySelector('[data-composer-placeholder], ${progress}')`),
					false,
				);
				assert.equal(
					await b.evaluate(`(window.watch.disconnect(), window.bars.size)`),
					1,
					"one wait across hold and first view",
				);
				assert.equal(await b.evaluate("window.gap"), false, "never dropped the composer space");
			});
		});
	}
});

async function checkWait(b: Browser, status: string) {
	assert.equal(await b.text(opening), status);
	assert.deepEqual(
		await b.evaluate(`(() => {
		const output = document.querySelector('${opening}');
		const screen = window.field.closest('[inert][aria-busy=true]');
		return {
			opacity: getComputedStyle(screen).opacity,
			clipped: getComputedStyle(output).clipPath === 'inset(50%)',
			outside: !output.closest('[inert], [aria-hidden=true]')
		};
	})()`),
		{ opacity: "0.5", clipped: true, outside: true },
	);
}

async function checkRow(b: Browser, name = "Loose ends") {
	const rows = await b.evaluate(`(() => {
		const selected = document.querySelector('[data-coding-row][data-active]');
		const active = getComputedStyle(selected.parentElement).backgroundColor;
		return Array.from(document.querySelectorAll('[data-coding-row]:has([aria-busy=true])'), row => {
			const line = getComputedStyle(row.parentElement);
			return {
				text: row.innerText,
				visible: row.checkVisibility() && line.opacity === '1',
				filled: line.backgroundColor !== 'rgba(0, 0, 0, 0)' && line.backgroundColor !== active,
				selected: row.matches('[aria-current], [data-active]')
			};
		});
	})()`);
	assert.deepEqual(rows, [{ text: name, visible: true, filled: true, selected: false }]);
}

/** Pause the page's clock, not the link. Admit only Locate and inspect the wait at the full address. */
async function afterLocate(w: CodingWorld) {
	const { page, loose } = w;
	const b = page.browser;
	await start(w, DESKTOP);
	await b.call("Emulation.setVirtualTimePolicy", { policy: "pause" });
	await b.click(row(loose));
	await gatedFrames(page);
	await releaseFrames(page, 1);
	await at(page, w.at([w.pi, loose]));
	await checkWait(b, "Opening Loose ends…");
}

/** Hold the mouse down on the destination until the test releases it. */
async function pressLoose({ page, loose }: CodingWorld) {
	const b = page.browser;
	const { x, y, width, height } = await b.box(row(loose));
	const click = { x: x + width / 2, y: y + height / 2, button: "left", clickCount: 1 };
	await b.call("Input.dispatchMouseEvent", { ...click, type: "mousePressed", buttons: 1 });
	return click;
}

/** Wait for the press's holds to bind, optionally leaving just the agent behind the gate. */
async function admitPress({ page, loose }: CodingWorld, admit: "all" | "except-agent" = "all", provider?: string) {
	const b = page.browser;
	await gatedFrames(page);
	await recordReplies(b);
	if (admit === "all") await releaseFrames(page);
	else await b.evaluate('window.releaseGate(); window.gate.match = "pi.sessions.agent"');
	const holds = await eventually(
		async () =>
			[...(await sentHolds(page)), ...(await heldFrames(page)).filter((f) => f.kind === "hold")].filter((f) =>
				f.params.includes(loose),
			),
		(frames) => frames.some((f) => f.contract === "pi.sessions.agent"),
	);
	assert.deepEqual(
		holds.map((f) => f.contract).sort(),
		[
			"pi.providers.session-models",
			"pi.sessions.agent",
			"pi.sessions.agent-conversation",
			"pi.sessions.conversation-choice",
			"pi.things.locate",
			"pi.things.things-list",
			"pi.things.workspace",
		],
		"only the pressed session's first reads, never presence",
	);
	const pending = new Set(holds.filter((f) => admit === "all" || f.contract !== "pi.sessions.agent").map((f) => f.id));
	if (provider !== undefined) {
		const rows = await eventually(
			async () =>
				(await sentHolds(page)).find(
					(f) => f.contract === "pi.providers.model-provider-models" && f.params.includes(provider),
				),
			(hold) => hold !== undefined,
		);
		assert.ok(rows);
		pending.add(rows.id);
	}
	await waitForReplies(b, pending);
	return holds;
}

async function recordReplies(b: Browser) {
	await b.evaluate(`(() => {
		window.replies = [];
		const socket = window.gate.held[0][0];
		const receive = e => window.replies.push(Array.from(new Uint8Array(e.data)));
		socket.addEventListener('message', receive);
		window.stopRecording = () => socket.removeEventListener('message', receive);
	})()`);
}

async function waitForReplies(b: Browser, pending: Set<number>) {
	while (pending.size > 0) {
		await b.wait("window.replies.length");
		const reply = binaryCodec.decode(new Uint8Array(await b.evaluate<number[]>("window.replies.shift()")));
		if (reply.kind === "bound") for (const { hold } of reply.holds) pending.delete(hold);
	}
	await b.evaluate("window.stopRecording()");
}

async function touch(b: Browser, selector: string, end: "touchEnd" | "touchCancel" = "touchEnd") {
	await b.settled(selector);
	const box = await b.box(selector);
	const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
	await b.call("Input.dispatchTouchEvent", { type: end, touchPoints: [] });
}

async function start(w: CodingWorld, viewport: Viewport) {
	const { page } = w;
	const b = page.browser;
	await recordFrames(page);
	await page.open(w.at([w.pi, w.p3, w.deployFix]));
	await b.wait(`document.querySelector("[data-coding-session='${w.deployFix}'] [data-transcript]")`);
	await b.settled(message);
	await b.evaluate(`(window.field = document.querySelector('${message}')).focus()`);
	await b.call("Input.insertText", { text: "draft for Deploy fix" });
	if (viewport.phone) {
		await b.wait(`document.querySelector('${title}')?.innerText.includes('Deploy fix')`);
		await touch(b, "[data-coding-rail-open]");
		await b.settled(drawer);
	}
	await b.wait(`document.querySelector("${row(w.deployFix)}[data-active]")`);
	await b.settled(row(w.loose));
	await gateFrames(page, "pi.things.locate");
}

/** Sample while the request is held; always verify the same pick completes. */
async function switching(viewport: Viewport, sample: (world: CodingWorld) => Promise<void>) {
	const w = await codingWorld(viewport);
	const { page } = w;
	const b = page.browser;
	const target = row(w.loose);
	const source = row(w.deployFix);
	try {
		await start(w, viewport);
		try {
			if (viewport.phone) await touch(b, target);
			else await b.click(target);
			await gatedFrames(page);
			const [request] = await heldFrames(page);
			assert.ok(
				request?.kind === "hold" && request.contract === "pi.things.locate" && request.params.includes(w.loose),
			);
			await at(page, `/at/w/${w.loose}?from=pi.coding.app`);
			if (viewport.phone) await b.wait(closed);
			else await b.settled(source);
			assert.ok(
				await b.evaluate(`!!document.querySelector("${source}[data-active]")`),
				"the displayed selection stays",
			);
			assert.ok(
				await b.evaluate(`!document.querySelector("[data-coding-session='${w.loose}']")`),
				"no speculative session",
			);
			await checkWait(b, "Opening Loose ends…");
			await sample(w);
		} finally {
			await releaseFrames(page);
		}
		await at(page, w.at([w.pi, w.loose]));
		await b.wait(`document.querySelector("[data-coding-session='${w.loose}'] [data-transcript]")`);
		assert.ok(await b.evaluate(`!!document.querySelector("${target}[data-active]")`), "selection moved");
		assert.ok(await b.evaluate(`!document.querySelector("${target} [aria-busy=true]")`), "pending row cleared");
		assert.equal(
			await b.evaluate(`getComputedStyle(document.querySelector("${target}").parentElement).opacity`),
			"1",
		);
		assert.equal(await b.text(opening), "");
		assert.equal(
			await b.evaluate(`!!document.querySelector('[data-coding-app] main [inert][aria-busy=true]')`),
			false,
		);
		if (viewport.phone) assert.equal((await b.text(title)).trim(), "Loose ends");
		assert.deepEqual(b.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await w.close();
	}
}
