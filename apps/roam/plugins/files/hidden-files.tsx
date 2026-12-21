// Whether the person's listings show hidden entries (`hiddenName`: dotfiles but a project's own, a desktop's junk): one
// choice per person and device (a stored page slot), off at first, which every listing on the page follows
// (`useListings`: the Files pane's tree and rows, the folder and file pickers), so a choice made in one holds in the
// others; changed by an item of a listing's "…" menu (`ShowHiddenItem`: the Files pane's folder menu on a desktop;
// `HiddenMenu` on a phone, where "Upload here…" is a row, and in the pickers).

import { IconButton, type IconButtonDensity } from "@earendil-works/elanor-react";
import { bool } from "@earendil-works/pi-roam/v1";
import {
	Menu,
	MoreHorizIcon,
	useMessages,
	usePageSlot,
	usePopup,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import { filesWeb } from "./web-plugin.ts";

/** Whether listings show hidden entries, on this device (see the file's head). */
export const ShowHidden = filesWeb.pageSlot("show-hidden", { initial: false, stored: { version: 1, schema: bool() } });

/** A menu's item turning hidden entries on or off in every listing (`ShowHidden`), worded as what it does. */
export function ShowHiddenItem() {
	const { t } = useMessages(messages);
	const [shown, setShown] = usePageSlot(ShowHidden);
	return (
		<Menu.Item
			data-files-show-hidden={shown ? "shown" : "hidden"}
			icon={shown ? <VisibilityOffIcon /> : <VisibilityIcon />}
			onClick={() => setShown(!shown)}
		>
			{t(shown ? "hideHidden" : "showHidden")}
		</Menu.Item>
	);
}

/** A "…" menu holding `children` (a pane's own items), then `ShowHiddenItem`, beside the crumbs of folder `name`. */
export function HiddenMenu({
	density = "compact",
	name,
	children,
}: {
	readonly density?: IconButtonDensity;
	readonly name: string;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("folderMenu", name)}
						data-files-listing-menu=""
						density={density}
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{children}
						<ShowHiddenItem />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
