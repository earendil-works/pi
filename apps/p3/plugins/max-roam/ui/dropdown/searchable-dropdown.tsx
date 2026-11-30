import { SearchableDropdown } from "@earendil-works/elanor-react";
import type { ComponentProps } from "react";

// elanor-react 0.1.1 does not export the SearchableDropdown `*Props` types; each part's props, from the part.
type ElanorTriggerProps = ComponentProps<typeof SearchableDropdown.Trigger>;
type SearchableDropdownEmptyProps = ComponentProps<typeof SearchableDropdown.Empty>;
type SearchableDropdownInputGroupProps = ComponentProps<typeof SearchableDropdown.InputGroup>;
type SearchableDropdownInputProps = ComponentProps<typeof SearchableDropdown.Input>;
type SearchableDropdownItemProps = ComponentProps<typeof SearchableDropdown.Item>;
type SearchableDropdownListProps = ComponentProps<typeof SearchableDropdown.List>;
type SearchableDropdownPopupProps = ComponentProps<typeof SearchableDropdown.Popup>;
type SearchableDropdownPositionerProps = ComponentProps<typeof SearchableDropdown.Positioner>;

import { CheckIcon } from "@earendil-works/p3/v1/web";
import { classes, mergeClassName } from "../utils/class-names.ts";
import styles from "./dropdown.module.css";
import { type DropdownTriggerVariant, elanorVariant, ListScrollArea, POPUP_OFFSET } from "./dropdown.tsx";

export interface SearchableDropdownTriggerProps extends Omit<ElanorTriggerProps, "variant"> {
	/** As `Dropdown.Trigger`'s: `field` (Elanor's) or `ghost`. */
	readonly variant?: DropdownTriggerVariant | undefined;
}

/** Elanor's `SearchableDropdown.Trigger` with `Dropdown.Trigger`'s `variant`. Renders `data-variant`. */
export function Trigger({ variant = "field", className, ...props }: SearchableDropdownTriggerProps) {
	return (
		<SearchableDropdown.Trigger
			{...props}
			data-variant={elanorVariant(variant)}
			className={mergeClassName(styles.trigger, className)}
		/>
	);
}

/** Elanor's `SearchableDropdown.Positioner`, with a little space between the trigger and the popup. */
export function Positioner({ sideOffset = POPUP_OFFSET, ...props }: SearchableDropdownPositionerProps) {
	return <SearchableDropdown.Positioner {...props} sideOffset={sideOffset} />;
}

/**
 * Elanor's `SearchableDropdown.Popup`, looking and sized as `Dropdown.Popup`: its list scrolls below the search. It
 * keeps the size it opens with while the search narrows the list, so the search stays where it is: a popup that
 * opens upwards would otherwise shrink towards its trigger, on a phone under the keyboard.
 */
export function Popup({ ref, className, ...props }: SearchableDropdownPopupProps) {
	const keepSize = (element: HTMLDivElement | null) => {
		if (element) {
			// Never more than the popup may be (dropdown.module.css): the list is measured before it is limited.
			element.style.minBlockSize = `min(${element.offsetHeight}px, 20rem, var(--available-height))`;
			element.style.minInlineSize = `min(${element.offsetWidth}px, var(--available-width))`;
		}
		if (typeof ref === "function") ref(element);
		else if (ref) ref.current = element;
	};
	return <SearchableDropdown.Popup {...props} ref={keepSize} className={mergeClassName(styles.popup, className)} />;
}

/**
 * Elanor's `SearchableDropdown.InputGroup` with more room around the search, in line with the items below. Its
 * search icon belongs to the input's placeholder (`SearchableDropdown.Input` here): both show while the search is
 * empty, over the input, which starts where the icon does; the caret, and what is typed, start where the items' text
 * does. The line under the group stays quiet while the search has the focus, which is whenever the popup is open:
 * the caret shows it.
 */
export function InputGroup({ className, ...props }: SearchableDropdownInputGroupProps) {
	return <SearchableDropdown.InputGroup {...props} className={mergeClassName(styles.inputGroup, className)} />;
}

/**
 * Elanor's `SearchableDropdown.Input` for the `InputGroup` here: its placeholder is drawn after the group's search
 * icon, over the input (the input's own is there for assistive technology, unseen).
 */
export function Input({ className, placeholder, ...props }: SearchableDropdownInputProps) {
	return (
		<>
			{placeholder && (
				<span className={styles.placeholder} aria-hidden="true">
					{placeholder}
				</span>
			)}
			<SearchableDropdown.Input
				{...props}
				placeholder={placeholder}
				className={mergeClassName(styles.input, className)}
			/>
		</>
	);
}

/** Elanor's `SearchableDropdown.Empty`, where the first item would be: its text starts where the items' text does. */
export function Empty({ className, ...props }: SearchableDropdownEmptyProps) {
	return <SearchableDropdown.Empty {...props} className={mergeClassName(styles.empty, className)} />;
}

/** Elanor's `SearchableDropdown.List` in a `ScrollArea`, with padding around the items. */
export function List({ className, ...props }: SearchableDropdownListProps) {
	return (
		<ListScrollArea>
			<SearchableDropdown.List {...props} className={mergeClassName(styles.list, className)} />
		</ListScrollArea>
	);
}

/** Elanor's `SearchableDropdown.Item`, with the highlights of an item on the popup's surface. */
export function Item({ className, ...props }: SearchableDropdownItemProps) {
	return <SearchableDropdown.Item {...props} className={mergeClassName(styles.item, className)} />;
}

export type SearchableDropdownItemCheckProps = ComponentProps<"span">;

/**
 * A check mark at the end of the selected item, as `Dropdown.ItemCheck`: put it last in a `SearchableDropdown.Item`.
 * A plain span, not Base UI's `ItemIndicator` (see `Dropdown.ItemCheck`): CSS shows it only on the selected item.
 */
export function ItemCheck({ className, children, ...props }: SearchableDropdownItemCheckProps) {
	return (
		<span {...props} aria-hidden="true" className={classes(styles.check, className)}>
			{children ?? <CheckIcon />}
		</span>
	);
}
