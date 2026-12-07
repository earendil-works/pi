// `ManageDialog` (target §18): What is here, or Share of the workspace or of one thing there, in a sheet: Elanor's
// modal on a wide viewport, a full-screen drawer on a phone; Back closes it first (with any sheet opened inside it: the
// open sheets are one history entry, target §21). A target opened from inside it (a row's name) goes to the host the
// dialog was opened in; its navigation takes the open sheets' entry, so the history ends on the target with no sheet
// entry under it.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { Share, SheetFrame, useLocate, useMessages, useNames, WhatIsHere } from "@earendil-works/p4/v1/web";
import { useDialog } from "./dialog.ts";
import { page } from "./page-messages.ts";

/** What is here in `workspace`, or Share of it (of `thing` there, when given). */
export function ManageDialog(
	props: { readonly workspace: WorkspaceId; readonly onClose: () => void } & (
		| { readonly part: "what" }
		| { readonly part: "share"; readonly thing?: ThingId }
	),
) {
	const { t } = useMessages(page);
	const names = useNames();
	const { sheet, open } = useDialog(props.onClose);
	const thing = props.part === "share" ? props.thing : undefined;
	const located = useLocate(thing === undefined ? undefined : { workspace: props.workspace, thing });
	if (!open) return null;
	const named =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? names.thing(located.row.kind, located.row.name)
			: undefined;
	const title = props.part === "what" ? t("whatIsHere") : named === undefined ? t("share") : t("shareOf", named);
	return (
		<SheetFrame onClose={sheet.close} title={title}>
			<div data-things-manage={props.part}>
				{props.part === "what" ? (
					<WhatIsHere workspace={props.workspace} />
				) : (
					<Share thing={thing} workspace={props.workspace} />
				)}
			</div>
		</SheetFrame>
	);
}
