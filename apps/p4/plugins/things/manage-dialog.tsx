// `ManageDialog` (target §18): Share of the workspace or of one thing there, in a sheet: Elanor's modal on a wide
// viewport, a full-screen drawer on a phone; Back closes it first (with any sheet opened inside it: the open sheets
// are one history entry, target §21). A target opened from inside it (a row's name) goes to the host the dialog was
// opened in; its navigation takes the open sheets' entry, so the history ends on the target with no sheet entry
// under it.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { Share, SheetFrame, useLocate, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useDialog } from "./dialog.ts";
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
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
	if (!open) return null;
	const named =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? names.thing(located.row.kind, located.row.name)
			: undefined;
	return (
		<SheetFrame onClose={sheet.close} title={named === undefined ? t("share") : t("shareOf", named)}>
			<div data-things-manage="share">
				<Share thing={thing} workspace={workspace} />
			</div>
		</SheetFrame>
	);
}
