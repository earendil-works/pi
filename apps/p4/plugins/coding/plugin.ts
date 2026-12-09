// The maker of the coding plugin's names (target §2, "Names"): each is `pi.coding.<short>`; and the tokens other
// plugins name the coding app and the project kind's view by. A module of its own that imports nothing of the plugin's,
// so every file declaring a name imports it without a cycle; `/v1` promises the tokens (`CodingApp`, `ProjectView`) and
// re-exports them from here, before the built-in kinds this plugin's contract reads have loaded, and a file importing
// this one first (the side pane's width) finds the maker made: the tokens are made beside it, never from another module
// that waits for it.

import { plugin } from "@earendil-works/p4/v1";

/** The maker of the plugin's names. */
export const codingPlugin = plugin("pi.coding");

/** The coding app (`pi.coding.app`): the token other plugins name it by (`Recommended`, "Opens with", a `Face`). */
export const CodingApp = codingPlugin.app("app");

/** The project kind's own view (`pi.coding.project`): the token other plugins name it by ("Opens with"). */
export const ProjectView = codingPlugin.view("project");
