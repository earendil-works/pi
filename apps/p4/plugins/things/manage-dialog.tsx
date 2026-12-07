// `ManageDialog` (target §18): What is here, or one thing's Share dialog (its Who may table), in a sheet: Elanor's
// modal on a wide viewport, a full-screen drawer on a phone; Back closes it first. A target opened from inside it (a
// row's name) goes to the host the dialog was opened in; its navigation takes the open sheets' entry, so the history
// ends on the target with no sheet entry under it.

import type { ThingOrWorkspaceId, WorkspaceId } from "@earendil-works/p4/v1";
import { ShareAndTicks, SheetFrame, useMessages, WhatIsHere } from "@earendil-works/p4/v1/web";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";

/** What is here in `workspace`, or the Share dialog of `thing` there. */
export function ManageDialog(
	props: { readonly workspace: WorkspaceId; readonly onClose: () => void } & (
		| { readonly part: "what" }
		| { readonly part: "share"; readonly thing: ThingOrWorkspaceId }
	),
) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(props.onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={props.part === "what" ? t("whatIsHere") : t("whoMay")}>
			<div data-things-manage={props.part}>
				{props.part === "what" ? (
					<WhatIsHere workspace={props.workspace} />
				) : (
					<ShareAndTicks thing={props.thing} workspace={props.workspace} />
				)}
			</div>
		</SheetFrame>
	);
}
