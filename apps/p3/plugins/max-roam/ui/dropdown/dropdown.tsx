import {
	Dropdown,
	type DropdownItemProps,
	type DropdownListProps,
	type DropdownPopupProps,
	type DropdownPositionerProps,
	type DropdownTriggerProps as ElanorDropdownTriggerProps,
	ScrollArea,
} from "@earendil-works/elanor-react";
import { CheckIcon } from "@earendil-works/p3/v1/web";
import type { ComponentProps, ReactNode } from "react";
import { classes, mergeClassName } from "../utils/class-names.ts";
import styles from "./dropdown.module.css";

export type DropdownTriggerVariant = "field" | "ghost";

export interface DropdownTriggerProps extends Omit<ElanorDropdownTriggerProps, "variant"> {
	/**
	 * `field` is Elanor's trigger: it looks like a form field and fills its container. `ghost` looks like a ghost
	 * button, without a fill until it is hovered or open, and is as wide as its content: for a choice that is part of
	 * a toolbar, not of a form.
	 */
	readonly variant?: DropdownTriggerVariant | undefined;
}

/** Elanor's variant for one of p2 Elanor's: Elanor's own trigger (`default`) is p2 Elanor's `field`. */
export const elanorVariant = (variant: DropdownTriggerVariant): "default" | "ghost" =>
	variant === "ghost" ? "ghost" : "default";

/**
 * Elanor's `Dropdown.Trigger`, its variant named as p2 Elanor names it (`field`, `ghost`), drawn by Elanor. Elanor
 * renders `data-variant` from `variant`; one passed beside it is overwritten.
 */
export function Trigger({ variant = "field", ...props }: DropdownTriggerProps) {
	return <Dropdown.Trigger {...props} variant={elanorVariant(variant)} />;
}

/** The space between a trigger and its popup, in pixels: `semantic.dimension.space.gap.x-small`. */
export const POPUP_OFFSET = 4;

/** Elanor's `Dropdown.Positioner`, with a little space between the trigger and the popup. */
export function Positioner({ sideOffset = POPUP_OFFSET, ...props }: DropdownPositionerProps) {
	return <Dropdown.Positioner {...props} sideOffset={sideOffset} />;
}

/**
 * Elanor's `Dropdown.Popup` on a surface with a border, which sets it off from the page in the dark scheme too. It is
 * at least a readable width whatever the trigger's, and no taller than a short list.
 */
export function Popup({ className, ...props }: DropdownPopupProps) {
	return <Dropdown.Popup {...props} className={mergeClassName(styles.popup, className)} />;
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

/** Elanor's `Dropdown.List` in a `ScrollArea`, with padding around the items. */
export function List({ className, ...props }: DropdownListProps) {
	return (
		<ListScrollArea>
			<Dropdown.List {...props} className={mergeClassName(styles.list, className)} />
		</ListScrollArea>
	);
}

/** Elanor's `Dropdown.Item`, with the highlights of an item on the popup's surface. */
export function Item({ className, ...props }: DropdownItemProps) {
	return <Dropdown.Item {...props} className={mergeClassName(styles.item, className)} />;
}

export type DropdownItemCheckProps = ComponentProps<"span">;

/**
 * A check mark at the end of the selected item: put it last in a `Dropdown.Item`. Every item keeps its place for it,
 * so the items' text does not move with the selection. For a choice among few items; `Dropdown.ItemIndicator`
 * (a radio button or checkbox before the text) is Elanor's alternative, clearer with `multiple`.
 *
 * A plain span, not Base UI's `ItemIndicator`: it needs no part of Base UI the page does not offer (`KINDS.web`), and
 * CSS shows it only on the selected item (the item's `data-selected`, dropdown.module.css).
 */
export function ItemCheck({ className, children, ...props }: DropdownItemCheckProps) {
	return (
		<span {...props} aria-hidden="true" className={classes(styles.check, className)}>
			{children ?? <CheckIcon />}
		</span>
	);
}
