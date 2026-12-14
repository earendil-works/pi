// A place (`/v1/testing`'s `Place`, the plugin `TEST_PLACES`): the workspace kind tests make where they need a workspace
// that holds things, people and workspaces, with no look and no things of its own (p4 has no generic one: target §8,
// "The built-in workspace kinds"). Made by Editors, people and agents; Private when its make asks.

import { bool, editor, obj, opt } from "@earendil-works/p4/v1";
import { placesPlugin } from "./plugin.ts";

/** A place: holds things, people and workspaces; `private`: people from above never see it. */
export const Place = placesPlugin.workspace("place", {
	leaf: false,
	make: { atLeast: editor },
	input: obj({ private: opt(bool()) }),
});
