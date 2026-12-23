// The first run's ask for remote access (`radius-rows.tsx`, `RemoteOffer`) on the real server, signed in to a stand-in
// Radius's sign-in side (`test/radius-stand-in.ts`): a fresh Pi's owner on Home's first run, the Pi signed in to Radius
// while the provider choice shows, gets the Connected act with Radius's models and, under them, opening this Pi from
// anywhere, off; a press on its row turns remote access on, at both widths (a phone's sheet takes a press on a bare
// switch for a swipe). The switch's calls and states: the component tests' (`radius-rows.component.test.tsx`).

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type StandInRadius, signInRadius, startOAuthRadius } from "../../../test/radius-stand-in.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startOAuthRadius();
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
});

after(async () => {
	await radius?.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
});

/** Whether `selector` matches, as a page script. */
const present = (selector: string) => `(document.querySelector(${JSON.stringify(selector)}) !== null)`;

/** Whether what `selector` matches is drawn and seen, as a page script. */
const seen = (selector: string) =>
	`(document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true)`;

/** The first run's parts still arriving in the entrance after the intro (inert until then). */
const ARRIVING = ["[data-app-tile]", "[data-floor]", "[data-caption]", "[data-act-panel]"]
	.map((part) => `${part}[inert]`)
	.join(", ");

/** A page expression: whether home's stage has no arrival running (a loop or a hover's transition aside). */
const STILL = `[...document.querySelectorAll("[data-stage]")].every((part) => part.getAnimations({ subtree: true }).every((animation) => animation instanceof CSSTransition || !Number.isFinite(Number(animation.effect.getComputedTiming().endTime))))`;

/** The offer's switch. */
const SWITCH = '[data-act="connected"] [data-home-remote-offer] [data-home-remote]';

/** Opens `/`, past the intro when it plays (a key skips it) and the entrance's arrivals. */
async function openHome(page: OpenedPage): Promise<void> {
	const { browser } = page;
	await page.open("/");
	await browser.wait(`${present("[data-home-intro]")} || ${present("[data-home-view='skip']")}`);
	if (await browser.evaluate<boolean>(present("[data-home-intro]")))
		await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
	await browser.wait(`!${present("[data-home-intro]")} && !${present(ARRIVING)}`);
}

describe("the first run's ask for remote access", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`asks under Radius's models once the Pi signed in to Radius, and turns remote access on (${width})`, async () => {
			const page = await openPage(
				{
					plugins: [],
					viewport,
					as: (server, ctx) =>
						server.host.root(async (rctx) => {
							const store = await thingsStore(server.host, rctx);
							await starterOpensWith(store, store.pi, ctx);
							return { kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" } as const;
						}, ctx),
				},
				context,
			);
			try {
				const { browser } = page;
				await openHome(page);
				await browser.wait(present(`[data-act="choose"] [data-provider="radius"]`));
				// The Pi signed in to Radius while the choice shows: Radius's models land, the act becomes Connected.
				await signInRadius(page.server.host, context);
				await browser.wait(seen(SWITCH));
				await browser.wait(STILL);
				if (viewport.phone) await browser.settled("[data-act-sheet]");
				await browser.settled(SWITCH);
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(SWITCH)}).ariaChecked`),
					"false",
				);
				await browser.screenshot(join(SHOTS, `home-remote-offer-${width}.png`));
				await browser.click(SWITCH);
				await browser.wait(`document.querySelector(${JSON.stringify(SWITCH)})?.ariaChecked === "true"`);
				await browser.settled(SWITCH);
				await browser.screenshot(join(SHOTS, `home-remote-offer-on-${width}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
