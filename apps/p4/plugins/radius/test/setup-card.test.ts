// Home's Radius card (`setup-card.tsx`, the Radius plugin's `RadiusSetup` drawn by the home app) in a browser on a
// fresh Pi with every built-in plugin, its Radius a fake relay (`fake-relay.ts`, which also answers the sign-in side),
// at the phone's and the desktop's widths: the owner's home shows the card first; Sign in to Radius signs in by device
// code with the shared sign-in form, and the linked provider takes the place of the first-login ask. The next step
// offers remote access; Not now puts a step off across a reload. A failed refresh offers a fresh sign-in in place.
// A member gets no card. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type P4Principal,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { builtInKindOf } from "@earendil-works/p4/v1/providers";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	thingsStore,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ORGANIZATION, PRINCIPAL, signInRadius, USER_CODE, vaultSeeded } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { RadiusModels } from "../contract.ts";
import { type FakeRelay, SHELL, startRelay } from "./fake-relay.ts";

let relay: FakeRelay;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	relay = await startRelay();
	process.env.P4_RADIUS_GATEWAY = relay.gateway;
	process.env.P4_RADIUS_SHELL = SHELL;
});

after(async () => {
	await relay?.close();
	delete process.env.P4_RADIUS_GATEWAY;
	delete process.env.P4_RADIUS_SHELL;
});

/** A fresh Pi's page signed in as its owner, or as Leo, a Viewer of Pi; Pi's id. */
async function freshPi(
	viewport: Viewport,
	who: "owner" | "member",
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId }> {
	let pi: WorkspaceId | undefined;
	const page = await openPage(
		{
			plugins: [],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					const at = store.pi;
					pi = at;
					if (who === "owner") {
						const person = (await machineOwner(server, ctx)).person;
						return { kind: "person", person, name: "Anna" } satisfies P4Principal;
					}
					const leo = await store.createPerson({ name: "Leo", madeBy: BY }, ctx);
					const party = { kind: "person", person: leo } as const;
					await store.setRole({ workspace: at, party, role: "viewer", source: BY, by: BY }, ctx);
					return { kind: "person", person: leo, name: "Leo" } satisfies P4Principal;
				}, ctx),
		},
		context,
	);
	await vaultSeeded(page.server.host, context);
	return { page, pi: pi! };
}

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `(document.querySelector(${JSON.stringify(selector)}) !== null)`;
}

/** Ask for a device code in one of the two sign-in forms that can be mounted on Home. */
async function requestCode(browser: OpenedPage["browser"], form: string): Promise<void> {
	// The press opens Radius's page in a tab of its own: refused here, the way on is a device code.
	await browser.evaluate("window.open = () => null");
	await browser.click(`${form} [data-providers-start]`);
	await browser.wait(present(`${form} [data-providers-doesnt-work]`));
	await browser.settled(`${form} [data-providers-doesnt-work]`);
	await browser.click(`${form} [data-providers-doesnt-work]`);
	await browser.wait(present('[data-providers-other="device-code"]'));
	await browser.settled('[data-providers-other="device-code"]');
	await browser.click('[data-providers-other="device-code"]');
	await browser.wait(
		`document.querySelector(${JSON.stringify(`${form} [data-providers-device-code]`)})?.textContent === ${JSON.stringify(USER_CODE)}`,
	);
}

/** Whether the Radius card is the first of home's column, as a page script. */
const RADIUS_FIRST = `document.querySelector("[data-home-app]")?.firstElementChild?.firstElementChild?.matches("[data-radius-setup]") === true`;

/** The model providers of kind `kind` living in Pi `pi` of `page`'s server. */
async function providersIn(page: OpenedPage, pi: WorkspaceId, kind: KindName): Promise<number> {
	const store = await thingsStore(page.server.host, context);
	return (await store.placesIn(pi, context)).filter((place) => place.kind === kind).length;
}

/** pi-ai's Radius provider's own model provider kind (a standalone sign-in). */
const Standalone = builtInKindOf("radius")!;

describe("Home's Radius card", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`signs the Pi in by device code, then offers remote access, then shows the Pi's page at Radius (${form})`, async () => {
			relay.oauth.approveAtOnce = false;
			relay.refusing = undefined;
			const { page, pi } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present('[data-radius-setup="sign-in"]'));
				assert.equal(await browser.evaluate(RADIUS_FIRST), true, "the card comes first");
				await browser.wait(present('[data-sessions-first-login="owner"]'));
				await browser.settled('[data-radius-setup="sign-in"] [data-providers-start]');
				await browser.screenshot(join(SHOTS, `radius-setup-sign-in-${form}.png`));
				await requestCode(browser, '[data-radius-setup="sign-in"]');
				await browser.screenshot(join(SHOTS, `radius-setup-code-${form}.png`));
				relay.oauth.approve();
				await browser.wait(present('[data-radius-setup="remote"]'));
				await browser.wait(`!${present("[data-sessions-first-login]")}`);
				assert.equal(await providersIn(page, pi, RadiusModels.name), 1, "Radius's models made");
				await browser.settled('[data-radius-setup="remote"] [data-radius-remote]');
				await browser.screenshot(join(SHOTS, `radius-setup-remote-${form}.png`));
				await browser.click('[data-radius-setup="remote"] [data-radius-remote]');
				await browser.wait(present('[data-radius-setup="on"] [data-radius-setup-link]'));
				const href = await browser.evaluate(
					`document.querySelector("[data-radius-setup-link]")?.getAttribute("href")`,
				);
				assert.match(String(href), new RegExp(`^${SHELL}/pi/${ORGANIZATION}/[0-9a-f-]{36}$`));
				await browser.screenshot(join(SHOTS, `radius-setup-on-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`puts a step off to one line with Not now, kept across a reload, and opens it again (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present('[data-radius-setup="sign-in"] [data-radius-later]'));
				await browser.click('[data-radius-setup="sign-in"] [data-radius-later]');
				await browser.wait(present('[data-radius-setup="sign-in-later"]'));
				await browser.screenshot(join(SHOTS, `radius-setup-sign-in-later-${form}.png`));
				await page.open("/");
				await browser.wait(present('[data-radius-setup="sign-in-later"]'));
				await browser.click('[data-radius-setup="sign-in-later"] [data-radius-open-step]');
				await browser.wait(present('[data-radius-setup="sign-in"]'));
				// Signed in, the remote step is put off the same way.
				relay.oauth.approveAtOnce = true;
				await signInRadius(page.server.host, context);
				await browser.wait(present('[data-radius-setup="remote"] [data-radius-later]'));
				await browser.settled('[data-radius-setup="remote"] [data-radius-remote]');
				await browser.screenshot(join(SHOTS, `radius-setup-signed-in-${form}.png`));
				await browser.click('[data-radius-setup="remote"] [data-radius-later]');
				await browser.wait(present('[data-radius-setup="remote-later"]'));
				await browser.screenshot(join(SHOTS, `radius-setup-remote-later-${form}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		for (const why of ["sessionEnded", "otherAccount"]) {
			it(`offers a fresh sign-in on Home when a refresh fails: ${why} (${form})`, async () => {
				relay.oauth.approveAtOnce = true;
				relay.oauth.expiresIn = 1;
				const { page } = await freshPi(viewport, "owner");
				try {
					const { browser } = page;
					const access = await signInRadius(page.server.host, context);
					if (why === "sessionEnded") relay.oauth.refuseRefresh = true;
					else relay.oauth.principal = "principal-2";
					await assert.rejects(access.token(context));
					await page.open("/");
					const card = `[data-radius-setup="sign-in-again-${why}"]`;
					await browser.wait(present(`${card} [data-radius-open-settings]`));
					await browser.settled(`${card} [data-providers-start]`);
					await browser.screenshot(join(SHOTS, `radius-setup-${why}-${form}.png`));
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(page.server.errors, []);
				} finally {
					relay.oauth.principal = PRINCIPAL;
					relay.oauth.refuseRefresh = false;
					relay.oauth.expiresIn = 3600;
					await page.close(context);
				}
			});
		}
	}

	it("leaves a standalone Radius OAuth attempt to the model provider while Home stays signed out", async () => {
		relay.oauth.approveAtOnce = false;
		const { page, pi } = await freshPi(DESKTOP, "owner");
		try {
			const { browser } = page;
			await page.open("/");
			const start = '[data-radius-setup="sign-in"] [data-providers-start]';
			await browser.wait(present(start));
			await browser.wait(present("[data-sessions-sign-in]"));
			await browser.click("[data-sessions-sign-in]");
			await browser.wait(present("[data-things-make-choices]"));
			await browser.type("[data-things-add-query]", "radius");
			const kind = `[data-things-make="${Standalone.name}"]`;
			await browser.wait(present(kind));
			await browser.settled(kind);
			await browser.click(kind);
			const form = `[data-providers-sign-in="${Standalone.name}"]`;
			await browser.wait(present(`${form} [data-providers-start]`));
			await browser.settled(`${form} [data-providers-start]`);
			await requestCode(browser, form);
			assert.equal(await browser.evaluate(present(start)), true, "Home didn't resume the provider's attempt");
			relay.oauth.approve();
			await browser.wait(present("[data-things-make-go]:not([disabled])"));
			await browser.click("[data-things-make-go]");
			await browser.wait(`!${present("[data-sessions-first-login]")}`);
			assert.equal(await providersIn(page, pi, Standalone.name), 1, "the standalone provider was made");
			assert.equal(await browser.evaluate(present(start)), true, "Global Radius is still signed out");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("shows a member present in Pi no card", async () => {
		const { page } = await freshPi(DESKTOP, "member");
		try {
			const { browser } = page;
			await page.open("/");
			await browser.wait(present('[data-app-tile="pi.coding.app"]'));
			await browser.wait(present('[data-sessions-first-login="member"]'));
			assert.equal(await browser.evaluate(present("[data-radius-setup]")), false);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
