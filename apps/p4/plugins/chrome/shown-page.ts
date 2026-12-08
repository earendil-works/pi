// The page the chrome's frame draws (`frame.tsx`), for the chrome's parts an app places in its own bar or drawer
// (`AppSwitcher`, `ChromeMenu`): they draw what the chrome's bar would, wherever the app puts them.

import type { PageShown } from "@earendil-works/p4/v1/web";
import { createContext } from "react";

/** The page the frame draws; `undefined` outside the chrome's frame. */
export const ShownPage = createContext<PageShown | undefined>(undefined);
