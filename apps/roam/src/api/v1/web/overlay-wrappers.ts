// The popups a plugin draws, as Elanor's with the page's rules (target §18, §21 "Commands and keys"): `Menu`,
// `ContextMenu` and `Popover` are Elanor's namespaces with their `Root` taking `usePopup` (closed when the page traverses,
// and one of the page's open overlays while open and drawn) and their `Popup` drawn as that overlay's modal scope, so a
// key press inside it walks on to the page-level scope, never into the view under it, and handlers inside it run there.
// A root keeps its own open state, or takes the caller's (`popup`, a `usePopup` answer) where the caller opens and
// closes it itself: that state is the one the popup and its overlay follow. A press "outside" on an element no longer
// in the page (a step's row the content replaced at that press) is inside: the popup stays. The root hands its popup's
// link to its own `Popup` alone, so a modal scope drawn elsewhere under the root (a sheet a menu item opens) is an
// overlay of its own. Written with `createElement`: `/v1/web` loads as plain modules. Browser only.

import {
	type ContextMenuRootProps,
	ContextMenu as ElanorContextMenu,
	Menu as ElanorMenu,
	Popover as ElanorPopover,
	type MenuPopupProps,
	type MenuRootProps,
	type PopoverPopupProps,
	type PopoverRootProps,
} from "@earendil-works/elanor-react";
import {
	type ComponentType,
	createContext,
	createElement,
	type Ref,
	useCallback,
	useContext,
	useLayoutEffect,
} from "react";
import { CommandScopeProvider, usePopupCommandScope } from "./command-scope.ts";
import { drawnBy, POPUP_LINK, type Popup, type PopupLink, usePopup } from "./popup.ts";
import { scopesOf } from "./scope-walk.ts";

/**
 * A popup wrapper's root props: Elanor's but the open state, and the caller's `usePopup` answer where it keeps the open
 * state itself.
 */
export type PopupRootProps<P> = Omit<P, "open" | "onOpenChange"> & { readonly popup?: Popup };

/** Elanor's `Menu`, its root taking `usePopup` and its popup a modal scope (see the file's head). */
export const Menu: Omit<typeof ElanorMenu, "Root" | "Popup"> & {
	readonly Root: ComponentType<PopupRootProps<MenuRootProps>>;
	readonly Popup: ComponentType<MenuPopupProps>;
} = { ...ElanorMenu, Root: rootOf(ElanorMenu.Root), Popup: popupOf(ElanorMenu.Popup) };

/** Elanor's `ContextMenu`, its root taking `usePopup` and its popup a modal scope (see the file's head). */
export const ContextMenu: Omit<typeof ElanorContextMenu, "Root" | "Popup"> & {
	readonly Root: ComponentType<PopupRootProps<ContextMenuRootProps>>;
	readonly Popup: ComponentType<MenuPopupProps>;
} = { ...ElanorContextMenu, Root: rootOf(ElanorContextMenu.Root), Popup: popupOf(ElanorContextMenu.Popup) };

/** Elanor's `Popover`, its root taking `usePopup` and its popup a modal scope (see the file's head). */
export const Popover: Omit<typeof ElanorPopover, "Root" | "Popup"> & {
	readonly Root: ComponentType<PopupRootProps<PopoverRootProps>>;
	readonly Popup: ComponentType<PopoverPopupProps>;
} = { ...ElanorPopover, Root: rootOf(ElanorPopover.Root), Popup: popupOf(ElanorPopover.Popup) };

/** The link of the popup a root draws, for its own `Popup` alone. */
const RootLink = createContext<PopupLink | undefined>(undefined);

/** What a Base UI root tells with a change of its open state. */
type OpenChange = { readonly reason: string; readonly event: Event };

/** A root drawing `Root` with the popup's open state, its popup's overlay open only while it draws it. */
function rootOf<P extends object>(Root: ComponentType<P>): ComponentType<PopupRootProps<P>> {
	return function PopupRoot({ popup: given, ...props }: PopupRootProps<P>) {
		const own = usePopup();
		const popup = given ?? own;
		const link = popup[POPUP_LINK];
		useLayoutEffect(() => (link === undefined ? undefined : drawnBy(link)), [link]);
		const { onOpenChange } = popup;
		const changed = useCallback(
			(open: boolean, details: OpenChange) => {
				// Check before telling even a caller's own callback (it may act on the open itself).
				if (open ? details.event.timeStamp < scopesOf(window).traversed : pressedReplaced(details)) return;
				onOpenChange(open, details);
			},
			[onOpenChange],
		);
		// The rest of `P` less its open state, with the popup's: `P`, which the compiler can't see of a generic.
		const rootProps = { ...props, open: popup.open, onOpenChange: changed } as unknown as P;
		return createElement(RootLink, { value: link }, createElement(Root, rootProps));
	};
}

/** Whether a close is a press "outside" on an element no longer in the page (see the file's head). */
function pressedReplaced(details: OpenChange): boolean {
	// A DOM event's target: a trust boundary of the browser's.
	return (
		details.reason === "outside-press" && details.event.target instanceof Node && !details.event.target.isConnected
	);
}

/** A popup drawing `Popup` as its root's popup's modal scope. */
function popupOf<P extends { readonly ref?: Ref<HTMLDivElement> | undefined }>(
	Popup: ComponentType<P>,
): ComponentType<P> {
	return function ScopedPopup(props: P) {
		const link = useContext(RootLink);
		const scope = usePopupCommandScope(link?.overlay);
		const { ref: theirs } = props;
		const ref = useCallback(
			(element: HTMLDivElement | null) => {
				const unmark = scope.ref(element);
				const unref = passed(theirs, element);
				// A ref callback answering a cleanup is never called with `null`: the cleanup passes it on.
				return () => {
					unmark?.();
					unref();
				};
			},
			[scope, theirs],
		);
		return createElement(CommandScopeProvider, { scope }, createElement(Popup, { ...props, ref }));
	};
}

/** Gives `element` to the caller's own ref, if any; answers what undoes it (its callback's own cleanup where it has one). */
function passed(ref: Ref<HTMLDivElement> | undefined, element: HTMLDivElement | null): () => void {
	if (typeof ref === "function") {
		const cleanup = ref(element);
		return typeof cleanup === "function" ? cleanup : () => ref(null);
	}
	if (ref === undefined || ref === null) return () => {};
	ref.current = element;
	return () => {
		ref.current = null;
	};
}
