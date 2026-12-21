// The maker of the coding plugin's names (`pi.coding.<short>`) and the tokens of the coding app and the project view.
// It imports nothing of the plugin's, so every file declaring a name imports it without a cycle; the tokens are made
// beside the maker, never in another module that waits for it, so a file importing this one first finds the maker made.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const codingPlugin = plugin("pi.coding");

/** The coding app (`pi.coding.app`): the token other plugins name it by (`Recommended`, "Opens with", a `Face`). */
export const CodingApp = codingPlugin.app("app");

/** The project kind's own view (`pi.coding.project`): the token other plugins name it by ("Opens with"). */
export const ProjectView = codingPlugin.view("project");
