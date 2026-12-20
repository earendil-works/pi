// ⋯ in the title bar, at its end before the account: the items that don't fit (`title-bar-fold.ts`), listed by their
// menu entries (`TitleBarMenuEntry`) in the bar's order, in a menu under it at every width, as a row's ⋯ menu elsewhere
// in the app. An entry's parts left out come from the folded item's control, which stays mounted, hidden: its
// accessible name as the label, a click on it as the pick. A pick closes the menu first (so a sheet it opens comes
// after). The menu closes too when nothing is left folded.

import { IconButton } from "@earendil-works/elanor-react";
import { Menu, MoreHorizIcon, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { type ComponentType, useEffect } from "react";
import { messages } from "./messages.ts";
import styles from "./title-bar.module.css";
import type { BarItem } from "./title-bar-fold.ts";
import touch from "./top-bar.module.css";

/** ⋯ for the `folded` items in the bar's `form` (a phone's a touch target); hidden while none is folded. */
export function MoreItems({
	folded,
	form,
}: {
	readonly folded: readonly BarItem[];
	readonly form: "desktop" | "phone";
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { open, onOpenChange } = popup;
	useEffect(() => {
		if (open && folded.length === 0) onOpenChange(false);
	}, [open, folded, onOpenChange]);
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("more")}
						className={form === "phone" ? PHONE_MORE : styles.more}
						data-title-bar-more=""
						hidden={folded.length === 0}
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup aria-label={t("more")} data-title-bar-menu="">
						{open
							? entriesOf(folded).map(({ key, id, label, Icon, pick }) => (
									<Menu.Item
										closeOnClick
										data-title-bar-menu-item={id ?? ""}
										icon={Icon === undefined ? undefined : <Icon />}
										key={key}
										onClick={pick}
									>
										{label}
									</Menu.Item>
								))
							: null}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The phone's ⋯'s look: a touch target, as the chrome's own buttons there. */
const PHONE_MORE = `${styles.more} ${touch.touch}`;

/** A folded item as ⋯ lists it: its label, icon and pick, its parts left out taken from its control. */
type Entry = {
	readonly key: string;
	readonly id: string | undefined;
	readonly label: string;
	readonly Icon: ComponentType | undefined;
	readonly pick: () => void;
};

/** The entries of `folded`, read now (each item's latest entry, its control's name as it is). */
function entriesOf(folded: readonly BarItem[]): readonly Entry[] {
	return folded.map((item) => {
		const entry = item.menu();
		const control = item.container.querySelector<HTMLElement>("button, a");
		return {
			key: item.key,
			id: item.id,
			label: entry?.label ?? nameOf(control),
			Icon: entry?.icon,
			pick: entry?.onSelect ?? (() => control?.click()),
		};
	});
}

/** A control's accessible name as its label gives it: its `aria-label`, else its text. */
function nameOf(control: HTMLElement | null): string {
	return control?.getAttribute("aria-label") ?? control?.textContent?.trim() ?? "";
}
