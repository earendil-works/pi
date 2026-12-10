// What the chrome's frame (`frame.tsx`) tells the chrome's parts an app places in its own bar or drawer (`AppSwitcher`,
// `ChromeMenu`): the page it draws (`ShownPage`), so they draw what the chrome's bar would, wherever the app puts them;
// whether the app's own bar is drawn now (`OwnBar`, with the Plugins chip's state: none under the chrome's bar, while
// the chrome is hidden or after the app's view failed), so they draw only then; and whether the app places the account
// itself (`OwnAccount`, `useOwnAccount`), so the chrome's bar and `ChromeMenu` leave it out.

import type { PageShown } from "@earendil-works/p4/v1/web";
import { createContext, useContext } from "react";
import type { ChipState } from "./chip-state.ts";

/** The page the frame draws; `undefined` outside the chrome's frame. */
export const ShownPage = createContext<PageShown | undefined>(undefined);

/** What an app's own bar gets from the frame (the Plugins chip's state); `undefined`: no own bar is drawn now. */
export const OwnBar = createContext<{ readonly chip: ChipState } | undefined>(undefined);

/**
 * Whether the app drawing the page places the account itself (`appView`'s `account: "own"`) while its view draws; set
 * by the frame, `false` outside it.
 */
export const OwnAccount = createContext(false);

/** Whether the account is the app's to place now (see `OwnAccount`). */
export function useOwnAccount(): boolean {
	return useContext(OwnAccount);
}
