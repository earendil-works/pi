// The coding app's id and the face that keeps it in an address the app writes (a rail row's, a made session's).

import type { ViewId } from "@earendil-works/p4/v1";
import type { Face } from "@earendil-works/p4/v1/web";
import { codingPlugin } from "./plugin.ts";

/** The coding app's id (`appView`'s `app`): made here, where the app's registration and its addresses take it. */
export const CODING_APP = codingPlugin.app("app");

/** The address face that keeps the coding app drawing (`?app=coding.app`). */
export const APP: Face = { kind: "app", app: CODING_APP };
