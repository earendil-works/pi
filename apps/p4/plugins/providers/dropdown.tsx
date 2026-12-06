// Elanor's `Dropdown` parts in Ramiz's look (p3's max-roam), for the model picker's thinking level: a popup on a
// surface with a border, its list scrolling with padding around the items, the highlights of an item on that surface,
// and `ItemCheck`, a check at the end of the chosen item in place of Elanor's `ItemIndicator` (a radio frame). The
// trigger is Elanor's own (`variant="ghost"`); every other part is used as Elanor has it. `searchable-dropdown.tsx`
// shares the scroll area, the offset, the check and the class joining.

import {
	Dropdown,
	type DropdownItemProps,
	type DropdownListProps,
	type DropdownPopupProps,
	type DropdownPositionerProps,
	ScrollArea,
} from "@earendil-works/elanor-react";
import { CheckIcon } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./dropdown.module.css";

/** A Base UI part's class: a name, or a function of the part's state. */
type ClassName<State> = string | ((state: State) => string | undefined) | undefined;

/** The part's own class joined with the caller's, which Base UI may give as a function of the part's state. */
export function withClass<State>(own: string | undefined, className: ClassName<State>): ClassName<State> {
	if (typeof className === "function") return (state) => [own, className(state)].filter(Boolean).join(" ");
	return [own, className].filter(Boolean).join(" ") || undefined;
}

/** The space between a trigger and its popup, in pixels: `semantic.dimension.space.gap.x-small`. */
export const POPUP_OFFSET = 4;

/** Elanor's `Dropdown.Positioner`, a little apart from the trigger. */
export function Positioner({ sideOffset = POPUP_OFFSET, ...props }: DropdownPositionerProps) {
	return <Dropdown.Positioner {...props} sideOffset={sideOffset} />;
}

/**
 * Elanor's `Dropdown.Popup` on a surface with a border, which sets it off from the page in the dark scheme too; at least
 * a readable width whatever the trigger's, and no taller than a short list.
 */
export function Popup({ className, ...props }: DropdownPopupProps) {
	return <Dropdown.Popup {...props} className={withClass(styles.popup, className)} />;
}

/**
 * The scroll area of a popup's list: the list is as tall as its items and this scrolls, with Elanor's scrollbar. Not a
 * stop of its own for the keyboard: the list moves the highlight, which scrolls into view.
 */
export function ListScrollArea({ children }: { readonly children: ReactNode }) {
	return (
		<ScrollArea.Root className={styles.scroll}>
			<ScrollArea.Viewport tabIndex={-1}>
				<ScrollArea.Content className={styles.scrollContent} style={{ minWidth: 0 }}>
					{children}
				</ScrollArea.Content>
			</ScrollArea.Viewport>
			<ScrollArea.Scrollbar>
				<ScrollArea.Thumb />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	);
}

/** Elanor's `Dropdown.List` in a `ListScrollArea`, with padding around the items. */
export function List({ className, ...props }: DropdownListProps) {
	return (
		<ListScrollArea>
			<Dropdown.List {...props} className={withClass(styles.list, className)} />
		</ListScrollArea>
	);
}

/** Elanor's `Dropdown.Item`, with the highlights of an item on the popup's surface. */
export function Item({ className, ...props }: DropdownItemProps) {
	return <Dropdown.Item {...props} className={withClass(styles.item, className)} />;
}

/**
 * A check at the end of the chosen item: put it last in an item of this file's or `searchable-dropdown.tsx`'s. Every
 * item keeps its room, so the text does not move with the choice; CSS shows it only on the item's `data-selected`.
 */
export function ItemCheck() {
	return (
		<span aria-hidden="true" className={styles.check} data-providers-check="">
			<CheckIcon />
		</span>
	);
}
