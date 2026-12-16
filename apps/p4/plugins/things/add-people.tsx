// Share's Add access step: one recipient and one role, saved with one `setRole`. Picking a recipient closes its list
// and shows the chosen name. Back returns to the previous step. A party Share lists
// already keeps the plugin roles a row here may hold (`keptExtras`): only the rung changes. Add waits for Share's
// list, whose failure or refusal it shows: only the list read can say the one picked has no row. A session's agents
// given a role outside their session make that session Private in the same commit (target §11, "A setup agent"), so
// the sheet says so before Add; while that is unknown, Add waits.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import type { Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { RUNGS } from "@earendil-works/p4/v1";
import {
	ArrowBackIcon,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWorkspace,
	ValueRow,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { useEffect, useRef, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import makeStyles from "./make-step.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { partyIcon, usePartyLabel } from "./party-label.ts";
import { RECIPIENT_TABS, type Recipient, RecipientPicker, START_RECIPIENT_BROWSE } from "./recipient-picker.tsx";
import { keptExtras } from "./share.ts";
import styles from "./share-rows.module.css";
import type { PluginRoles, ShareTicks } from "./share-ticks.ts";
import { INFO } from "./workspace-info.ts";

type AddPeopleProps = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** Share's parties (its list's hold): one picked who is among them keeps their plugin roles. */
	readonly people: WholeHold<ShareRow>;
	/** The plugin roles offered here (on the thing: its kind's), which a picked party's roles from elsewhere keep. */
	readonly roles: PluginRoles;
	/** Where the row sits: `workspace`, or the thing's home (where the World judges a session's agents' row). */
	readonly home: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
};

/** Add access when the current Share is inline on a Settings page and has no sheet of its own. */
export function AddPeopleDialog({ onClose, ...props }: AddPeopleProps) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPeople")}>
			<AddPeople {...props} onClose={sheet.close} />
		</SheetFrame>
	);
}

/** Grant one recipient access to `workspace` or to `thing` there. The containing Share returns to its list on save. */
export function AddPeople({
	workspace,
	thing,
	home,
	share,
	people,
	roles,
	onClose,
	inSheet = false,
}: AddPeopleProps & { readonly inSheet?: boolean }) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const narrow = useNarrowViewport();
	const action = useAction(share);
	const [picked, setPicked] = useState<Recipient | undefined>();
	const [browse, setBrowse] = useState(START_RECIPIENT_BROWSE);
	const [role, setRole] = useState<Rung>("viewer");
	const backButton = useRef<HTMLButtonElement>(null);
	const backStep = picked !== undefined ? "recipient" : browse.place !== undefined ? "workspace" : "share";
	useEffect(() => {
		if (inSheet || backStep !== "share") backButton.current?.focus();
	}, [backStep, inSheet]);
	const row = picked?.row;
	const recipient = row === undefined ? "" : label(row.party, row.name);
	const session = row?.party.kind === "agent" && row.party.session !== home ? row.party.session : undefined;
	const privacy = useWorkspace(session, INFO);
	const info = privacy.kind === "ready" ? privacy.held.data.info : undefined;
	// No extra hold for people or groups. If the reader can't see the session, warn that it may go Private.
	const warns = session !== undefined && !(info?.present === true && info.private);
	const privacyUnknown = session !== undefined && (privacy.kind === "loading" || privacy.kind === "failed");
	const save = () => {
		if (row === undefined || people.kind !== "ready") return;
		return action.run(async (ctx) => {
			const listed = people.rows.find((each) => each.partyKey === row.partyKey);
			const offered = row.party.kind === "agent" ? roles.agents : roles.people;
			await share.setRole(
				{
					party: row.party,
					role,
					extras: listed === undefined ? [] : keptExtras(listed, offered),
					...(thing === undefined ? {} : { thing }),
				},
				ctx,
			);
			onClose();
		});
	};
	const back = () => {
		if (backStep === "recipient") setPicked(undefined);
		else if (backStep === "workspace") setBrowse({ ...browse, place: undefined });
		else onClose();
	};
	const backText =
		backStep === "recipient"
			? browse.place === undefined
				? t("pickerBackToTab", t(RECIPIENT_TABS[browse.tab]))
				: t("pickerBackSessions")
			: backStep === "workspace"
				? t("pickerBackWorkspaces")
				: t("addPeopleBack");
	return (
		<Stack align="stretch" data-things-add-people-sheet="">
			<Stack gap="xSmall">
				<Button
					className={styles.touchTarget}
					data-things-add-back=""
					disabled={action.pending}
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={back}
					ref={backButton}
				>
					{backText}
				</Button>
				{inSheet ? (
					<Heading level={3} size={5}>
						{t("addPeople")}
					</Heading>
				) : null}
			</Stack>
			{picked === undefined ? (
				<RecipientPicker
					autoFocus={!inSheet}
					browse={browse}
					onBrowse={setBrowse}
					onPick={setPicked}
					workspace={workspace}
				/>
			) : (
				<Stack align="stretch" gap="xSmall">
					<Heading level={4} size={6}>
						{t("addPeopleRecipient")}
					</Heading>
					<RowList>
						<ValueRow
							data={{ "data-things-add-recipient": "" }}
							description={picked.description}
							Icon={partyIcon(picked.row.party)}
							label={recipient}
						/>
						<PickRow
							data={{ "data-things-add-role": role }}
							label={t("roleLabel")}
							onPick={action.pending ? undefined : setRole}
							options={RUNGS.map((value) => ({ value, label: t(RUNG_WORD[value]) }))}
							value={role}
						/>
					</RowList>
					{picked.row.party.kind === "agent" ? <RowNote>{t("pickerAgentScope")}</RowNote> : null}
				</Stack>
			)}
			<ErrorLine text={privacy.kind === "failed" ? privacy.error : undefined} />
			{warns ? (
				<RowNote data={{ "data-things-add-agent-private": "" }}>{t("addAgentPrivate", recipient)}</RowNote>
			) : null}
			<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
				<ErrorLine text={action.error} />
				<HoldError hold={people} />
				{row === undefined ? null : (
					<Button
						className={`${styles.submit} ${styles.touchTarget}`}
						data-things-add-go=""
						disabled={people.kind !== "ready" || privacyUnknown}
						onClick={save}
						pending={action.pending}
					>
						{row.party.kind === "agent" && !row.unnamed
							? t("pickerAddSessionAgents", recipient, t(RUNG_WORD[role]))
							: t("addPeopleAs", recipient, t(RUNG_WORD[role]))}
					</Button>
				)}
			</div>
		</Stack>
	);
}
