// The components plugins offer each other as typed tokens (target §18, "A component's token is a component"): a token
// (`ComponentToken`, made by `/v1/web`'s `plugin(...).component` through `defineComponent`) is a React component that
// renders the implementation the `Components` registry has for it; `componentOf` pairs a token with its
// implementation, `useComponent` reads it. Browser only: `/v1/web` exports the author's names, `/v1/web/kit` the
// token's and entry's types.

import { defineRegistry, type TableItem } from "@earendil-works/chord";
import { useRegistry } from "@earendil-works/chord/react";
import { type ComponentType, createElement, type FunctionComponent, type ReactNode, useEffect } from "react";
import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** A component a plugin offers others to place, named once, with the props it takes (`defineComponent`). */
export type ComponentToken<Props> = { readonly name: string; readonly "~props"?: (props: Props) => Props };

/**
 * Defines a component named `name`: its name and, by type, its props. The token is a component too: `<Settings
 * target={target} />` renders the implementation `Components` has for it, nothing while none does;
 * `useComponent(Settings)` gives that implementation itself. Plugins declare theirs through `plugin(...).component`.
 */
export function defineComponent<Props extends object>(name: string): ComponentToken<Props> & FunctionComponent<Props> {
	const Placed = (props: Props): ReactNode => {
		const Component = useComponent(token);
		return Component === undefined ? null : createElement(Component, props);
	};
	// A function's own `name` is the component's; the token's is the registry's key.
	Object.defineProperty(Placed, "name", { value: name });
	Placed.displayName = name;
	const token: ComponentToken<Props> & FunctionComponent<Props> = Placed;
	return token;
}

/**
 * One component and its implementation, as `Components` takes it (`componentOf` makes one with the types checked);
 * `replaces`: it replaces the token's other implementations, whatever their place in plugin order.
 */
export type ComponentEntry = {
	readonly token: ComponentToken<never>;
	readonly component: ComponentType<never>;
	readonly replaces?: true;
};

/**
 * `component` as the component `token`: the props are the token's. With `{ replaces: true }` it is used in place of the
 * token's other implementations, whatever their place in plugin order (a second plugin replacing it is reported).
 */
export function componentOf<Props>(
	token: ComponentToken<Props>,
	component: ComponentType<Props>,
	options: { readonly replaces?: true } = {},
): ComponentEntry {
	// A component's props are its token's by construction; the registry keeps them erased.
	const entry = options.replaces === true ? { token, component, replaces: true } : { token, component };
	return entry as unknown as ComponentEntry;
}

/**
 * The components every plugin offers: a plugin contributes its list. Per token, the first implementation contributed
 * with `replaces` by plugin name wins, else the first plain one; a second of either kind is reported.
 */
export const Components = defineRegistry<readonly ComponentEntry[], ReadonlyMap<string, TableItem<ComponentEntry>>>(
	"pi.components",
	{ version: 1 },
);

/**
 * The implementation of `token`, or `undefined` while no plugin offers it, and for a token the running page does not
 * have (reported once per mount): a plugin built against a newer API than this page's base, whose token is undefined
 * here.
 */
export function useComponent<Props>(token: ComponentToken<Props>): ComponentType<Props> | undefined {
	const components = useRegistry(Components);
	// Trust boundary: version skew between a plugin and the page's base, which the types cannot see.
	const missing = (token as ComponentToken<Props> | undefined) === undefined;
	useEffect(() => {
		if (missing)
			reportError(
				"p4 web: a component this page's base does not have (restart the server)",
				undefined,
				BACKGROUND_CONTEXT,
			);
	}, [missing]);
	if (missing) return undefined;
	// The entry was registered for this token's name with its props (`componentOf`).
	return components?.get(token.name)?.value.component as ComponentType<Props> | undefined;
}
