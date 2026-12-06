// Elanor's `SearchableDropdown` parts in Ramiz's look (p3's max-roam), for the model picker's model list: the popup as
// `dropdown.tsx`'s, keeping the size it opened with; the search with its placeholder drawn after the search icon, in
// line with the items; the empty line where the first item would be; the list scrolling with padding; the items'
// highlights on the popup's surface. The trigger and every other part are Elanor's own; `ItemCheck` is
// `dropdown.tsx`'s.

import {
	SearchableDropdown,
	type SearchableDropdownEmptyProps,
	type SearchableDropdownInputGroupProps,
	type SearchableDropdownInputProps,
	type SearchableDropdownItemProps,
	type SearchableDropdownListProps,
	type SearchableDropdownPopupProps,
	type SearchableDropdownPositionerProps,
} from "@earendil-works/elanor-react";
import styles from "./dropdown.module.css";
import { ListScrollArea, POPUP_OFFSET, withClass } from "./dropdown.tsx";

/** Elanor's `SearchableDropdown.Positioner`, a little apart from the trigger. */
export function Positioner({ sideOffset = POPUP_OFFSET, ...props }: SearchableDropdownPositionerProps) {
	return <SearchableDropdown.Positioner {...props} sideOffset={sideOffset} />;
}

/**
 * Elanor's `SearchableDropdown.Popup`, looking and sized as `dropdown.tsx`'s, its list scrolling below the search. It
 * keeps the size it opens with while the search narrows the list, so the search stays where it is: a popup that opens
 * upwards would otherwise shrink towards its trigger.
 */
export function Popup({ ref, className, ...props }: SearchableDropdownPopupProps) {
	const keepSize = (element: HTMLDivElement | null) => {
		if (element !== null) {
			// Never more than the popup may be (dropdown.module.css): the list is measured before it is limited.
			element.style.minBlockSize = `min(${element.offsetHeight}px, 20rem, var(--available-height))`;
			element.style.minInlineSize = `min(${element.offsetWidth}px, var(--available-width))`;
		}
		if (typeof ref === "function") ref(element);
		else if (ref) ref.current = element;
	};
	return <SearchableDropdown.Popup {...props} ref={keepSize} className={withClass(styles.popup, className)} />;
}

/**
 * Elanor's `SearchableDropdown.InputGroup` with more room around the search, in line with the items below. Its search
 * icon belongs to `Input`'s drawn placeholder: both show while the search is empty, over the input, which starts where
 * the icon does; the caret and what is typed start where the items' text does.
 */
export function InputGroup({ className, ...props }: SearchableDropdownInputGroupProps) {
	return <SearchableDropdown.InputGroup {...props} className={withClass(styles.inputGroup, className)} />;
}

/**
 * Elanor's `SearchableDropdown.Input` for `InputGroup`: its placeholder drawn after the group's search icon, over the
 * input (the input's own is there for assistive technology, unseen).
 */
export function Input({ className, placeholder, ...props }: SearchableDropdownInputProps) {
	return (
		<>
			{placeholder === undefined ? null : (
				<span aria-hidden="true" className={styles.placeholder}>
					{placeholder}
				</span>
			)}
			<SearchableDropdown.Input
				{...props}
				className={withClass(styles.input, className)}
				placeholder={placeholder}
			/>
		</>
	);
}

/** Elanor's `SearchableDropdown.Empty`, where the first item would be. */
export function Empty({ className, ...props }: SearchableDropdownEmptyProps) {
	return <SearchableDropdown.Empty {...props} className={withClass(styles.empty, className)} />;
}

/** Elanor's `SearchableDropdown.List` in a scroll area, with padding around the items. */
export function List({ className, ...props }: SearchableDropdownListProps) {
	return (
		<ListScrollArea>
			<SearchableDropdown.List {...props} className={withClass(styles.list, className)} />
		</ListScrollArea>
	);
}

/** Elanor's `SearchableDropdown.Item`, with the highlights of an item on the popup's surface. */
export function Item({ className, ...props }: SearchableDropdownItemProps) {
	return <SearchableDropdown.Item {...props} className={withClass(styles.item, className)} />;
}
