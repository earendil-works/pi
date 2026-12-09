// Make group (target §10, §20; a place's Share, Pi's included): the make step's frame for a group managed by this
// place: the group's icon, its name as the title renamed in place ("Group" to begin with), "Group · managed by <place>",
// a line saying who manages it, and Role here (Participant by default) so the group shows in Share at once. Make makes
// the group (`Workspace.makeGroup`), then gives it the role here (`setRole`), then opens the group's page; a refused
// role leaves the group made, its page opening all the same (its role row there sets one).

import { Button, Text } from "@earendil-works/elanor-react";
import { type GroupId, type Rung, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	useNames,
	useNarrowViewport,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { NameInPlace } from "./add-thing.tsx";
import { useDialog } from "./dialog.ts";
import { ErrorLine } from "./error-line.tsx";
import makeStyles from "./make-step.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { RUNGS } from "./rungs.ts";

/** The Make group sheet of `workspace` (see the file's head). */
export function MakeGroup({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const host = useViewHost();
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace);
	const share = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const names = useNames();
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const [name, setName] = useState(t("groupName"));
	const [role, setRole] = useState<Rung>("participant");
	const action = useAction();
	if (!open) return null;
	const trimmed = name.trim();
	const go = () =>
		action.run(async (ctx) => {
			if (share === undefined) return;
			const group: GroupId = await share.makeGroup({ name: trimmed }, ctx);
			// The group is made: a refused role here still opens its page, where its role row sets one.
			await share.setRole({ party: { kind: "group", group }, role, extras: [] }, ctx).catch(() => undefined);
			host.openTarget({ kind: "group", workspace, group });
		});
	return (
		<SheetFrame onClose={sheet.close} title={t("makeGroup")}>
			<div className={makeStyles.step} data-things-make-group={workspace}>
				<div className={makeStyles.head}>
					<span className={makeStyles.kindIcon}>
						<GroupIcon />
					</span>
					<div className={makeStyles.headText}>
						<NameInPlace onChange={setName} value={name} />
						<Text className={makeStyles.line}>{t("groupManagedBy", place)}</Text>
					</div>
				</div>
				<Text className={makeStyles.line}>{t("groupNote", place)}</Text>
				<RowList>
					<PickRow
						data={{ "data-things-make-group-role": role }}
						label={t("roleHere")}
						onPick={setRole}
						options={RUNGS.map((rung) => ({ value: rung, label: t(RUNG_WORD[rung]) }))}
						value={role}
					/>
				</RowList>
				<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
					<ErrorLine text={action.error} />
					{trimmed === "" ? (
						<Text className={makeStyles.missing} data-things-make-missing="">
							{t("nameMissing")}
						</Text>
					) : null}
					<Button
						data-things-make-group-go=""
						disabled={share === undefined || trimmed === "" || action.pending}
						onClick={go}
					>
						{t("make")}
					</Button>
				</div>
			</div>
		</SheetFrame>
	);
}
