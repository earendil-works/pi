// The page host in a browser (`page-view.ts`, `page-view.tsx`, `path-rows.ts`, `app-order.ts`, `hosted-view.tsx`), on
// the test app (`test/plugins/test-app/`): an address naming another path than the target's real one (a missing
// ancestor, an extra one, a bare id) is "Not available", naming nothing, for a member and a guest alike; the app a
// place opens with draws for a member and for a guest whose root is inert, with its `AppProps` (root, path with inert
// rows, focus); the deepest place's app draws; `?app=` of the global app on the same path; `?view=` means no app, an
// asked view not offered replaced by the order's; what draws is written into an address lacking it in place (no Back
// step), the piece kept; the app's start has no focus; the app's piece after `-` steps with Back; the Settings face's
// stray piece and choice are replaced away; a thing whose kind and interface have no view (the chrome's fixture tag, as
// a session's agent thing) opens in its Settings face, by its address and from its workspace's Settings, written in
// place, Back as for any page, at the phone's and the desktop's width, light and dark; home: `/` pinned in place to the
// first app by plugin name, the install's default over it and the address's app over that, a stale `?app=` replaced and
// the piece kept, an app named at home with no root, at the phone's and the desktop's width, light and dark; the tabs
// host keeps the focused tab's piece in the address and the others' in storage, a reload restoring them; a thing's link
// naming its view shows nothing of it to a reader not let in (Not available) and the view to one who is, and a stale
// view id is replaced keeping the piece the confirmed view accepts; a path `Locate` rejects lets go of the address's
// own objects (the held-flood probe, `test/plugins/held-flood/`, shows them lingering); a target turning unreadable
// while shown goes up to its parent in the app it was drawn in, in place, and so does its Settings face's entry when
// Back reaches it. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	PHONE,
	SHOTS,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { at, floodHeld, pathTo, recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { WITHOUT_APPS } from "../../../test/support.ts";
import { paging, personOf } from "../../../test/test-app-page.ts";

/** Waits until the shown app's `data-` attribute `name` is `value`. */
function app(page: OpenedPage, name: string, value: string): Promise<void> {
	return page.browser.wait(`document.querySelector("[data-app]")?.dataset.${name} === ${JSON.stringify(value)}`);
}

/** Waits until the page shows "Not available". */
function notAvailable(page: OpenedPage): Promise<void> {
	return page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
}

/**
 * Waits until the Settings face of a `of` ("thing" or "workspace") has rendered its first list of rows and is drawn (a
 * thing's face stays hidden while its parts load: `data-drawing`), then asserts that it is visible: a Settings face
 * drawn hidden (a blank page) fails here, not in a wait.
 */
async function settingsOf(page: OpenedPage, of: "thing" | "workspace"): Promise<void> {
	const rows = `document.querySelector(${JSON.stringify(`[data-things-settings="${of}"] ul`)})`;
	await page.browser.wait(`${rows} !== null && ${rows}.closest("[data-drawing]") === null`);
	assert.equal(
		await page.browser.evaluate(`${rows}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`),
		true,
		`the ${of}'s Settings shows its rows`,
	);
}

describe("the page host", { skip: BROWSER_SKIP }, () => {
	it("shows an address naming another path than the target's real one as Not available, for a member and a guest", async () => {
		for (const who of ["anna", "kim"] as const) {
			await paging(who, async (page, { pi, A, C, O, secret }) => {
				for (const wrong of [
					pathTo([C]),
					pathTo([pi, C]),
					pathTo([pi, A, O, C]),
					pathTo([pi, secret, C]),
					pathTo([pi, A, C, C]),
				]) {
					await page.open(wrong);
					await notAvailable(page);
					assert.equal(await page.browser.evaluate("location.pathname"), wrong, wrong);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]")`), null);
				}
			});
		}
	});

	it("draws the app a place opens with for a member and for a guest whose root is inert, with its props", async () => {
		for (const who of ["anna", "kim"] as const) {
			await paging(who, async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C]));
				await at(page, pathTo([pi, A, C], "?app=roam-test-app.app"));
				await app(page, "app", "roam-test-app.app");
				await app(page, "root", A);
				await app(page, "focus", `w.${C}`);
				await app(page, "path", who === "kim" ? `(${pi})/(${A})/${C}` : `(${pi})/${A}/${C}`);
			});
		}
	});

	// api-guide on ERNDL-1410 round 1: an inert target opens nothing; an inert ancestor anchors the app (above).
	it("shows the app's inert root as Not available to a guest present only below it", async () => {
		await paging("kim", async (page, { pi, A }) => {
			for (const address of [pathTo([pi, A]), pathTo([pi, A], "?app=roam-test-app.app")]) {
				await page.open(address);
				await notAvailable(page);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]")`), null);
			}
		});
	});

	// Opus S1, ERNDL-1410 round 1: an inert target opens no view, also a workspace of a kind with no app.
	it("shows Not available at a workspace the reader holds inert, on the way to where they are present", async () => {
		await paging("kim", async (page, tree, writes) => {
			const outer = await writes.workspace("Outer", tree.pi);
			const inner = await writes.workspace("Inner", ids.workspace(outer));
			await writes.role(personOf(tree, "kim"), "editor", { workspace: ids.workspace(inner) });
			await page.open(pathTo([tree.pi, outer]));
			await notAvailable(page);
			// The order picks nothing for it: no view or Settings face replaces its address.
			assert.equal(
				await page.browser.evaluate("location.pathname + location.search"),
				pathTo([tree.pi, outer]),
				"an inert target keeps its address",
			);
		});
	});

	// Astra, round 1, must 4: a person's `/settings` drew a blank frame; a person or a group has no Settings face.
	it("reads a person's Settings address as no address, never a blank page", async () => {
		await paging("anna", async (page, { pi, A }, writes) => {
			const pat = await writes.person("Pat");
			await page.open(pathTo([pi, A], `/p/${pat}/settings`));
			await page.browser.wait(`document.querySelector("[data-frame]")?.dataset.frame === "unknown"`);
		});
	});

	// ERNDL-1476: a thing's address naming its view holds that view's object while `Locate` loads; `Locate` decides.
	it("a thing's link naming its view, to a reader not let in: Not available, nothing of the view shown", async () => {
		await paging("anna", async (page, tree, writes) => {
			// A Participant of A, with her own None row on the secret plan: neither let in nor managing it.
			const anna = personOf(tree, "anna");
			await writes.role(anna, "participant", { workspace: tree.A });
			const secret = await writes.thing("Secret plan", { kind: DocumentKind.name, workspace: tree.A });
			await writes.role(anna, "none", { workspace: tree.A, thing: ids.thing(secret) });
			const mine = await writes.thing("Open plan", { kind: DocumentKind.name, workspace: tree.A });
			// From the page's start: whether the document view ever drew anything (its empty state, the thing's name).
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.drawn = false;
					new MutationObserver(() => {
						if (/This document is empty|Secret plan/.test(document.body?.textContent ?? "")) window.drawn = true;
					}).observe(document, { subtree: true, childList: true, characterData: true });`,
			});
			await page.open(pathTo([tree.pi, tree.A], `/t/${secret}?view=pi.markdown-documents.document`));
			await notAvailable(page);
			assert.equal(await page.browser.evaluate("window.drawn"), false);
			// The same link to a document she is let in on: the view, its address as it was.
			const open = pathTo([tree.pi, tree.A], `/t/${mine}?view=pi.markdown-documents.document`);
			await page.open(open);
			await page.browser.wait(`document.body.textContent.includes("This document is empty")`);
			await at(page, open);
		});
	});

	// Astra, round 2, should 4: a wrong ancestor path kept the address's own objects in use behind Not available.
	it("a path Locate rejects lets go of the address's own objects: they linger, the cap releases them", async () => {
		await paging(
			"anna",
			async (page, { pi, A, C }, writes) => {
				const plan = await writes.thing("Accessible plan", {
					kind: DocumentKind.name,
					workspace: ids.workspace(A),
				});
				await recordFrames(page);
				const cases = [
					{ wrong: pathTo([pi, C]), contract: "pi.things.workspace", id: C },
					{
						wrong: pathTo([A], `/t/${plan}?view=pi.markdown-documents.document`),
						contract: "pi.markdown-documents.document",
						id: plan,
					},
				];
				for (const { wrong, contract, id } of cases) {
					await page.open(wrong);
					await notAvailable(page);
					await page.browser.wait(`document.documentElement.dataset.heldFlood === "0"`);
					const hold = (await sentHolds(page)).find(
						(frame) => frame.contract === contract && frame.params.includes(id),
					);
					assert.ok(hold !== undefined, `${contract} held beside Locate`);
					await floodHeld(page);
					await page.browser.wait(`document.documentElement.dataset.heldFlood === "1"`);
					// Its release frame: kind 2, then the hold's id (a varint).
					await page.browser.wait(
						`window.sentFrames.some((f) => {
							if ((f[0] & 0x1f) !== 2) return false;
							let v = 0, s = 1;
							for (let i = 1; i < f.length; i++) { v += (f[i] & 0x7f) * s; s *= 128; if (f[i] < 128) break; }
							return v === ${hold.id};
						})`,
					);
				}
			},
			{ plugins: ["test/plugins/held-flood"] },
		);
	});

	// Astra, round 1, must 2: an unconfirmed `?view=` view rewrote the address's piece before `Locate` decided.
	it("a stale view id is replaced keeping the piece its view accepts: nothing commits before Locate", async () => {
		await paging(
			"anna",
			async (page, { pi, A }, writes) => {
				const card = await writes.thing("Mine", {
					kind: ids.kind("roam-test-chrome-kinds.card"),
					workspace: ids.workspace(A),
				});
				await page.open(pathTo([pi, A], `/t/${card}/-/second?view=pi.markdown-documents.document`));
				await page.browser.wait(`document.querySelector('[data-card="front"]') !== null`);
				await at(page, pathTo([pi, A], `/t/${card}/-/second?view=roam-test-chrome-kinds.front`));
			},
			{ plugins: ["test/plugins/chrome-kinds"] },
		);
	});

	it("takes the deepest place's app on the path", async () => {
		await paging("anna", async (page, { pi, A, N, M }) => {
			await page.open(pathTo([pi, A, N, M]));
			await at(page, pathTo([pi, A, N, M], "?app=roam-test-app.nested"));
			await app(page, "root", N);
			await app(page, "focus", `w.${M}`);
		});
	});

	it("draws the global app `?app=` names on the same path, and no app for `?view=`", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.global"));
			await app(page, "app", "roam-test-app.global");
			await app(page, "root", "");
			await page.open(pathTo([pi, A, C], "?view=roam-test-app.child"));
			await page.browser.wait(`document.querySelector("[data-child-own]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]")`), null);
			// An asked view not offered here is the order's: still no app.
			await page.open(pathTo([pi, A, C], "?view=gone.view"));
			await at(page, pathTo([pi, A, C], "?view=roam-test-app.child"));
			await page.open(pathTo([pi, A, C], "?app=gone.app"));
			await at(page, pathTo([pi, A, C], "?app=roam-test-app.app"));
		});
	});

	it("writes what draws into an address lacking it in place, the piece kept, no Back step", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "/-/t2"));
			await at(page, pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await app(page, "tab", "t2");
			const history = await page.browser.history();
			assert.equal(history.urls.filter((url) => url.includes(C)).length, 1);
		});
	});

	it("gives the app's start no focus", async () => {
		await paging("anna", async (page, { pi, A }) => {
			await page.open(pathTo([pi, A]));
			await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			await app(page, "root", A);
			await app(page, "focus", "");
		});
	});

	it("steps through the app's piece after `-` with Back", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-items]") !== null`);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.click(`[data-pane-tab="p2"] [role="tab"]`);
			await at(page, pathTo([pi, A, C], "/-/t2/p2?app=roam-test-app.app"));
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=roam-test-app.app"));
		});
	});

	it("replaces a Settings face's stray piece and choice away", async () => {
		await paging("anna", async (page, { pi, A }) => {
			await page.open(pathTo([pi, A], "/settings/-/x?app=roam-test-app.app"));
			await at(page, pathTo([pi, A], "/settings"));
			await page.browser.wait(`document.querySelector("[data-frame]")?.dataset.frame === "target"`);
			// A choice alone is replaced away too (the address's reader marks it, Opus, round 1, N1).
			await page.open(pathTo([pi, A], "/settings?view=roam-test-app.wide"));
			await at(page, pathTo([pi, A], "/settings"));
		});
	});
});

describe("a thing whose kind has no view", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			const look = `${width}, ${colorScheme}`;

			// ERNDL-1504: the order ends at Settings for a kind with no view or interface view (a session's agent).
			it(`opens in its Settings face, by its address and from its workspace's Settings, Back as for any page (${look})`, async () => {
				await paging(
					"anna",
					async (page, tree, writes) => {
						const P = await writes.workspace("Place", tree.pi);
						await writes.role(personOf(tree, "anna"), "editor", { workspace: ids.workspace(P) });
						const tag = await writes.thing("Red", { kind: TagKind.name, workspace: ids.workspace(P) });
						const face = pathTo([tree.pi, P], `/t/${tag}/settings`);
						// By its address: the page shows the target once it has written the Settings face in place.
						await page.open(pathTo([tree.pi, P], `/t/${tag}`));
						await page.browser.wait(`document.querySelector("[data-frame]")?.dataset.frame === "target"`);
						assert.equal(
							await page.browser.evaluate("location.pathname + location.search"),
							face,
							"a kind with no view opens its Settings face, written in place",
						);
						// In place: no history entry is left naming the address without a face.
						const { urls } = await page.browser.history();
						assert.equal(urls.filter((url) => url.endsWith(`/t/${tag}`)).length, 0, "no entry names no face");
						await settingsOf(page, "thing");
						// From its workspace's Settings, its row, as a person reaches it: exactly one step, and one Back
						// returns.
						await page.open(pathTo([tree.pi, P], "/settings"));
						await settingsOf(page, "workspace");
						const before = await page.browser.history();
						await page.browser.click(`[data-things-row="${tag}"]`);
						await at(page, face);
						await settingsOf(page, "thing");
						await page.browser.screenshot(`${SHOTS}/no-view-settings-${width}-${colorScheme}.png`);
						const after = await page.browser.history();
						const kept = before.urls.slice(0, before.index + 1);
						assert.deepEqual(
							{ index: after.index, urls: after.urls.slice(0, -1), face: after.urls.at(-1)?.endsWith(face) },
							{ index: before.index + 1, urls: kept, face: true },
							"one step to the Settings face, the entries before it kept",
						);
						await page.browser.back();
						await at(page, pathTo([tree.pi, P], "/settings"));
						assert.equal(
							(await page.browser.history()).index,
							before.index,
							"one Back to the workspace's Settings",
						);
						await settingsOf(page, "workspace");
						assert.deepEqual(page.server.errors, []);
					},
					{ viewport, colorScheme, plugins: ["test/plugins/chrome-kinds"] },
				);
			});
		}
	}
});

// The built-in apps left out (`WITHOUT_APPS`): the first app by plugin name is the test app's.
describe("home", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			const look = `${width}, ${colorScheme}`;

			it(`pins the first app by plugin name in place, a stale one replaced and the piece kept (${look})`, async () => {
				await paging(
					"anna",
					async (page) => {
						await page.open("/");
						await at(page, "/?app=roam-test-app.global");
						await app(page, "tab", "");
						assert.equal((await page.browser.history()).urls.filter((url) => url.endsWith("/")).length, 0);
						await page.open("/-/x");
						await at(page, "/-/x?app=roam-test-app.global");
						await app(page, "tab", "x");
						await page.open("/-/x?app=gone");
						await at(page, "/-/x?app=roam-test-app.global");
						await page.browser.screenshot(`${SHOTS}/home-first-${width}-${colorScheme}.png`);
					},
					{ viewport, colorScheme, plugins: ["test/plugins/test-home"], leaveOut: WITHOUT_APPS },
				);
			});

			it(`takes the install's default over the first, and the address's app over the default (${look})`, async () => {
				await paging(
					"anna",
					async (page) => {
						await page.server.host.root(
							async (ctx) =>
								(await thingsStore(page.server.host, ctx)).setDefaultApp(
									{ app: ids.view("roam-test-home.launcher") },
									ctx,
								),
							context,
						);
						await page.open("/");
						await at(page, "/?app=roam-test-home.launcher");
						await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
						await page.open("/-/x?app=roam-test-app.global");
						await app(page, "tab", "x");
						assert.equal(await page.browser.evaluate("location.search"), "?app=roam-test-app.global");
						// An app named at home draws with no root.
						await page.open("/?app=roam-test-app.app");
						await app(page, "app", "roam-test-app.app");
						await app(page, "root", "");
						// A default no app has is skipped: the first app by plugin name draws.
						await page.server.host.root(
							async (ctx) =>
								(await thingsStore(page.server.host, ctx)).setDefaultApp({ app: ids.view("gone.app") }, ctx),
							context,
						);
						await page.open("/");
						await at(page, "/?app=roam-test-app.global");
						await page.browser.screenshot(`${SHOTS}/home-default-${width}-${colorScheme}.png`);
					},
					{ viewport, colorScheme, plugins: ["test/plugins/test-home"], leaveOut: WITHOUT_APPS },
				);
			});
		}
	}
});

describe("the tabs host", { skip: BROWSER_SKIP }, () => {
	it("keeps the focused tab's piece in the address and the others' in storage, a reload restoring them", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A], "?view=roam-test-app.tabs"));
			await page.browser.type("[data-tab-target]", `${C}~roam-test-app.items`);
			await page.browser.click("[data-tab-open]");
			await at(page, pathTo([pi, A], `/-/${C}~roam-test-app.items?view=roam-test-app.tabs`));
			await page.browser.click(`[data-items] [data-pane-tab="p2"] [role="tab"]`);
			await at(page, pathTo([pi, A], `/-/${C}~roam-test-app.items/p2?view=roam-test-app.tabs`));
			await page.browser.reload();
			await page.browser.wait(`document.querySelector("[data-items]")?.dataset.focused === "p2"`);
		});
	});

	it("shows chips in a grid narrower than 48rem, on a phone", async () => {
		await paging(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
				await page.browser.wait(
					`document.querySelector("[data-items] [data-pane-layout]")?.dataset.form === "chips"`,
				);
			},
			{ viewport: PHONE },
		);
	});
});

// Mario (a place deleted or archived while one is on it): the page goes up to the nearest place left, in the same app,
// in place; an entry of the same target at another address goes up too when Back reaches it.
describe("a target turning unreadable while shown", { skip: BROWSER_SKIP }, () => {
	it("goes up to its parent in the app it was drawn in, in place; Back to its Settings face goes up too", async () => {
		await paging("anna", async (page, { pi, A, C }, writes) => {
			const { browser } = page;
			const settings = pathTo([pi, A, C], "/settings");
			const inApp = pathTo([pi, A, C], "?app=roam-test-app.app");
			const up = pathTo([pi, A], "?app=roam-test-app.app");
			await page.open(settings);
			await browser.wait(`document.querySelector('[data-frame="target"]') !== null`);
			await browser.evaluate(`history.pushState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(inApp)})`);
			await browser.wait(`document.querySelector("[data-app]")?.dataset.focus === "w.${C}"`);
			const index = (await browser.history()).index;
			await writes.store((store, ctx) =>
				store.setArchived({ parent: ids.workspace(A), workspace: ids.workspace(C), archived: true }, ctx),
			);
			await at(page, up);
			await browser.wait(`document.querySelector("[data-app]")?.dataset.focus === ""`);
			assert.equal((await browser.history()).index, index, "in place");
			await browser.back();
			await at(page, up);
		});
	});
});
