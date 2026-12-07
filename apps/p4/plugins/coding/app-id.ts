// The coding app's token, the project kind's view's token, and the face that keeps the app in an address it writes (a
// rail row's, a made session's). A module of its own that imports only the plugin's maker: `/v1` promises the tokens
// (`CodingApp`, `ProjectView`) and re-exports them before the built-in kinds this plugin's contract reads have loaded;
// `contract.ts` re-exports them for the plugin's own.

import type { Face } from "@earendil-works/p4/v1/web";
import { codingPlugin } from "./plugin.ts";

/** The coding app (`p4.coding.app`): the token other plugins name it by (`Recommended`, "Opens with", a `Face`). */
export const CodingApp = codingPlugin.app("app");

/** The project kind's own view (`p4.coding.project`): the token other plugins name it by ("Opens with"). */
export const ProjectView = codingPlugin.view("project");

/** The address face that keeps the coding app drawing (`?app=p4.coding.app`). */
export const APP: Face = { kind: "app", app: CodingApp };
