// Make group (target §10, §20; a place's Share, Pi's included): the make step's frame for a group managed by this
// place: the group's icon, its name as the title renamed in place ("Group" to begin with), "Group · managed by <place>",
// a line saying who manages it, and Role here (Participant by default) so the group shows in Share at once. Make makes
// the group (`Workspace.makeGroup`), then gives it the role here (`setRole`), then opens the group's page while the
// sheet is still open (after Back it opens nothing; the role is still given). A refused role leaves the group made: the
// sheet says why, and Make gives way to a link to the group's page (its role row there sets one), so it is never made
// twice.

import { Button, ButtonLink, Text } from "@earendil-works/elanor-react";
import { type GroupId, RUNGS, type Rung, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	GroupIcon,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useLinks,
	useMessages,
	useNames,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { useRef, useState } from "react";
import { NameInPlace } from "./add-thing.tsx";
import { ErrorLine } from "./error-line.tsx";
import makeStyles from "./make-step.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { INFO } from "./workspace-info.ts";

/** The Make group sheet of `workspace` (see the file's head). */
export function MakeGroup({ workspace, onClose }: { readonly workspace: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const links = useLinks();
	// Whether the sheet is still open: a make answered after Back opens nothing.
	const live = useRef(true);
	const { sheet, open } = useDialog(() => {
		live.current = false;
		onClose();
	});
	const held = useWorkspace(workspace, INFO);
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const names = useNames();
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	const [name, setName] = useState(t("groupName"));
	const [role, setRole] = useState<Rung>("participant");
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	// The group made, once it is: its role refused, the sheet links to it instead of making another.
	const [made, setMade] = useState<GroupId | undefined>(undefined);
	if (!open) return null;
	const trimmed = name.trim();
	const go = async () => {
		let group: GroupId | undefined;
		const result = await action.run(async (ctx) => {
			if (share === undefined) return;
			group = await share.makeGroup({ name: trimmed }, ctx);
			await share.setRole({ party: { kind: "group", group }, role, extras: [] }, ctx);
		});
		if (group === undefined) return;
		if (result.kind === "failed") setMade(group);
		else if (live.current) links.open({ kind: "group", workspace, group });
	};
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
					{made === undefined ? (
						<Button
							data-things-make-group-go=""
							disabled={share === undefined || trimmed === "" || action.pending}
							onClick={go}
						>
							{t("make")}
						</Button>
					) : (
						<ButtonLink
							data-things-make-group-made={made}
							href={links.href({ kind: "group", workspace, group: made })}
						>
							{t("openGroup")}
						</ButtonLink>
					)}
				</div>
			</div>
		</SheetFrame>
	);
}
