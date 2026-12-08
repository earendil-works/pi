// A thing's or a workspace's Share as rows (their Settings faces, `thing-settings.tsx`, `workspace-settings.tsx`): each
// party with a role on it (`usePeople`, owners
// first, then by name: `shareOrder`) as one row, its kind's icon, its name, its role and where it is set at the end
// ("Owner · from Pi", "Editor"); pressing it opens the party's sheet: its name (a link to its page where that admits
// the reader), its role (the role menu for a Share holder, an owner's locked), where it is set, and why. For a Share
// holder, Add people and Invite link as action rows, then the open invite links, only when there are some.

import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { type Party, QUERY_MAX, type ShareRow, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	GroupIcon,
	Invite,
	LinkIcon,
	PersonIcon,
	RowHeading,
	RowList,
	SheetFrame,
	SmartToyIcon,
	useAction,
	useLocate,
	useMessages,
	useMessageText,
	usePeople,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { AddPeople } from "./add-people.tsx";
import { matchesWords } from "./fold.ts";
import { useFromText } from "./from-label.tsx";
import { LinksList } from "./links-list.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";
import { PrivateSwitch } from "./private-switch.tsx";
import { type RoleChoice, RoleMenu, roleText } from "./role-menu.tsx";
import { labelsOf, write } from "./share.tsx";
import { shareOrder } from "./share-order.ts";
import { usePluginRoles, useShareTicks } from "./share-ticks.ts";
import { WhyLine } from "./share-why.tsx";

/**
 * Thing `thing`'s Share at `workspace`, or the workspace's own without `thing`, as rows (see the file's head); a
 * workspace's ends with its Private switch for a Share holder.
 */
export function ShareRows({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing?: ThingId }) {
	const { t } = useMessages(page);
	const people = usePeople(workspace, { thing });
	const share = useShareTicks(workspace, thing);
	const located = useLocate(thing === undefined ? undefined : { workspace, thing });
	const kind =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? located.row.kind
			: undefined;
	const rows = people.kind === "ready" ? people.rows : undefined;
	const roles = usePluginRoles(
		share !== undefined || rows?.some((row) => row.extras.length > 0) === true ? { workspace, kind } : undefined,
	);
	const sorted = useMemo(() => (rows === undefined ? undefined : [...rows].sort(shareOrder)), [rows]);
	const action = useAction();
	const [open, setOpen] = useState<"add" | "invite" | undefined>(undefined);
	// The party whose sheet is open, by its key (its row read live from the list).
	const [party, setParty] = useState<string | undefined>(undefined);
	// Where a role row written here sits: the thing's home (what makes a session Private).
	const home =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? (located.row.from ?? workspace)
			: workspace;
	const shown = sorted?.find((row) => row.partyKey === party);
	// Past a handful of parties, their list in a sheet (searched by name).
	const [listing, setListing] = useState(false);
	return (
		<>
			<RowHeading>{t("share")}</RowHeading>
			<RowList data={{ "data-things-share": thing ?? workspace }}>
				{sorted !== undefined && sorted.length > SHARE_FOLD ? (
					<ValueRow
						data={{ "data-things-share-all": String(sorted.length) }}
						Icon={GroupIcon}
						label={t("sharePeople")}
						onChoose={() => setListing(true)}
						value={String(sorted.length)}
					/>
				) : (
					sorted?.map((row) => (
						<PartyRow
							key={row.partyKey}
							onOpen={() => setParty(row.partyKey)}
							roles={labelsOf(roles)}
							row={row}
						/>
					))
				)}
				{share === undefined ? null : (
					<>
						<ActionRow
							data={{ "data-things-add-people": "" }}
							Icon={AddIcon}
							label={t("addPeople")}
							onChoose={() => setOpen("add")}
						/>
						<ActionRow
							data={{ "data-things-invite-open": "" }}
							Icon={LinkIcon}
							label={t("inviteLinkOpen")}
							onChoose={() => setOpen("invite")}
						/>
					</>
				)}
			</RowList>
			{thing === undefined && share !== undefined ? (
				<PrivateSwitch rows={sorted} share={share} workspace={workspace} />
			) : null}
			<ActionError failure={people.kind === "failed" ? people.error : undefined} text={action.error} />
			{share === undefined ? null : <LinksList onlyAny share={share} thing={thing} workspace={workspace} />}
			{share !== undefined && open === "add" ? (
				<AddPeople
					home={home}
					onClose={() => setOpen(undefined)}
					share={share}
					thing={thing}
					workspace={workspace}
				/>
			) : null}
			{share !== undefined && open === "invite" ? (
				<Invite onClose={() => setOpen(undefined)} thing={thing} workspace={workspace} />
			) : null}
			{listing && sorted !== undefined ? (
				<SheetFrame onClose={() => setListing(false)} title={t("sharePeople")}>
					<PartyList onOpen={setParty} roles={labelsOf(roles)} rows={sorted} />
				</SheetFrame>
			) : null}
			{shown === undefined ? null : (
				<PartySheet
					choose={(choice) => {
						if (share !== undefined) action.run((ctx) => write(share, shown, choice, thing, ctx));
					}}
					editable={share !== undefined}
					error={action.error}
					onClose={() => setParty(undefined)}
					onThing={thing !== undefined}
					pending={action.pending}
					roles={roles}
					row={shown}
				/>
			)}
		</>
	);
}

/** How many parties Share shows as rows; past that, one row with their count, opening their list. */
const SHARE_FOLD = 6;

/** The parties in a sheet, searched by name; a party's row opens its sheet. */
function PartyList({
	rows,
	roles,
	onOpen,
}: {
	readonly rows: readonly ShareRow[];
	readonly roles: ReturnType<typeof labelsOf>;
	readonly onOpen: (party: string) => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const [query, setQuery] = useState("");
	const found = rows.filter((row) => matchesWords(label(row.party, row.name), query));
	return (
		<Stack gap="small">
			<Input
				aria-label={t("searchPeople")}
				data-things-share-search=""
				maxLength={QUERY_MAX}
				onChange={(event) => setQuery(event.currentTarget.value)}
				placeholder={t("searchPeople")}
				value={query}
			/>
			<RowList>
				{found.map((row) => (
					<PartyRow key={row.partyKey} onOpen={() => onOpen(row.partyKey)} roles={roles} row={row} />
				))}
			</RowList>
		</Stack>
	);
}

/** A party's icon: a person's, a group's, an agent's. */
function partyIcon(party: Party) {
	switch (party.kind) {
		case "person":
			return PersonIcon;
		case "group":
			return GroupIcon;
		case "agent":
			return SmartToyIcon;
	}
}

/** One party's row: its icon, its name, its role and where it is set; pressing it opens its sheet. */
function PartyRow({
	row,
	roles,
	onOpen,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof labelsOf>;
	readonly onOpen: () => void;
}) {
	const label = usePartyLabel();
	return (
		<ValueRow
			data={{ "data-things-share-row": row.partyKey }}
			Icon={partyIcon(row.party)}
			label={label(row.party, row.name)}
			onChoose={onOpen}
			value={<RoleLine roles={roles} row={row} />}
		/>
	);
}

/** A party's role in words, with where it is set when that is above: "Owner · from Pi", "Editor". */
function RoleLine({ row, roles }: { readonly row: ShareRow; readonly roles: ReturnType<typeof labelsOf> }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const from = useFromText(row.from);
	const role = row.owner ? t("owner") : roleText(row, roles, t(RUNG_WORD[row.role]), text);
	return <>{row.from === null ? role : `${role} · ${from}`}</>;
}

/** A party's sheet: its name, its role (the menu with Share; an owner's locked), where it is set, why. */
function PartySheet({
	row,
	roles,
	editable,
	pending,
	error,
	choose,
	onClose,
	onThing,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof usePluginRoles>;
	readonly editable: boolean;
	readonly pending: boolean;
	readonly error: string | undefined;
	readonly choose: (choice: RoleChoice) => void;
	readonly onClose: () => void;
	/** The Share of a thing (a role on the thing), not of a workspace. */
	readonly onThing: boolean;
}) {
	const label = usePartyLabel();
	const name = label(row.party, row.name);
	return (
		<SheetFrame onClose={onClose} title={name}>
			<Stack data-things-party-sheet={row.partyKey} gap="medium">
				{editable && !row.owner ? (
					<RoleMenu
						disabled={pending}
						name={name}
						onChoose={choose}
						onThing={onThing}
						roles={row.party.kind === "agent" ? roles.agents : roles.people}
						row={row}
					/>
				) : (
					<Text>
						<RoleLine roles={labelsOf(roles)} row={row} />
					</Text>
				)}
				<WhyLine onThing={onThing} roles={labelsOf(roles)} row={row} />
				<ActionError text={error} />
			</Stack>
		</SheetFrame>
	);
}
