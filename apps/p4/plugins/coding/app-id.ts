// The coding app's id and the face that keeps it in an address the app writes (a rail row's, a made session's).

import type { Face } from "@earendil-works/p4/v1/web";

/** The coding app's id (`appView`'s `app`). */
export const CODING_APP = "coding.app";

/** The address face that keeps the coding app drawing (`?app=coding.app`). */
export const APP: Face = { kind: "app", app: CODING_APP };
