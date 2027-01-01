// `ManageDialog` (target §18): Share of the workspace or of one thing there, in a sheet titled with its name, so a
// session is never shared for a thing in it.
// The open sheets are one history entry (target §21): a target opened from inside goes to the host the dialog was
// opened in and takes that entry, so the history ends on the target with no sheet entry under it.

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { locatedThing, Share, SheetFrame, useLocate, useMessages, useNames } from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
import { page } from "./page-messages.ts";

/** Share of `workspace` (of `thing` there, when given), in a sheet. */
export function ManageDialog({
	workspace,
	thing,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const { sheet, open } = useDialog(onClose);
	// Share inside holds the same answer: no other read.
	const located = useLocate(
		thing === undefined ? { kind: "workspace", workspace } : { kind: "thing", workspace, thing },
	);
	if (!open) return null;
	const row = locatedThing(located);
	const place = located.kind === "ready" && located.placement === "workspace" ? located.row : undefined;
	const named =
		row !== undefined
			? names.thing(row.kind, row.name)
			: place !== undefined
				? names.place(place.kind, place.name)
				: undefined;
	return (
		<SheetFrame onClose={sheet.close} title={named === undefined ? t("share") : t("shareOf", named)}>
			<div data-things-manage="share">
				<Share inSheet thing={thing} workspace={workspace} />
			</div>
		</SheetFrame>
	);
}
