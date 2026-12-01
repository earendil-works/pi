// The view host a component asks to show another target (target §18, §21): `useViewHost().openTarget(target, face?)`.
// A view never writes the address itself; whoever shows it does: the page navigates to the target's own address, Super
// Admin opens or focuses a tab, an app shows it in its main area. A host showing its own parts provides its own
// (`ViewHostProvider`); with none above, the page host's default navigates. Named apart from Chord React's
// `useHost`/`HostProvider`, which `/v1/web` re-exports and which mean a Chord host (where code runs). Browser only.

import { createContext, useContext } from "react";
import { navigate, type Target, targetPath } from "./route.ts";

/** What a view host does for the parts it shows: show another target, in its view or its Settings face. */
export type ViewHost = {
	/** Shows `target` where this host shows targets: its view (the default), or its Settings face. */
	openTarget(target: Target, face?: "view" | "settings"): void;
};

/** The page's host: navigates (a history step) to the target's own address, `/settings` for the Settings face. */
export const PAGE_HOST: ViewHost = {
	openTarget: (target, face) => navigate(targetPath(target, face === "settings" ? SETTINGS : undefined)),
};

/** The Settings face, as `targetPath` takes it. */
const SETTINGS = { kind: "settings" } as const;

const ViewHostContext = createContext<ViewHost>(PAGE_HOST);

/** Provides a view host to the parts below it (Super Admin's tabs, an app's main area). */
export const ViewHostProvider = ViewHostContext.Provider;

/** The nearest view host: a provider's above, else the page host's default. */
export function useViewHost(): ViewHost {
	return useContext(ViewHostContext);
}
