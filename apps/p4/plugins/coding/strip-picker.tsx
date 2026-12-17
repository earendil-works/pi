// One phone strip action: a content-sized bottom sheet, owned by its trigger so it closes on widening or when the
// last choice disappears. Unlike the full-screen SheetFrame, the sheet leaves the session in sight above its rows.

import { Drawer, IconButton, Stack } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { CommandScopeProvider, useOverlayCommandScope } from "@earendil-works/p4/v1/web/kit";
import type { ReactElement, ReactNode } from "react";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import styles from "./strip-picker.module.css";

type Choices = (choose: (pick: AddPick) => void) => ReactNode;

/** A strip button and its sheet of choices, handing a pick to the area without a desktop group. */
export function StripPicker({
	title,
	trigger,
	onAdd,
	children,
}: {
	readonly title: string;
	readonly trigger: ReactElement;
	readonly onAdd: (pick: AddPick) => void;
	readonly children: Choices;
}) {
	const sheet = useSheet();
	function choose(pick: AddPick) {
		// Close first: between views the area replaces the entry *under* the sheet. A placed frame never navigates.
		sheet.close();
		onAdd(pick);
	}
	return (
		<Drawer.Root open={sheet.isOpen("pick")} onOpenChange={(open) => (open ? sheet.open("pick") : sheet.close())}>
			<Drawer.Trigger aria-label={title} className={styles.action} render={trigger} />
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport>
					<ChoicesSheet title={title} choose={choose}>
						{children}
					</ChoicesSheet>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

/** Only an open picker holds an overlay command scope and draws its rows. */
function ChoicesSheet({
	title,
	choose,
	children,
}: {
	readonly title: string;
	readonly choose: (pick: AddPick) => void;
	readonly children: Choices;
}) {
	const { t } = useMessages(messages);
	const scope = useOverlayCommandScope();
	return (
		<Drawer.Popup className={styles.sheet} ref={scope.ref}>
			<Stack align="center" direction="row" gap="auto">
				<Drawer.Title>{title}</Drawer.Title>
				<Drawer.Close render={<IconButton aria-label={t("close")} className={styles.action} data-sheet-close="" />}>
					<CloseIcon />
				</Drawer.Close>
			</Stack>
			<div className={styles.choices}>
				<CommandScopeProvider scope={scope}>{children(choose)}</CommandScopeProvider>
			</div>
		</Drawer.Popup>
	);
}
