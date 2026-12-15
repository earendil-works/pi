// Share's Add access step: one recipient and one role, saved with one `setRole`. Picking a recipient closes its list
// and shows the chosen name. Change clears that choice and returns to search. A party Share lists
// already keeps the plugin roles a row here may hold (`keptExtras`): only the rung changes. Add waits for Share's
// list, whose failure or refusal it shows: only the list read can say the one picked has no row. A session's agents
// given a role outside their session make that session Private in the same commit (target §11, "A setup agent"), so
// the sheet says so before Add; while that is unknown, Add waits.

import { Button, Heading, Stack } from "@earendil-works/elanor-react";
import type { PickerRow, Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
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
import { PartyPicker } from "./party-picker.tsx";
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
	const [picked, setPicked] = useState<PickerRow | undefined>(undefined);
	const [role, setRole] = useState<Rung>("viewer");
	const backButton = useRef<HTMLButtonElement>(null);
	const changeButton = useRef<HTMLButtonElement>(null);
	const recipientHeading = useRef<HTMLHeadingElement>(null);
	useEffect(() => backButton.current?.focus(), []);
	useEffect(() => {
		if (picked !== undefined) changeButton.current?.focus();
	}, [picked]);
	const recipient = picked === undefined ? "" : label(picked.party, picked.name);
	const session = picked?.party.kind === "agent" && picked.party.session !== home ? picked.party.session : undefined;
	const privacy = useWorkspace(session, INFO);
	const info = privacy.kind === "ready" ? privacy.held.data.info : undefined;
	// No extra hold for people or groups. If the reader can't see the session, warn that it may go Private.
	const warns = session !== undefined && !(info?.present === true && info.private);
	const privacyUnknown = session !== undefined && (privacy.kind === "loading" || privacy.kind === "failed");
	const canSave = picked !== undefined && people.kind === "ready";
	const save = () => {
		if (!canSave) return;
		return action.run(async (ctx) => {
			const listed = people.rows.find((row) => row.partyKey === picked.partyKey);
			const offered = picked.party.kind === "agent" ? roles.agents : roles.people;
			await share.setRole(
				{
					party: picked.party,
					role,
					extras: listed === undefined ? [] : keptExtras(listed, offered),
					...(thing === undefined ? {} : { thing }),
				},
				ctx,
			);
			onClose();
		});
	};
	return (
		<Stack align="stretch" data-things-add-people-sheet="">
			{inSheet ? (
				<Stack gap="xSmall">
					<Button
						className={styles.touchTarget}
						data-things-add-back=""
						disabled={action.pending}
						hierarchy="tertiary"
						iconStart={<ArrowBackIcon />}
						onClick={onClose}
						ref={backButton}
					>
						{t("addPeopleBack")}
					</Button>
					<Heading level={3} size={5}>
						{t("addPeople")}
					</Heading>
				</Stack>
			) : null}
			<Stack align="stretch" gap="xSmall">
				<Heading level={4} ref={recipientHeading} size={6} tabIndex={-1}>
					{t("addPeopleRecipient")}
				</Heading>
				{picked === undefined ? (
					<PartyPicker
						autoFocus={!inSheet}
						label={t("addPeopleFind")}
						onPick={setPicked}
						purpose="recipients"
						workspace={workspace}
					/>
				) : (
					<RowList>
						<ValueRow
							control={
								<Button
									aria-label={t("addPeopleChangeNamed", recipient)}
									className={styles.touchTarget}
									data-things-add-change=""
									disabled={action.pending}
									hierarchy="tertiary"
									onClick={() => {
										setPicked(undefined);
										recipientHeading.current?.focus();
									}}
									ref={changeButton}
								>
									{t("addPeopleChange")}
								</Button>
							}
							data={{ "data-things-add-recipient": "" }}
							Icon={partyIcon(picked.party)}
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
				)}
			</Stack>
			<ErrorLine text={privacy.kind === "failed" ? privacy.error : undefined} />
			{warns ? (
				<RowNote data={{ "data-things-add-agent-private": "" }}>{t("addAgentPrivate", recipient)}</RowNote>
			) : null}
			<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
				<ErrorLine text={action.error} />
				<HoldError hold={people} />
				<Button
					className={`${styles.submit} ${styles.touchTarget}`}
					data-things-add-go=""
					disabled={!canSave || privacyUnknown}
					onClick={save}
					pending={action.pending}
				>
					{picked === undefined ? t("addPeople") : t("addPeopleAs", recipient, t(RUNG_WORD[role]))}
				</Button>
			</div>
		</Stack>
	);
}
