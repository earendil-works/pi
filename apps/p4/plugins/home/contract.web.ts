// The home plugin's page contract (`@earendil-works/p4/v1/web/home`): Home's look for other plugins' pages (the tour),
// so they draw Global's things, the act, the lockup (still or building) and the provider choice as Home does instead of
// copying them; and what other plugins add to Home (`HomeParts`), so Home names none of them.
// Components are tokens, drawn by Home's web facet (one identity on the page, a live apply changes them everywhere);
// the hook, the motion values, the flight and the paths are code, copied into the importer as any contract's code is.

import { collect, type FacetSelf, type TableItem } from "@earendil-works/p4/v1";
import type { ComponentType } from "react";
import type { ActProps } from "./act.tsx";
import type { MiniProps } from "./act-mini.tsx";
import type { BuildingLogoProps } from "./building-logo.tsx";
import type { HeroProps } from "./hero.tsx";
import { homePlugin } from "./plugin.ts";
import type { ProviderChoiceProps } from "./provider-choice.tsx";
import type { SquareGroupProps } from "./square-group.tsx";
import type { ProviderSquareProps, SlotSquareProps, ThingSquareProps } from "./thing-square.tsx";
import { homeWeb } from "./web-plugin.ts";

export type { ActHead, ActProps, SheetKind } from "./act.tsx";
export type { MiniKind, MiniProps } from "./act-mini.tsx";
export type { BuildingLogoProps } from "./building-logo.tsx";
/** Craft an app's destination (a placeholder: the coding app until the app builder exists). */
export { CRAFT_PATH } from "./destinations.ts";
/** The model a new session uses while Session defaults name none. */
export { firstOffered } from "./first-offered.ts";
/** A provider's mark flown into its square, and where it lands in a slot. */
export { type Box, boxOf, flyMark, landingBox } from "./flight.ts";
export {
	type GlobalThing,
	type GlobalThings,
	type ThingBadge,
	type ThingEffect,
	useGlobalThings,
} from "./global-things.ts";
export type { HeroProps } from "./hero.tsx";
/** Home's timings and curves, and its calm arrival and quieter exit. */
export { EASE_IN, EASE_IN_OUT, EASE_OUT, M, reducedMotion, rise, sink } from "./motion.ts";
export type { ProviderChoiceProps, SignedIn } from "./provider-choice.tsx";
/** A provider thing's provider type, which its square's mark takes. */
export { markTypeOf } from "./provider-mark.tsx";
export type { SquareGroupProps } from "./square-group.tsx";
export type {
	ProviderArrival,
	ProviderSquareProps,
	SlotSquareProps,
	SquareCaption,
	SquareLight,
	SquareSize,
	SquareTone,
	ThingSquareProps,
} from "./thing-square.tsx";

/** A thing's square: its kind's icon on its tone, muted while not in effect, ringed while `active`. A `<li>`. */
export const ThingSquare = homeWeb.component<ThingSquareProps>("thing-square");

/** A model provider's square: its own mark, arriving as it says. A `<li>`. */
export const ProviderSquare = homeWeb.component<ProviderSquareProps>("provider-square");

/** The slot of the thing being added (a model provider), the flight's target. A `<li>`. */
export const SlotSquare = homeWeb.component<SlotSquareProps>("slot-square");

/** A group of squares: its label and count over the squares' grid (the returning Home's "Things in Global"). */
export const SquareGroup = homeWeb.component<SquareGroupProps>("square-group");

/** The act: the panel beside the map (a sheet on a phone), its head the thing's mini square, title and place. */
export const Act = homeWeb.component<ActProps>("act");

/** The act head's mini square: the slot's coral or a thing's information blue, with an icon. */
export const Mini = homeWeb.component<MiniProps>("mini");

/**
 * The Pi Roam lockup building itself (the intro's smooth assembly), then staying: played once on mount, `pace` times as
 * slow as the intro, `onBuilt` once built; built at once given `built` or with reduced motion. As wide as its box.
 */
export const BuildingLogo = homeWeb.component<BuildingLogoProps>("building-logo");

/** The Pi ROAM lockup with its fitted tagline (the first run's hero). */
export const Hero = homeWeb.component<HeroProps>("hero");

/** The model provider choice: Radius, OpenRouter, the common providers and All model providers, signing in in place. */
export const ProviderChoice = homeWeb.component<ProviderChoiceProps>("provider-choice");

/** What a `craft` part takes: where Craft an app's next tap goes now, told at each change (`null`: Craft an app itself). */
export type CraftWayProps = { readonly onPath: (path: string | null) => void };

/**
 * One plugin's part of Home, by the place it takes: a chip under the returning Home's welcome (`welcome`: every one, in
 * plugin order), or where Craft an app's next tap goes (`craft`: drawing nothing, it tells Home through `onPath`; the
 * first in plugin order counts). A first run's Craft an app tap a `craft` part sends elsewhere goes there at once,
 * without asking for a model provider: that way in brings its own.
 */
export type HomePart =
	| { readonly slot: "welcome"; readonly part: string; readonly component: ComponentType }
	| { readonly slot: "craft"; readonly part: string; readonly way: ComponentType<CraftWayProps> };

/** Every plugin's parts of Home, by part name in plugin order (the first wins a name; a second is reported). */
export const HomeParts = homePlugin.registry<readonly HomePart[], ReadonlyMap<string, TableItem<HomePart>>>("parts", {
	version: 1,
});

/** Contributes `part` to Home. */
export function homePart(self: FacetSelf, part: HomePart): void {
	collect(self, HomeParts, [part]);
}
