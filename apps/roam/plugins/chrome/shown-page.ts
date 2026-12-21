// The page the chrome's frame draws, for the chrome's parts that read it outside the frame's own props (the app tiles).

import type { PageShown } from "@earendil-works/pi-roam/v1/web/kit";
import { createContext } from "react";

/** The page the frame draws; `undefined` outside the chrome's frame. */
export const ShownPage = createContext<PageShown | undefined>(undefined);
