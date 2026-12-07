// `WhoIsHere` (target §18): the persons, groups and agent parties put in here or coming down (`usePeople`, names under
// the hidden-names rule; a guest gets their own row and the owners'; each owner marked Owner, from Pi, with no
// control), for a Manage people holder each from above with its switch (`hideParty`, the hidden ones folded), Take out
// for one put in here (never a session's own agent in its session, never an owner), the workspace's default "Show
// people from above", Make group, Add (someone already on this Pi, through the picker) and Invite. A person's or
// group's name opens their page (through the view host: a tab in a host). Whole, sorted on the page (named parties by
// name, then the unnamed agents), no counts. The workspace's own Guests group's
// row says who it is (everyone who joined by a guest link), and its Take out asks first, naming how many members go and
// that guest links stop working until Guests is put back.

import {
	Button,
	Chip,
	Field,
	Input,
	SelectionControlAndLabel,
	Stack,
	Switch,
	Text,
} from "@earendil-works/elanor-react";
import {
	type Context,
	type GroupId,
	type Party,
	type PartyRow,
	type PickerRow,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	compareNames,
	FromLabel,
	Invite,
	PersonAddIcon,
	SheetFrame,
	type Target,
	useAction,
	useMessages,
	useNarrowViewport,
	usePeople,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { FoldedRows } from "./folded-rows.tsx";
import { Group } from "./group.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { usePartyLabel } from "./party-label.ts";
import { PartyPicker } from "./party-picker.tsx";
import { useThingHold } from "./thing-page.ts";

/** Who is here in `workspace`. */
export function WhoIsHere({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const manage = ws && withTicks(ws, "managePeople");
	const people = usePeople(workspace);
	const label = usePartyLabel();
	const action = useAction();
	const host = useViewHost();
	const [dialog, setDialog] = useState<"add" | "group" | "invite" | undefined>(undefined);
	// The Guests group whose Take out asks first.
	const [takingOut, setTakingOut] = useState<GroupId | undefined>(undefined);
	const row = (party: PartyRow) => {
		const opens = pageOf(workspace, party.party);
		return (
			<li
				className={styles.row}
				data-narrow={narrow ? "" : undefined}
				data-things-party={party.partyKey}
				key={party.partyKey}
			>
				<span className={styles.name}>
					{opens === undefined ? (
						label(party.party, party.name)
					) : (
						<Button
							data-things-party-open={party.partyKey}
							density="compact"
							hierarchy="tertiary"
							onClick={() => host.openTarget(opens)}
						>
							{label(party.party, party.name)}
						</Button>
					)}
				</span>
				{party.owner ? (
					<Chip.Root data-things-party-owner={party.partyKey} density="compact" variant="soft">
						<Chip.Label>{t("owner")}</Chip.Label>
					</Chip.Root>
				) : null}
				{party.guests ? (
					<Text className={styles.faded} data-things-guests-row="">
						{t("guestsRow")}
					</Text>
				) : null}
				{party.from === null ? null : <FromLabel from={party.from} />}
				{/* An owner is present by the owner route: nothing here takes them out or hides them. */}
				{manage === undefined || party.owner ? null : party.from === null ? (
					// A session's own agent stays in its session.
					party.party.kind === "agent" && party.party.session === workspace ? null : (
						<Button
							data-things-take-out={party.partyKey}
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								party.party.kind === "group" && party.guests
									? setTakingOut(party.party.group)
									: action.run((ctx) => manage.takeOut({ party: party.party }, ctx))
							}
						>
							{t("takeOut")}
						</Button>
					)
				) : (
					<Switch.Root
						aria-label={t("shownHere")}
						checked={!party.hidden}
						data-things-hide-party={party.partyKey}
						onCheckedChange={(shown) => action.run((ctx) => manage.hideParty({ party: party.party, shown }, ctx))}
					>
						<Switch.Thumb />
					</Switch.Root>
				)}
			</li>
		);
	};
	return (
		<section
			className={styles.part}
			data-narrow={narrow ? "" : undefined}
			// Set once the workspace's reference is in: what the people controls are offered from.
			data-things-held={info === undefined ? undefined : ""}
			data-things-who-is-here={workspace}
		>
			{manage === undefined ? null : (
				<div className={styles.head}>
					{info?.present !== true ? null : (
						<SelectionControlAndLabel
							control={
								<Switch.Root
									checked={info.showsPeople}
									data-things-shows-people=""
									onCheckedChange={(shown) => action.run((ctx) => manage.setShowsPeople({ shown }, ctx))}
								>
									<Switch.Thumb />
								</Switch.Root>
							}
						>
							{t("showsPeople")}
						</SelectionControlAndLabel>
					)}
					<Stack direction="row" gap="small" wrap="wrap">
						<Button
							data-things-add-person=""
							hierarchy="secondary"
							iconStart={<PersonAddIcon />}
							onClick={() => setDialog("add")}
						>
							{t("addPerson")}
						</Button>
						<Button data-things-make-group="" hierarchy="secondary" onClick={() => setDialog("group")}>
							{t("makeGroup")}
						</Button>
						<Button data-things-invite-open="" hierarchy="secondary" onClick={() => setDialog("invite")}>
							{t("invite")}
						</Button>
					</Stack>
				</div>
			)}
			<ActionError text={action.error} />
			<FoldedRows
				empty={t("nobodyHere")}
				hidden={isHidden}
				hold={people}
				marker="people"
				order={byParty}
				render={row}
			/>
			{manage !== undefined && dialog === "add" ? (
				<AddPerson
					onClose={() => setDialog(undefined)}
					onPick={(party, ctx) => manage.putIn({ party: party.party }, ctx)}
					workspace={workspace}
				/>
			) : null}
			{manage !== undefined && dialog === "invite" ? (
				<Invite onClose={() => setDialog(undefined)} workspace={workspace} />
			) : null}
			{manage !== undefined && takingOut !== undefined ? (
				<TakeOutGuests
					group={takingOut}
					onClose={() => setTakingOut(undefined)}
					onTakeOut={(ctx) => manage.takeOut({ party: { kind: "group", group: takingOut } }, ctx)}
				/>
			) : null}
			{manage !== undefined && dialog === "group" ? (
				<MakeGroup onClose={() => setDialog(undefined)} onMake={(name, ctx) => manage.makeGroup({ name }, ctx)} />
			) : null}
		</section>
	);
}

/** The page of `party` seen from `workspace`, what its name in Who is here opens: a person's or group's, else none. */
function pageOf(workspace: WorkspaceId, party: Party): Target | undefined {
	switch (party.kind) {
		case "person":
			return { kind: "person", workspace, person: party.person };
		case "group":
			return { kind: "group", workspace, group: party.group };
		default:
			return undefined;
	}
}

/**
 * The Add sheet: someone already on this Pi, through the picker; a choice is put in here and the sheet closes (it ends
 * without navigating, so `close`, not `finish`).
 */
function AddPerson({
	workspace,
	onPick,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly onPick: (party: PickerRow, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPerson")}>
			<div className={styles.fields} data-things-add-person-sheet="">
				<PartyPicker
					disabled={action.pending}
					label={t("search")}
					onPick={(row) =>
						action.run(async (ctx) => {
							await onPick(row, ctx);
							sheet.close();
						})
					}
					purpose="people"
					workspace={workspace}
				/>
				<ActionError text={action.error} />
			</div>
		</SheetFrame>
	);
}

/** The Make group sheet: a name, then the group (managed here, put in here). */
function MakeGroup({
	onMake,
	onClose,
}: {
	readonly onMake: (name: string, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const [name, setName] = useState("");
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("makeGroup")}>
			<div className={styles.fields} data-things-make-group-sheet="">
				<Field.Root>
					<Field.Label>{t("groupName")}</Field.Label>
					<Input data-things-group-name="" onValueChange={(value: string) => setName(value)} value={name} />
				</Field.Root>
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-make-group-save=""
						disabled={name.trim() === "" || action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onMake(name.trim(), ctx);
								sheet.close();
							})
						}
					>
						{t("makeGroup")}
					</Button>
					<Button hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</div>
		</SheetFrame>
	);
}

/**
 * The confirm before Take out of the workspace's own Guests group: how many members it has (its manager sees them),
 * that anyone here only through it loses access, and that guest links stop working until Guests is put back. Take out
 * waits for the count; a hold that fails says so, and Cancel stays.
 */
function TakeOutGuests({
	group,
	onTakeOut,
	onClose,
}: {
	readonly group: GroupId;
	readonly onTakeOut: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	const held = useThingHold(Group, { group }, MEMBERS);
	const members = useWatch(held.kind === "ready" ? held.ref.members : undefined);
	const action = useAction();
	if (!open) return null;
	// One row per source that put a person in: the members are the distinct persons.
	const count = members === undefined ? undefined : new Set(members.rows.map(({ person }) => person)).size;
	return (
		<SheetFrame onClose={sheet.close} title={t("takeOutGuestsTitle")}>
			<div className={styles.fields} data-things-take-out-guests="">
				{count === undefined ? null : (
					<Text data-things-take-out-guests-count={count}>{t("takeOutGuests", count)}</Text>
				)}
				{held.kind === "denied" ? <ActionError text={t("membersHidden")} /> : null}
				<ActionError text={action.error} />
				<Stack direction="row" gap="small">
					<Button
						data-things-take-out-guests-go=""
						disabled={count === undefined || action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onTakeOut(ctx);
								sheet.close();
							})
						}
						semantic="negative"
					>
						{t("takeOut")}
					</Button>
					<Button data-things-take-out-guests-cancel="" hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</div>
		</SheetFrame>
	);
}

/** The Guests group's hold names its members: the first answer carries them. */
const MEMBERS = { follow: ["members"] } as const;

/** Whether a party is hidden here (folded under "Hidden"). */
const isHidden = (row: PartyRow) => row.hidden;

/** Who is here's order: the named parties by name, then the agents the reader may not name. */
function byParty(a: PartyRow, b: PartyRow): number {
	return a.unnamed === b.unnamed ? compareNames(a, b) : a.unnamed ? 1 : -1;
}
