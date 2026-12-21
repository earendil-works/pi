// What other plugins say where people are given access (target §18 `Share`, `Invite`): a place registry of parts, each
// a note about what access here lets people do through the plugin (the agent to agent kind: the sessions of a network
// its agents reach), drawn by `order` at the top of a place's or a thing's Share (`share`) and in an invite link's
// sheet (`invite`). A part draws nothing where it has nothing to say.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { composePlaceParts, type PlacePart, placePartsAt } from "./place-parts.ts";
import { thingsPlugin } from "./plugin.ts";

/** What a part draws about: the place access is given at, and the thing there when it is a thing's. */
export type SharePartProps = { readonly workspace: WorkspaceId; readonly thing?: ThingId };

/** A part (`PlacePart`): `share`, atop a place's or a thing's Share; `invite`, in an invite link's sheet. */
export type SharePart = PlacePart<"share" | "invite", SharePartProps>;

/** Every plugin's parts, by `order`, ties in plugin order; a `part` contributed twice is reported, the first kept. */
export const ShareParts = thingsPlugin.registry<readonly SharePart[], readonly SharePart[]>("share-parts", {
	version: 1,
});

/** Composes `ShareParts` (see the registry). */
export const composeShareParts = composePlaceParts<SharePart>;

/** The parts at `slot` about `props`, each in an element of its own named by its part (`data-share-part`). */
export function SharePartsAt({ slot, ...props }: SharePartProps & { readonly slot: SharePart["slot"] }) {
	return placePartsAt(useRegistry(ShareParts), slot, "data-share-part", props);
}
