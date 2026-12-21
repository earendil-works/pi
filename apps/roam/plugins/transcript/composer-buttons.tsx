// The composer's buttons from `ComposerParts` (target §18), beside Send or in the row below the field.
// On a phone at most two show; the rest go into a More menu. A press on a button keeps the focus in the field, so the
// caret stays where it was (`keepFocus` around each entry, `keepFocusOnControls` around the composer's notices, whose
// words still select; the field's own controls have Elanor's): the More menu takes no focus either.

import { Composer, IconButton } from "@earendil-works/elanor-react";
import type { TableItem } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	MoreHorizIcon,
	Popover,
	useMessages,
	useNarrowViewport,
	usePopup,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, useMemo } from "react";
import type { MessageChip } from "./chips.tsx";
import styles from "./composer.module.css";
import { type ComposerButtonProps, type ComposerPart, ComposerParts } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** A button entry of `ComposerParts`. */
type ButtonPart = Extract<ComposerPart, { readonly slot: "controls" | "footer" | "below" }>;

/** How many buttons of a slot a phone shows before the rest go into More. */
const PHONE_BUTTONS = 2;

/** The buttons of `slot`, where the composer writes; renders inside a `Composer.Root`. */
export function ComposerButtons(props: { readonly slot: ButtonPart["slot"]; readonly where: MentionWhere }) {
	const parts = useRegistry(ComposerParts);
	const narrow = useNarrowViewport();
	const actions = Composer.useActions<MessageChip>();
	const { slot, where } = props;
	const buttons = useMemo(() => buttonsOf(parts, slot), [parts, slot]);
	const button = useMemo<ComposerButtonProps>(
		() => ({
			where,
			insert: (value) => {
				actions.insert(typeof value === "string" ? value : [...value], { space: true });
			},
			focus: () => actions.focus({ at: "caret" }),
		}),
		[actions, where],
	);
	if (buttons.length === 0) return null;
	// The row under the frame wraps instead: it has the column's width to itself.
	const shown = narrow && slot !== "below" ? buttons.slice(0, PHONE_BUTTONS) : buttons;
	const more = buttons.slice(shown.length);
	return (
		<>
			{shown.map(({ part, component: Button }) => (
				// biome-ignore lint/a11y/noStaticElementInteractions: no control of its own; it keeps a press on its button from moving the focus.
				<span className={styles.entry} key={part} onMouseDown={keepFocus}>
					<Button {...button} />
				</span>
			))}
			{more.length === 0 ? null : (
				// biome-ignore lint/a11y/noStaticElementInteractions: no control of its own; it keeps a press on More from moving the focus.
				<span className={styles.entry} onMouseDown={keepFocus}>
					<MoreButtons buttons={more} button={button} />
				</span>
			)}
		</>
	);
}

/** The button entries of `slot` in `parts`, in plugin order. */
function buttonsOf(
	parts: ReadonlyMap<string, TableItem<ComposerPart>> | undefined,
	slot: ButtonPart["slot"],
): readonly ButtonPart[] {
	const found: ButtonPart[] = [];
	for (const { value } of parts?.values() ?? []) if (value.slot === slot) found.push(value);
	return found;
}

/**
 * Keeps the focus where it is on a press inside an entry: on mouse down, which browsers also fire after a tap; not on
 * pointer down, whose cancelling suppresses the mouse events a menu's trigger opens on (Elanor's own rule). A press in
 * a text entry of a part's own (a field in its popup) keeps its default.
 */
function keepFocus(event: MouseEvent<HTMLElement>): void {
	// Mouse events target elements, never text nodes.
	const target = event.target as Element;
	if (target.closest("input, textarea, [contenteditable]") !== null) return;
	event.preventDefault();
}

/**
 * Keeps the focus where it is on a press of a control in the composer's notices (a ×, Retry, an action), as `keepFocus`
 * does in an entry; a press on their words keeps its default, so they select with the mouse.
 */
export function keepFocusOnControls(event: MouseEvent<HTMLElement>): void {
	// Mouse events target elements, never text nodes.
	if ((event.target as Element).closest("button, [role='button']") === null) return;
	event.preventDefault();
}

/** A phone's More: the buttons that don't fit, in a popover above the field that leaves the focus in the field. */
function MoreButtons(props: { readonly buttons: readonly ButtonPart[]; readonly button: ComposerButtonProps }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger data-composer-more="" render={<IconButton aria-label={t("more")} hierarchy="tertiary" />}>
				<MoreHorizIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner side="top">
					<Popover.Popup
						className={styles.more}
						data-composer-more-popup=""
						finalFocus={false}
						initialFocus={false}
					>
						{props.buttons.map(({ part, component: Button }) => (
							// A pick closes the menu once the button acted (its click, also a key's, bubbles here after).
							// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: no control of its own; its button is the one (Enter and Space click it).
							<div
								className={styles.moreRow}
								key={part}
								onClick={() => popup.onOpenChange(false)}
								onMouseDown={keepFocus}
							>
								<Button {...props.button} />
							</div>
						))}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
