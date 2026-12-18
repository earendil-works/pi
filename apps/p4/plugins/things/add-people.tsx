// Share's Add access step: one recipient and one role (Participant to begin with), saved with one `setRole`. Picking a
// recipient closes its list and shows the chosen name; someone it doesn't find is invited by link instead (`onInvite`,
// with the search's words as the link's name), and a group it doesn't find is made (`onMakeGroup`). Back returns to
// the previous step. A party Share lists
// already keeps the plugin roles a row here may hold (`keptExtras`): only the rung changes. Add waits for Share's
// list, whose failure or refusal it shows: only the list read can say the one picked has no row. A session's agents
// given a role outside their session make that session Private in the same commit (target §11, "A setup agent"), so
// the sheet says so before Add; while that is unknown, Add waits.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import type { Rung, ShareRow, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { RUNGS } from "@earendil-works/p4/v1";
import {
	ArrowBackIcon,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { useDialog } from "@earendil-works/p4/v1/web/kit";
import { createElement, useEffect, useId, useRef, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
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
	/** Opens the invite sheet for someone the picker doesn't find, named `note` to begin with. */
	readonly onInvite: (note: string) => void;
	/** Opens Make group, named `name` to begin with (a workspace's Share only). */
	readonly onMakeGroup: ((name: string) => void) | undefined;
	readonly onClose: () => void;
};

/**
 * Add access when the current Share is inline on a Settings page and has no sheet of its own. Invite by link and New
 * group close its sheet first and open theirs once it ended: a sheet opened while this one closes would go with it.
 */
export function AddPeopleDialog({ onClose, onInvite, onMakeGroup, ...props }: AddPeopleProps) {
	const { t } = useMessages(page);
	// The sheet a way on asked for, opened once this one ended; else Share's own list (`onClose`).
	const next = useRef<(() => void) | undefined>(undefined);
	const { sheet, open } = useDialog(() => (next.current ?? onClose)());
	if (!open) return null;
	const then = (step: () => void) => {
		next.current = step;
		sheet.close();
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("addPeople")}>
			<AddPeople
				{...props}
				onClose={sheet.close}
				onInvite={(note) => then(() => onInvite(note))}
				onMakeGroup={onMakeGroup === undefined ? undefined : (name) => then(() => onMakeGroup(name))}
			/>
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
	onInvite,
	onMakeGroup,
	onClose,
	inSheet = false,
}: AddPeopleProps & { readonly inSheet?: boolean }) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const narrow = useNarrowViewport();
	const action = useAction(share);
	const [picked, setPicked] = useState<Recipient | undefined>();
	const [browse, setBrowse] = useState(START_RECIPIENT_BROWSE);
	const [role, setRole] = useState<Rung>("participant");
	const { row, description } = picked ?? {};
	const recipientId = useId();
	const privacyNoteId = `${recipientId}-privacy`;
	const backButton = useRef<HTMLButtonElement>(null);
	const backStep = row !== undefined ? "recipient" : browse.place !== undefined ? "workspace" : "share";
	useEffect(() => {
		if (inSheet || backStep !== "share") backButton.current?.focus();
	}, [backStep, inSheet]);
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
		<Stack align="stretch" className={styles.accessStep} data-things-add-people-sheet="">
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
				{inSheet && row === undefined ? (
					<Heading level={3} size={5}>
						{t("addPeople")}
					</Heading>
				) : null}
			</Stack>
			{row === undefined ? (
				<RecipientPicker
					autoFocus={!inSheet}
					browse={browse}
					excludeSession={thing === undefined ? workspace : undefined}
					onBrowse={setBrowse}
					onInvite={onInvite}
					onMakeGroup={onMakeGroup}
					onPick={setPicked}
					workspace={workspace}
				/>
			) : (
				<>
					<Stack direction="row" gap="small">
						<span aria-hidden="true" className={styles.recipientIcon}>
							{createElement(partyIcon(row.party))}
						</span>
						<Stack className={styles.recipientText} data-things-add-recipient="" gap="xxSmall">
							<Text id={recipientId}>{recipient}</Text>
							{description === undefined ? null : <Text className={styles.accessDetail}>{description}</Text>}
						</Stack>
					</Stack>
					<RowList>
						<PickRow
							data={{ "data-things-add-role": role }}
							label={t("roleLabel")}
							onPick={action.pending ? undefined : setRole}
							options={RUNGS.map((value) => ({ value, label: t(RUNG_WORD[value]) }))}
							value={role}
						/>
					</RowList>
					{row.party.kind === "agent" ? (
						<Stack gap="xSmall">
							<Text className={styles.accessDetail}>{t("pickerAgentScope")}</Text>
							{warns ? (
								<Text className={styles.accessDetail} data-things-add-agent-private="" id={privacyNoteId}>
									{t("addAgentPrivate")}
								</Text>
							) : null}
						</Stack>
					) : null}
				</>
			)}
			<ErrorLine text={privacy.kind === "failed" ? privacy.error : undefined} />
			<ErrorLine text={action.error} />
			<HoldError hold={people} />
			{row === undefined ? null : (
				<Stack align={narrow ? "stretch" : "end"}>
					<Button
						aria-describedby={warns ? `${recipientId} ${privacyNoteId}` : recipientId}
						className={styles.touchTarget}
						data-things-add-go=""
						disabled={people.kind !== "ready" || privacyUnknown}
						onClick={save}
						pending={action.pending}
					>
						{t("grantAccess")}
					</Button>
				</Stack>
			)}
		</Stack>
	);
}
