// What the chrome's frame (`frame.tsx`) tells the chrome's items an app places itself, in the title bar or a drawer
// (`AppSwitcher`, `ChromeMenu`): the page it draws (`ShownPage`), so they draw what the chrome's own items would,
// wherever the app puts them; whether the app's items are drawn now (`OwnBar`, with the Plugins chip's state: none
// where the chrome puts its own items, while the chrome is hidden or after the app's view failed), so they draw only
// then.

import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import type { PageShown } from "@earendil-works/p4/v1/web/kit";
import { createContext } from "react";

/** The page the frame draws; `undefined` outside the chrome's frame. */
export const ShownPage = createContext<PageShown | undefined>(undefined);

/** What an app placing the chrome's items gets from the frame (the Plugins chip's state); `undefined`: none now. */
export const OwnBar = createContext<{ readonly chip: PluginsStatus } | undefined>(undefined);
