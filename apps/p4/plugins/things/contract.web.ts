// How a host supplies navigation around the built-in Settings face.

import { namedContext } from "@earendil-works/p4/v1/web";
import { thingsPlugin } from "./plugin.ts";

/** A host drawing the Settings path itself replaces the face's one-step-up link. */
export const SettingsNavigation = namedContext<"parent" | "path">(thingsPlugin.id("settings-navigation"), "parent");
