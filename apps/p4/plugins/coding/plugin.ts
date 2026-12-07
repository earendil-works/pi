// The maker of the coding plugin's names (target §2, "Names"): each is `p4.coding.<short>`; and the tokens other
// plugins name the coding app and the project kind's view by, with the face that keeps the app in an address it writes
// (a rail row's, a made session's). A module of its own that imports nothing of the plugin's, so every file declaring a
// name imports it without a cycle; `/v1` promises the tokens (`CodingApp`, `ProjectView`) and re-exports them from
// here, before the built-in kinds this plugin's contract reads have loaded, and a file importing this one first (the
// side pane's width) finds the maker made: the tokens are made beside it, never from another module that waits for it.

import { plugin } from "@earendil-works/p4/v1";
import type { Face } from "@earendil-works/p4/v1/web";

/** The maker of the plugin's names. */
export const codingPlugin = plugin("p4.coding");

/** The coding app (`p4.coding.app`): the token other plugins name it by (`Recommended`, "Opens with", a `Face`). */
export const CodingApp = codingPlugin.app("app");

/** The project kind's own view (`p4.coding.project`): the token other plugins name it by ("Opens with"). */
export const ProjectView = codingPlugin.view("project");

/** The address face that keeps the coding app drawing (`?app=p4.coding.app`). */
export const APP: Face = { kind: "app", app: CodingApp };
