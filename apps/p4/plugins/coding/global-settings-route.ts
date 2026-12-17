// The Global Settings tabs and the detail shown alongside their overview.

import type { ThingId } from "@earendil-works/p4/v1";
import { type LoadoutPage, loadoutRoute } from "./loadout-route.ts";

export const GLOBAL_SETTINGS_TABS = ["settings", "shelf", "share", "this-pi"] as const;
export type GlobalSettingsTab = (typeof GLOBAL_SETTINGS_TABS)[number];

const GLOBAL_KIND_SETTINGS = ["defaults", "subagents", "port-forwards", "backup", "radius", "vault"] as const;
export type GlobalKindSetting = (typeof GLOBAL_KIND_SETTINGS)[number];

const THIS_PI_PAGES = ["people", "groups", "invite-links", "manage"] as const;
type ThisPiPage = (typeof THIS_PI_PAGES)[number];

export type GlobalSettingsDetail =
	| { readonly kind: "settings"; readonly page: LoadoutPage }
	| { readonly kind: "new"; readonly page: Extract<LoadoutPage, { readonly kind: "make" }> }
	| { readonly kind: "kind"; readonly setting: GlobalKindSetting; readonly make?: true }
	| { readonly kind: "manage-thing"; readonly thing: ThingId; readonly from: GlobalKindSetting }
	| { readonly kind: "machines" }
	| { readonly kind: "this-pi"; readonly page: ThisPiPage }
	| { readonly kind: "plugins"; readonly piece: readonly string[] }
	| { readonly kind: "machine"; readonly thing: ThingId }
	| { readonly kind: "content"; readonly thing: ThingId; readonly piece: readonly string[] };

export type GlobalSettingsPage = {
	readonly tab: GlobalSettingsTab;
	readonly detail?: GlobalSettingsDetail;
};

/** Reads the part under `~settings`; the rest of the app still uses that route for a place's own Settings. */
export function globalSettingsAt(segments: readonly string[]): GlobalSettingsPage | undefined {
	const [first, name, ...rest] = segments;
	const tab = GLOBAL_SETTINGS_TABS.find((tab) => tab === first);
	if (tab === undefined) return undefined;
	if (name === undefined) return tab === "settings" ? undefined : { tab };
	if (tab === "shelf") {
		const [thing, ...piece] = rest;
		return name === "thing" && thing
			? { tab, detail: { kind: "content", thing: thing as ThingId, piece } }
			: undefined;
	}
	if (tab === "this-pi") {
		if (name === "plugins") return { tab, detail: { kind: "plugins", piece: rest } };
		// Previous All things links open the same list and detail from the Settings tab.
		if (name === "manage" && rest[0] === "things") {
			const page = loadoutRoute.parse(rest)?.value;
			return page === undefined ? undefined : { tab: "settings", detail: { kind: "settings", page } };
		}
		const page = THIS_PI_PAGES.find((page) => page === name);
		if (page !== undefined && rest.length === 0) return { tab, detail: { kind: "this-pi", page } };
	}
	if (tab !== "this-pi" && tab !== "settings") return undefined;
	const setting = GLOBAL_KIND_SETTINGS.find((kind) => kind === name);
	if (setting !== undefined && kindTab(setting) === tab) {
		if (rest.length === 0) return { tab, detail: { kind: "kind", setting } };
		if (rest.length === 1 && rest[0] === "new") return { tab, detail: { kind: "kind", setting, make: true } };
	}
	if (name === "manage" && rest.length === 2 && rest[1]) {
		const from = GLOBAL_KIND_SETTINGS.find((kind) => kind === rest[0]);
		if (from !== undefined && kindTab(from) === tab)
			return { tab, detail: { kind: "manage-thing", from, thing: rest[1] as ThingId } };
	}
	if (tab === "this-pi") return undefined;
	if (name === "new") {
		const page = loadoutRoute.parse(["things", "new", ...rest])?.value;
		return page?.kind === "make" ? { tab, detail: { kind: "new", page } } : undefined;
	}
	if (name === "machines") {
		return rest.length === 0
			? { tab, detail: { kind: "machines" } }
			: rest.length === 1 && rest[0]
				? { tab, detail: { kind: "machine", thing: rest[0] as ThingId } }
				: undefined;
	}
	const page = loadoutRoute.parse([name, ...rest])?.value;
	if (
		page === undefined ||
		page.kind === "model" ||
		page.kind === "location" ||
		page.kind === "overview" ||
		page.kind === "share" ||
		page.kind === "manage"
	)
		return undefined;
	return { tab, detail: { kind: "settings", page } };
}

export function globalSettingsPiece({ tab, detail }: GlobalSettingsPage): readonly string[] {
	if (detail === undefined) return tab === "settings" ? [] : [tab];
	switch (detail.kind) {
		case "settings":
			return [tab, ...loadoutRoute.format(detail.page)];
		case "new":
			return [tab, "new", ...loadoutRoute.format(detail.page).slice(2)];
		case "kind":
			return detail.make ? [tab, detail.setting, "new"] : [tab, detail.setting];
		case "manage-thing":
			return [tab, "manage", detail.from, detail.thing];
		case "machines":
			return [tab, "machines"];
		case "machine":
			return [tab, "machines", detail.thing];
		case "this-pi":
			return [tab, detail.page];
		case "plugins":
			return [tab, "plugins", ...detail.piece];
		case "content":
			return [tab, "thing", detail.thing, ...detail.piece];
	}
}

function kindTab(setting: GlobalKindSetting): GlobalSettingsTab {
	return setting === "radius" || setting === "backup" || setting === "vault" ? "this-pi" : "settings";
}
