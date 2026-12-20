// The coding app (`coding-app.tsx`) drawing the address on page stand-ins, with the chrome's, the things' and the
// coding plugin's real page facets: a session area's view (`~side/<part>`) named on a focus that is no session (a
// project) falls back to the main area in place, so the project's own view moves again (page audit round 2, coding
// D5: it drew the hosted view with an empty piece whose every move was refused). At home with Pi refused, the app says
// "Not available" (D2: it drew nothing). In the coding app's world (`coding-stand-ins.tsx`; moved from the browser's
// `coding-app.test.ts`, ERNDL-1768): the start screen draws nothing above its composer, and the title bar holds no app
// item but ☰ on a phone; a thing with no view shows its Settings face in the app, also by `~settings`, with its own head
// and its way up; a session's Settings face by its address draws its own head with "‹ p3 Settings", which goes to
// p3's (desktop); Global settings' ⚙ returns to the session when it changed the rail's root; a fresh Pi and the places below draw in the coding app with no `?app=` asked; named
// by `?app=` at home it roots its rail at Pi and hosts a thing's own view; a place opening with a view is drawn by that
// view in the app's main area; a thing made in Settings opens its Settings face, Back returning; + New here starts a
// session on the start screen there; the first-login ask once a send finds no model (the message kept), gone live once
// a model reaches a new session. Where a focused workspace's view order fails (its `Workspace` hold refused), the main
// area shows the failure's words (Astra, milestone 2).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, Workspace } from "@earendil-works/p4/v1";
import { ModelProviderV2, type ProviderId } from "@earendil-works/p4/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids, PHONE, targetPath } from "@earendil-works/p4/v1/testing";
import {
	insertText,
	type PageStandIns,
	pageStandIns,
	type StandInPlace,
	standIn,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { homePath, navigate, PageView, usePageView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { CodingApp, Project } from "../contract.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const PI = pi;
const P3 = p3;
const APP = { kind: "app", app: CodingApp } as const;

/** Pi > p3, a project the reader is present in. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: p3, kind: Project.name, name: "p3" }],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The page drawing the address, as the page root does. */
function Page() {
	return <PageView current page={usePageView()} />;
}

describe("the coding app's address", () => {
	it("replaces a session area's view named on a focus that is no session with the main area, in place", async () => {
		const project = targetPath([pi, p3], { kind: "workspace", workspace: p3 }, APP);
		const stray = targetPath([pi, p3], { kind: "workspace", workspace: p3 }, APP, ["~side", "pi.files.pane"]);
		page = await pageStandIns(
			{
				tree: TREE,
				builtIns: ["chrome", "coding", "preferences", "things"],
				address: stray,
				viewport: DESKTOP,
				allowWarnings: "the project's own view and the rail hold what this case doesn't look at",
			},
			context,
		);
		page.render(<Page />);
		await waitFor(() => assert.equal(page!.history.url, project));
		assert.deepEqual(
			page.log.moves.filter((move) => move.kind !== "replace" || move.to !== stray).map((move) => move.kind),
			["replace"],
			"one replace, no step",
		);
	});

	it("says Not available at home when Pi is refused, never a blank screen", async () => {
		page = await pageStandIns(
			{
				tree: { ...TREE, ticks: "none" },
				builtIns: ["chrome", "coding", "preferences", "things"],
				address: homePath([], CodingApp),
				viewport: DESKTOP,
				allowWarnings: "the chrome holds what this case doesn't look at",
			},
			context,
		);
		page.render(<Page />);
		await waitFor(() =>
			assert.ok(page!.screen.queryByText("Not available") !== null, "the app says the place is not available"),
		);
	});
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** p3's fixed Defaults: their kind has no view, so the order ends at Settings. */
const defaults = ids.thing("defaults", SessionDefaultsKind);
const P3_DEFAULTS = {
	thingsInP3: [{ thing: defaults, kind: SessionDefaultsKind.name, name: "Defaults", fixed: true, ticks: ["read"] }],
	kinds: [SessionDefaultsKind],
} as const;

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the coding app on stand-ins (${form})`, () => {
		it(`the start screen draws nothing above its composer; the bar's app items are the sidebar's toggle and Inbox, Search at its end (${form})`, async () => {
			page = await codingStandIns({ address: `/?app=${CodingApp}`, viewport }, context);
			await present("[data-coding-start] [data-coding-start-composer]");
			const above = [...document.querySelectorAll("[data-coding-start] :is(button, h1, h2)")]
				.filter((e) => !e.closest("[data-coding-start-composer]"))
				.map((e) => e.outerHTML.slice(0, 60));
			assert.deepEqual(above, [], "nothing above the composer");
			// The bar's items (the chrome's own at its end aside): the sidebar's toggle then Inbox (⋯ hidden).
			await present('[data-title-bar] [data-title-bar-slot="items"] [data-coding-inbox-entry]');
			const buttons = [
				...document.querySelectorAll('[data-title-bar] [data-title-bar-slot="items"] :is(button, a):not([hidden])'),
			].map((e) =>
				e.hasAttribute("data-coding-rail-toggle")
					? "toggle"
					: e.hasAttribute("data-coding-inbox-entry")
						? "Inbox"
						: e.outerHTML.slice(0, 60),
			);
			assert.deepEqual(buttons, ["toggle", "Inbox"], "the toggle leads the bar, then Inbox");
			assert.deepEqual(page.errors, []);
		});

		// ERNDL-1504: the app drew an empty page under the gear for a thing whose kind has no view.
		it(`shows a focused thing with no view its Settings face in the app (${form})`, async () => {
			const address = pathTo([PI, P3], `/t/${defaults}?app=${CodingApp}`);
			page = await codingStandIns({ address, viewport, ...P3_DEFAULTS }, context);
			await present("[data-coding-hosted] [data-coding-hosted-settings] [data-things-settings='thing']");
			assert.equal(page.history.url, address, "the address kept");
			assert.deepEqual(page.errors, []);
		});

		it(`draws a fresh Pi and the places below in the coding app with no ?app= asked (${form})`, async () => {
			page = await codingStandIns({ address: pathTo([PI]), viewport }, context);
			await waitFor(() => assert.equal(page!.history.url, at([PI])));
			// The rail rooted at Pi (on a phone in its drawer).
			if (viewport.phone) await page.user.click(await present("[data-coding-rail-toggle]"));
			await present(`[data-coding-rail='${PI}']`);
			await page.close(context);
			page = await codingStandIns({ address: pathTo([PI, P3]), viewport }, context);
			await waitFor(() => assert.equal(page!.history.url, at([PI, P3])));
			await present(`[data-coding-hosted] [data-coding-project='${P3}']`);
			assert.deepEqual(page.errors, []);
		});
	});
}

describe("the coding app's focus", () => {
	// Astra, milestone 2: a failed pick drew "Not available".
	it("shows the failure's words where its view order fails", async () => {
		page = await pageStandIns(
			{
				tree: TREE,
				builtIns: ["chrome", "coding", "preferences", "things"],
				address: targetPath([pi, p3], { kind: "workspace", workspace: p3 }, APP),
				viewport: DESKTOP,
			},
			context,
		);
		page.behavior.failHolds(Workspace, "P3 can't be held.");
		page.render(<Page />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-coding-hosted]")?.textContent ?? "", /P3 can't be held\./),
		);
		assert.ok(document.querySelector("[data-coding-hosted] [data-things-not-available]") === null);
	});
});

describe("the coding app's main area on stand-ins", () => {
	it("named by ?app= at home roots its rail at Pi, and hosts a thing's own view (desktop)", async () => {
		// The chrome's test card: a thing kind with views.
		const card = ids.thing("card", CardKind);
		page = await codingStandIns(
			{
				address: `/?app=${CodingApp}`,
				viewport: DESKTOP,
				facets: [{ name: "chrome-kinds", facet: chromeKinds }],
				thingsInP3: [{ thing: card, kind: CardKind.name, name: "Card", ticks: ["use"] }],
				serve: [standIn(CardKind, () => ({ size: constant("big") }))],
			},
			context,
		);
		await present(`[data-coding-rail='${PI}'] [data-coding-row='${P3}']`);
		await present("[data-coding-start]");
		navigate(pathTo([PI, P3], `/t/${card}?app=${CodingApp}`));
		await present("[data-coding-hosted] [data-coding-hosted-view]");
		assert.deepEqual(page.errors, []);
	});

	it("a session's Settings face draws its own head, its way up going to the parent's Settings (desktop)", async () => {
		const session = pathTo([PI, P3, DEPLOY_FIX], `/-/~settings?app=${CodingApp}`);
		page = await codingStandIns({ address: session, viewport: DESKTOP }, context);
		const face = `[data-coding-hosted-settings] [data-things-workspace-settings="${DEPLOY_FIX}"]`;
		await waitFor(() =>
			assert.ok(
				document.querySelector(`${face} [data-things-head]`)?.textContent?.includes("Deploy fix") === true,
				"the face's own head names the session",
			),
		);
		await page.user.click(await present(`${face} [data-things-settings-up="${P3}"]`));
		await present(`[data-coding-hosted-settings] [data-things-workspace-settings="${P3}"]`);
		await waitFor(() => assert.equal(page!.history.url, pathTo([PI, P3], `/-/~settings?app=${CodingApp}`)));
		assert.deepEqual(page.errors, []);
	});

	it("omits Session Settings from the desktop add menu", async () => {
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				facets: [{ name: "coding-side", facet: codingSide }],
			},
			context,
		);
		await page.user.click(await present("[data-coding-add]"));
		await present('[data-coding-add-item="p4-test-coding-side.notes"]');
		assert.ok(document.querySelector('[data-coding-add-item="pi.coding.session-settings"]') === null);
		assert.deepEqual(page.errors, []);
	});

	it("Global settings' ⚙ returns to the session when Global settings changed the root of the rail", async () => {
		const session = at([PI, P3, DEPLOY_FIX]);
		page = await codingStandIns(
			{ address: session, viewport: DESKTOP, piOpensWith: null, p3OpensWith: { kind: "app", app: CodingApp } },
			context,
		);
		await present(`[data-coding-rail="${P3}"]`);
		await page.user.click(await present('[data-coding-pi-settings][aria-label="Settings"][aria-pressed="false"]'));
		await present(`[data-coding-hosted-settings] [data-things-workspace-settings="${PI}"]`);
		await page.user.click(await present('[data-coding-pi-settings][aria-pressed="true"]'));
		await waitFor(() => assert.equal(page!.history.url, session));
		await present("[data-coding-session]");
		assert.deepEqual(page.errors, []);
	});

	it("a thing made in Settings opens its settings, Back returns to the project's settings (desktop)", async () => {
		const settings = pathTo([PI, P3], `/-/~settings?app=${CodingApp}`);
		const tag = ids.thing("tag-1", TagKind);
		page = await codingStandIns(
			{
				address: settings,
				viewport: DESKTOP,
				facets: [{ name: "chrome-kinds", facet: chromeKinds }],
				kinds: [TagKind],
				p3Makes: [TagKind.name],
				// The make as the server makes it: the thing in p3, its id answered.
				answers: (call) => {
					if (call.method !== "makeThing") return undefined;
					page!.behavior.setThings(P3, [{ thing: tag, kind: TagKind.name, name: "Tag", ticks: ["use"] }]);
					return { thing: tag };
				},
			},
			context,
		);
		await page.user.click(await present("[data-things-new-here]"));
		await page.user.click(await present(`[data-things-make="${TagKind.name}"]`));
		await present("[data-things-thing-settings]");
		await waitFor(() => assert.equal(page!.history.url, pathTo([PI, P3], `/t/${tag}/-/~settings?app=${CodingApp}`)));
		page.back();
		await waitFor(() => assert.equal(page!.history.url, settings));
		await present("[data-things-new-here]");
		assert.deepEqual(
			page.log.calls.map(({ method, params }) => ({ method, params })),
			[{ method: "makeThing", params: { workspace: P3 } }],
			"one make, in p3",
		);
		assert.deepEqual(page.errors, []);
	});

	it("asks for a login once a send finds no model, the message kept, gone live once one reaches (desktop)", async () => {
		const providers = standInValue<ProviderId[]>([]);
		const models = sessionModels(providers);
		page = await codingStandIns(
			{ address: at([PI]), viewport: DESKTOP, builtIns: ["sessions"], serve: [models] },
			context,
		);
		const field = await present("[data-coding-start-composer] [data-message]");
		assert.ok(document.querySelector("[data-sessions-first-login]") === null, "no ask before a send");
		await page.user.click(field);
		insertText(field, "Tidy the build");
		await waitFor(() => assert.ok(field.textContent?.includes("Tidy the build"), "the message typed"));
		await page.user.click(await present("[data-coding-start-composer] [data-composer-send]"));
		await present("[data-sessions-first-login]");
		assert.ok(field.textContent?.includes("Tidy the build"), "the message kept");
		providers.set([ids.thing("test", ModelProviderV2)]);
		await waitFor(() => assert.ok(document.querySelector("[data-sessions-first-login]") === null, "gone"));
		assert.deepEqual(page.errors, []);
	});

	it("starts a session from a place's Settings face's + New here on the start screen there, as from the rail (desktop)", async () => {
		page = await codingStandIns(
			{ address: pathTo([PI, P3], `/-/~settings?app=${CodingApp}`), viewport: DESKTOP },
			context,
		);
		await page.user.click(await present("[data-things-new-here]"));
		await page.user.click(await present('[data-things-make="pi.sessions.session"]'));
		// The session kind is made elsewhere (`MakeElsewhere`): the start screen with its Where at p3, no make step.
		await present(`[data-coding-start-composer] [data-coding-where="${P3}"]`);
		await waitFor(() => assert.ok(document.querySelector("[data-things-add-thing]") === null, "the sheet closed"));
		assert.deepEqual(page.errors, []);
	});

	it("gives a thing with no view its own Settings face, not its workspace's (desktop)", async () => {
		page = await codingStandIns(
			{ address: pathTo([PI, P3], `/t/${defaults}?app=${CodingApp}`), viewport: DESKTOP, ...P3_DEFAULTS },
			context,
		);
		await present("[data-coding-hosted] [data-things-settings='thing']");
		assert.ok(document.querySelector("[data-things-settings='workspace']") === null, "not the workspace's");
		assert.deepEqual(page.errors, []);
	});

	it("draws `~settings` on a thing whose only face is Settings, with its own head and its way up (desktop)", async () => {
		page = await codingStandIns(
			{
				address: pathTo([PI, P3], `/t/${defaults}/-/~settings?app=${CodingApp}`),
				viewport: DESKTOP,
				...P3_DEFAULTS,
			},
			context,
		);
		await present("[data-coding-hosted] [data-things-settings='thing']");
		await present("[data-coding-hosted-settings] [data-things-head]");
		await present(`[data-coding-hosted-settings] [data-things-settings-up="${P3}"]`);
		assert.ok(document.querySelector("[data-things-settings='workspace']") === null, "not the workspace's");
		assert.deepEqual(page.errors, []);
	});

	it("draws a place opening with a view by that view in the coding app's main area (desktop)", async () => {
		page = await codingStandIns(
			{
				address: pathTo([PI, P3]),
				viewport: DESKTOP,
				facets: [{ name: "test-app", facet: testApp }],
				p3OpensWith: { kind: "view", view: ids.view("p4-test-app.wide") },
			},
			context,
		);
		await waitFor(() => assert.equal(new URL(page!.history.url, "http://p4").search, `?app=${CodingApp}`));
		await present(`[data-coding-hosted-view] [data-wide='${P3}']`);
		assert.deepEqual(page.errors, []);
	});
});
