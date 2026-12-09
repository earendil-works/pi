// The page the chrome's frame draws (`frame.tsx`), for the chrome's parts an app places in its own bar or drawer
// (`AppSwitcher`, `ChromeMenu`): they draw what the chrome's bar would, wherever the app puts them; and whether the app
// drawing it places the account itself (`useOwnAccount`), so the chrome's bar and `ChromeMenu` leave it out.

import type { PageShown } from "@earendil-works/p4/v1/web";
import { createContext, useContext } from "react";

/** The page the frame draws; `undefined` outside the chrome's frame. */
export const ShownPage = createContext<PageShown | undefined>(undefined);

/** Whether the page is drawn by an app that places the account itself (`appView`'s `account: "own"`). */
export function useOwnAccount(): boolean {
	const page = useContext(ShownPage);
	return page?.kind === "app" && page.app.account === "own";
}
