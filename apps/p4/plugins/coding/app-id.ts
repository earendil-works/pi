// The coding app's token and the face that keeps it in an address the app writes (a rail row's, a made session's). A
// module of its own that imports only the plugin's maker: `/v1` promises the token (`CodingApp`) and re-exports it
// before the built-in kinds this plugin's contract reads have loaded; `contract.ts` re-exports it for the plugin's own.

import type { Face } from "@earendil-works/p4/v1/web";
import { codingPlugin } from "./plugin.ts";

/** The coding app (`p4.coding.app`): the token other plugins name it by (`Recommended`, "Opens with", a `Face`). */
export const CodingApp = codingPlugin.app("app");

/** The address face that keeps the coding app drawing (`?app=p4.coding.app`). */
export const APP: Face = { kind: "app", app: CodingApp };
