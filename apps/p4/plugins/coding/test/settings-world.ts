// The coding app's settings screens' test world (ERNDL-1279): their addresses and selectors, the stored defaults read
// as the server, and the Override here flow up to its Make button, shared by the screens' browser tests.

import {
	BACKGROUND_CONTEXT as context,
	SessionDefaultsKind,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Browser } from "@earendil-works/p4/v1/testing";
import type { SessionDefaultsId } from "../../sessions/contract.ts";
import { DefaultsStore } from "../../sessions/defaults.ts";
import { pathTo } from "../../things/test/test-app-page.ts";
import type { CodingWorld } from "./world.ts";

/** The settings screen's address of the workspace at the end of `path`, in the coding app. */
export const settingsAt = (path: readonly WorkspaceId[]) => pathTo(path, "/-/~settings?app=p4.coding.app");

/** The session defaults' row on the shown screen. */
export const DEFAULTS = `[data-coding-applies="${SessionDefaultsKind.name}"]`;

/** Session defaults with every field empty: no model, a folder of its own, shared, the kind's own view. */
export const EMPTY = { model: null, location: null, shared: true, opensWith: null };

/** The page's person, Anna, as a model provider's maker. */
export const anna = (w: CodingWorld) => ({ kind: "person", person: w.page.as.person, name: "Anna" }) as const;

/** Whether the page shows `selector`. */
export const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** A screen's selector once everything its controls come from is in. */
export const held = (level: string) => `[data-coding-settings="${level}"][data-coding-held]`;

/**
 * Whether the screen of `level` drew everything that moves its rows (its controls' data, the defaults' Settings part),
 * so a click lands where it aims.
 */
export const drawn = (level: string) => shown(`${held(level)} ${DEFAULTS} [data-sessions-defaults]`);

/** The attribute `name` of the first element `selector` matches, on `browser`. */
export function attribute(browser: Browser, selector: string, name: string): Promise<string | null> {
	return browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(name)})`,
	);
}

/** Thing `thing`'s stored session defaults, as the server. */
export function storedDefaults(w: CodingWorld, thing: SessionDefaultsId) {
	return w.page.server.host.root(
		async (ctx) =>
			(await (await ctx.get(DefaultsStore, {})).defaults.ofSessionDefaults.page({ sessionDefaults: thing }, 1, ctx))
				.items[0],
		context,
	);
}

/** The ids of the session defaults linked right at `workspace`, as the server. */
export function defaultsHere(w: CodingWorld, workspace: WorkspaceId) {
	return w.page.server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "here" });
		const listed = await things.list.watch(ctx);
		const ids = listed.value.rows.map((row) => row.thing);
		await listed.stop();
		return ids;
	}, context);
}

/** Overrides the session defaults on the shown screen of `level` through the add dialog, up to its Make button. */
export async function upToMake(browser: Browser, level: string, change?: string, none = false): Promise<void> {
	await browser.wait(none ? shown(`${held(level)} ${DEFAULTS}[data-coding-applies-from="none"]`) : drawn(level));
	await browser.wait(shown(`${DEFAULTS} [data-coding-override="${SessionDefaultsKind.name}"]`));
	await browser.click(`[data-coding-override="${SessionDefaultsKind.name}"]`);
	await browser.wait(
		shown(`[data-things-add-thing][data-things-held] [data-things-make="${SessionDefaultsKind.name}"]`),
	);
	await browser.click(`[data-things-make="${SessionDefaultsKind.name}"]`);
	await browser.wait(shown(MAKE));
	if (change !== undefined) await browser.click(`[data-things-add-thing] ${change}`);
}

/** The add sheet's Make: the defaults form's own submit (the sheet's name inside the form), once it may make. */
export const MAKE = "[data-things-add-thing] [data-sessions-defaults-done]:not([disabled])";
