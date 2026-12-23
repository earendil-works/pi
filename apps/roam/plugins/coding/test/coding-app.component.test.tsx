// The coding app (`coding-app.tsx`) drawing the address in a page (`test/coding-page.tsx`): a session area's view (`~side/<part>`) named on a focus that is no session (a
// project) falls back to the main area in place, so the project's own view moves again (page audit round 2, coding
// D5: it drew the hosted view with an empty piece whose every move was refused). At home with Pi refused, the app says
// "Not available" (D2: it drew nothing). Moved from the browser's
// `coding-app.test.ts` (ERNDL-1768): the start screen draws nothing above its composer, and the title bar holds no app
// item but ☰ on a phone; a thing with no view shows its Settings face in the app, also by `~settings`, with its own head
// and its way up; a session's Settings face by its address draws its own head with "‹ p3 Settings", which goes to
// p3's (desktop); Global settings' ⚙ returns to the session when it changed the rail's root; a fresh Pi and the places below draw in the coding app with no `?app=` asked; named
// by `?app=` at home it roots its rail at Pi and hosts a thing's own view; a place opening with a view is drawn by that
// view in the app's main area; a thing made in Settings opens its Settings face, Back returning; + New here starts a
// session on the start screen there; the first-login ask once a send finds no model (the message kept), gone live once
// a model reaches a new session. Where a focused workspace's view order fails (its `Workspace` hold refused), the main
// area shows the failure's words (Astra, milestone 2).

// roam-test: plugins test/plugins/chrome-kinds src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { idOf, type ThingId, Workspace } from "@earendil-works/pi-roam/v1";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { at, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { modelProvider } from "../../../test/component-world.node.ts";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { absent, back, gone, here, present } from "../../../test/world-page.tsx";
import { CodingApp } from "../contract.ts";
import { openRail, ownThing, pathTo, press } from "./app-page.ts";

describe("the coding app's address", () => {
	it("replaces a session area's view named on a focus that is no session with the main area, in place", async () => {
		const { page, stray, project } = await codingPage({ viewport: DESKTOP }, ({ pi, p3 }) => {
			const stray = pathTo([pi, p3], `/-/~side/pi.files.pane?app=${CodingApp}`);
			return { stray, project: at([pi, p3]), address: stray };
		});
		await waitFor(() => assert.equal(here(), project));
		assert.deepEqual(
			page.moves.filter((move) => move.kind !== "replace" || move.to !== stray).map((move) => move.kind),
			["replace"],
			"one replace, no step",
		);
	});

	it("says Not available at home when Pi is refused, never a blank screen", async () => {
		// Someone with a role nowhere.
		const { page } = await codingPage({ viewport: DESKTOP, as: "outsider" }, () => ({
			address: `/?app=${CodingApp}`,
		}));
		await waitFor(() =>
			assert.ok(page.screen.queryByText("Not available") !== null, "the app says the place is not available"),
		);
	});
});

/** p3's page at `viewport` opened at its own Defaults, whose kind has no view (the order ends at Settings), at `rest`. */
const onDefaults = (viewport: Viewport, rest = "") =>
	codingPage({ viewport }, async ({ pi, p3, things }) => {
		const defaults = await ownThing(things, SessionDefaultsKind, p3);
		return { defaults, address: pathTo([pi, p3], `/t/${defaults}${rest}?app=${CodingApp}`) };
	});

/** Where `opens` says a place's own opening: a view, an app, or none of its own. */
type Opens = Parameters<CodingTree["things"]["setOpensWith"]>[0]["opensWith"];

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the coding app (${form})`, () => {
		it(`the start screen draws nothing above its composer; the bar's one app item is ☰ on a phone, none on a desktop (${form})`, async () => {
			const { page } = await codingPage({ viewport }, () => ({ address: `/?app=${CodingApp}` }));
			await present("[data-coding-start] [data-coding-start-composer]");
			await page.loaded();
			const above = [...document.querySelectorAll("[data-coding-start] :is(button, h1, h2)")]
				.filter((e) => !e.closest("[data-coding-start-composer]"))
				.map((e) => e.outerHTML.slice(0, 60));
			assert.deepEqual(above, [], "nothing above the composer");
			// The bar's items (the chrome's own at its end aside): ☰ on a phone (⋯ hidden), nothing on a desktop.
			await present('[data-title-bar] [data-title-bar-slot="end"]');
			const buttons = [
				...document.querySelectorAll('[data-title-bar] [data-title-bar-slot="items"] :is(button, a):not([hidden])'),
			].map((e) => (e.getAttribute("data-coding-rail-open") === null ? e.outerHTML.slice(0, 60) : "☰"));
			assert.deepEqual(buttons, viewport.phone ? ["☰"] : [], "☰ leads the phone's bar");
		});

		// ERNDL-1504: the app drew an empty page under the gear for a thing whose kind has no view.
		it(`shows a focused thing with no view its Settings face in the app (${form})`, async () => {
			const { address } = await onDefaults(viewport);
			await present("[data-coding-hosted] [data-coding-hosted-settings] [data-things-settings='thing']");
			assert.equal(here(), address, "the address kept");
		});

		it(`draws a fresh Pi in the coding app with no ?app= asked (${form})`, async () => {
			const { page, pi } = await codingPage({ viewport }, ({ pi }) => ({ address: pathTo([pi]) }));
			await waitFor(() => assert.equal(here(), at([pi])));
			// The rail rooted at Pi (on a phone in its drawer).
			await openRail(page, viewport);
			await present(`[data-coding-rail='${pi}']`);
		});

		it(`draws the places below Pi in the coding app with no ?app= asked (${form})`, async () => {
			const { pi, p3 } = await codingPage({ viewport }, ({ pi, p3 }) => ({ address: pathTo([pi, p3]) }));
			await waitFor(() => assert.equal(here(), at([pi, p3])));
			await present(`[data-coding-hosted] [data-coding-project='${p3}']`);
		});
	});
}

describe("the coding app's focus", () => {
	// Astra, milestone 2: a failed pick drew "Not available".
	it("shows the failure's words where its view order fails", async () => {
		await codingPage({ viewport: DESKTOP }, ({ pi, p3 }) => ({
			address: at([pi, p3]),
			refused: [[Workspace, "p3 can't be held."]] as const,
		}));
		await waitFor(() =>
			assert.match(document.querySelector("[data-coding-hosted]")?.textContent ?? "", /p3 can't be held\./),
		);
		assert.ok(absent("[data-coding-hosted] [data-things-not-available]"));
	});
});

describe("the coding app's main area", () => {
	it("named by ?app= at home roots its rail at Pi, and hosts a thing's own view (desktop)", async () => {
		// The chrome's test card: a thing kind with views.
		const { pi, p3, card } = await codingPage(
			{ viewport: DESKTOP, facets: [{ name: "chrome-kinds", facet: chromeKinds }] },
			async ({ p3, thing }) => ({ card: await thing(CardKind, "Card", p3), address: `/?app=${CodingApp}` }),
		);
		await present(`[data-coding-rail='${pi}'] [data-coding-row='${p3}']`);
		await present("[data-coding-start]");
		navigate(pathTo([pi, p3], `/t/${card}?app=${CodingApp}`));
		await present("[data-coding-hosted] [data-coding-hosted-view]");
	});

	it("a session's Settings face draws its own head, its way up going to the parent's Settings (desktop)", async () => {
		const { page, pi, p3, deployFix } = await codingPage({ viewport: DESKTOP }, ({ pi, p3, deployFix }) => ({
			address: pathTo([pi, p3, deployFix], `/-/~settings?app=${CodingApp}`),
		}));
		const face = `[data-coding-hosted-settings] [data-things-workspace-settings="${deployFix}"]`;
		await waitFor(() =>
			assert.ok(
				document.querySelector(`${face} [data-things-head]`)?.textContent?.includes("Deploy fix") === true,
				"the face's own head names the session",
			),
		);
		await press(page, `${face} [data-things-settings-up="${p3}"]`);
		await present(`[data-coding-hosted-settings] [data-things-workspace-settings="${p3}"]`);
		await waitFor(() => assert.equal(here(), pathTo([pi, p3], `/-/~settings?app=${CodingApp}`)));
	});

	it("omits Session Settings from the desktop add menu", async () => {
		const { page } = await codingPage(
			{ viewport: DESKTOP, facets: [{ name: "coding-side", facet: codingSide }] },
			({ pi, p3, deployFix }) => ({ address: at([pi, p3, deployFix]) }),
		);
		await press(page, "[data-coding-add]");
		await present('[data-coding-add-item="roam-test-coding-side.notes"]');
		await page.loaded();
		assert.ok(absent('[data-coding-add-item="pi.coding.session-settings"]'));
	});

	it("Global settings' ⚙ returns to the session when Global settings changed the root of the rail", async () => {
		const { page, pi, p3 } = await codingPage({ viewport: DESKTOP }, async ({ things, pi, p3, deployFix }) => {
			const opens = (workspace: typeof pi, opensWith: Opens) => things.setOpensWith({ workspace, opensWith });
			await opens(pi, null);
			await opens(p3, { kind: "app", app: CodingApp });
			return { address: at([pi, p3, deployFix]) };
		});
		const session = here();
		await present(`[data-coding-rail="${p3}"]`);
		await press(page, '[data-coding-pi-settings][aria-label="Settings"][aria-pressed="false"]');
		await present(`[data-coding-hosted-settings] [data-things-workspace-settings="${pi}"]`);
		await press(page, '[data-coding-pi-settings][aria-pressed="true"]');
		await waitFor(() => assert.equal(here(), session));
		await present("[data-coding-session]");
	});

	it("a thing made in Settings opens its settings, Back returns to the project's settings (desktop)", async () => {
		const { page, pi, p3 } = await codingPage(
			{ viewport: DESKTOP, facets: [{ name: "chrome-kinds", facet: chromeKinds }] },
			({ pi, p3 }) => ({ address: pathTo([pi, p3], `/-/~settings?app=${CodingApp}`) }),
		);
		const settings = here();
		await press(page, "[data-things-new-here]");
		await press(page, `[data-things-make="${TagKind.name}"]`);
		await present("[data-things-thing-settings]");
		const tags = (await page.things.placesIn(p3))
			.map((place): ThingId | undefined => idOf(TagKind, place))
			.filter((id) => id !== undefined);
		assert.equal(tags.length, 1, "one tag in p3");
		await waitFor(() => assert.equal(here(), pathTo([pi, p3], `/t/${tags[0]}/-/~settings?app=${CodingApp}`)));
		await back();
		await waitFor(() => assert.equal(here(), settings));
		await present("[data-things-new-here]");
		assert.deepEqual(
			page.calls.log
				.filter(({ method }) => method.startsWith("make"))
				.map(({ method, params }) => ({ method, params })),
			[{ method: "makeThing", params: { workspace: p3 } }],
			"one make, in p3",
		);
	});

	it("asks for a login once a send finds no model, the message kept, gone live once one reaches (desktop)", async () => {
		const { page, pi } = await codingPage(
			{ viewport: DESKTOP, builtIns: ["sessions"], conversations: true },
			({ pi }) => ({
				address: at([pi]),
			}),
		);
		const field = await present("[data-coding-start-composer] [data-message]");
		await page.loaded();
		assert.ok(absent("[data-sessions-first-login]"), "no ask before a send");
		await page.user.type(field, "Tidy the build");
		await waitFor(() => assert.ok(field.textContent?.includes("Tidy the build"), "the message typed"));
		await press(page, "[data-coding-start-composer] [data-composer-send]");
		await present("[data-sessions-first-login]");
		assert.ok(field.textContent?.includes("Tidy the build"), "the message kept");
		await modelProvider(pi, page.person, "Faux");
		await gone("[data-sessions-first-login]");
	});

	it("starts a session from a place's Settings face's + New here on the start screen there, as from the rail (desktop)", async () => {
		const { page, p3 } = await codingPage({ viewport: DESKTOP }, ({ pi, p3 }) => ({
			address: pathTo([pi, p3], `/-/~settings?app=${CodingApp}`),
		}));
		await press(page, "[data-things-new-here]");
		await press(page, '[data-things-make="pi.sessions.session"]');
		// The session kind is made elsewhere (`MakeElsewhere`): the start screen with its Where at p3, no make step.
		await present(`[data-coding-start-composer] [data-coding-where="${p3}"]`);
		await gone("[data-things-add-thing]");
	});

	it("gives a thing with no view its own Settings face, not its workspace's (desktop)", async () => {
		const { page } = await onDefaults(DESKTOP);
		await present("[data-coding-hosted] [data-things-settings='thing']");
		await page.loaded();
		assert.ok(absent("[data-things-settings='workspace']"), "not the workspace's");
	});

	it("draws `~settings` on a thing whose only face is Settings, with its own head and its way up (desktop)", async () => {
		const { page, p3 } = await onDefaults(DESKTOP, "/-/~settings");
		await present("[data-coding-hosted] [data-things-settings='thing']");
		await present("[data-coding-hosted-settings] [data-things-head]");
		await present(`[data-coding-hosted-settings] [data-things-settings-up="${p3}"]`);
		await page.loaded();
		assert.ok(absent("[data-things-settings='workspace']"), "not the workspace's");
	});

	it("draws a place opening with a view by that view in the coding app's main area (desktop)", async () => {
		const { p3 } = await codingPage(
			{ viewport: DESKTOP, facets: [{ name: "test-app", facet: testApp }] },
			async ({ pi, p3, things }) => {
				await things.setOpensWith({
					workspace: p3,
					opensWith: { kind: "view", view: ids.view("roam-test-app.wide") },
				});
				return { address: pathTo([pi, p3]) };
			},
		);
		await waitFor(() => assert.equal(location.search, `?app=${CodingApp}`));
		await present(`[data-coding-hosted-view] [data-wide='${p3}']`);
	});
});
