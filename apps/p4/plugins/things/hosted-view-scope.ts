// Whether a component renders inside a hosted view (`HostedView`: a Super Admin tab's face, an app's session pane) or
// in the page's top view: what the page's own parts that belong to the top view alone ask, as the top bar's slot does
// (only the top view's controls fill the phone's "This tab"; a hosted view's own never join it). `HostedView` marks
// what it renders with `InHostedView`; a replacement of it does the same. Tokens and hooks only: the base bundle
// carries this file, so the page and every facet share its one context.

import { createContext, createElement, type ReactNode, useContext } from "react";

const HostedContext = createContext(false);

/** Whether this component renders inside a hosted view; `false` in the page's top view. */
export function useHostedView(): boolean {
	return useContext(HostedContext);
}

/** Marks `children` as rendering inside a hosted view (`HostedView` around the view it shows). */
export function InHostedView({ children }: { readonly children: ReactNode }) {
	return createElement(HostedContext.Provider, { value: true }, children);
}
