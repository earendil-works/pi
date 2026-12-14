// Whether the person's listings show hidden entries (`hiddenName`: dotfiles but a project's own, a desktop's junk): one
// choice per person and device (a stored page slot), off at first, which every listing on the page follows
// (`useListings`: the Files pane's tree and rows, the folder and file pickers), so a choice made in one holds in the
// others; and the bar at a listing's foot that changes it, sticking to the bottom of what scrolls it.

import { SelectionControlAndLabel, Switch } from "@earendil-works/elanor-react";
import { bool } from "@earendil-works/p4/v1";
import { useMessages, usePageSlot } from "@earendil-works/p4/v1/web";
import styles from "./hidden-files.module.css";
import { messages } from "./messages.ts";
import { filesWeb } from "./web-plugin.ts";

/** Whether listings show hidden entries, on this device (see the file's head). */
export const ShowHidden = filesWeb.pageSlot("show-hidden", { initial: false, stored: { version: 1, schema: bool() } });

/** The bar at a listing's foot: a switch showing hidden entries in every listing (`ShowHidden`). */
export function HiddenFilesBar() {
	const { t } = useMessages(messages);
	const [shown, setShown] = usePageSlot(ShowHidden);
	return (
		<div className={styles.bar} data-files-hidden-bar="">
			<SelectionControlAndLabel
				control={
					<Switch.Root checked={shown} data-files-show-hidden="" onCheckedChange={setShown}>
						<Switch.Thumb />
					</Switch.Root>
				}
			>
				{t("showHidden")}
			</SelectionControlAndLabel>
		</div>
	);
}
