// Where Craft an app goes (its tile, "Craft an app instead"): it has no start of its own yet, so until it has, it opens
// the coding app's start screen. A file of its own because Home's page contract hands it to other plugins.

import { CodingApp } from "@earendil-works/p4/v1/coding";
import { homePath } from "@earendil-works/p4/v1/web";

/**
 * Where Craft an app goes: a placeholder (the coding app's start screen) until Craft an app has its own start. TBD:
 * it may move or go once Craft an app (the app builder) exists.
 */
export const CRAFT_PATH = homePath([], CodingApp);
