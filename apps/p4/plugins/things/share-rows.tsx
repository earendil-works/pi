// A thing's or a workspace's Share as rows, the one Share there is (target §18 `Share`): the Settings faces draw it
// (`thing-settings.tsx`, `workspace-settings.tsx`) and the `Share` token is it, in the sheet every other way in opens
// (a rail row's ⋯ Share…, Super Admin: `ManageDialog`). Each party with a role on it (`usePeople`, owners first, then
// by name: `shareOrder`; the people and agents before the groups) as one row, its kind's icon, its name, its role and
// where it is set at the end ("Owner · from Pi", "Editor"); pressing it opens the party's sheet: its name (a link to its
// page where that admits the reader), its role (the role menu for a Share holder, an owner's locked), where it is set,
// and why. For a Share holder, Add people, Make group (a workspace's) and Invite link as action rows, a workspace's
// Private switch, then the open invite links (`LinkRows`), only when there are some.

import { Input, Stack } from "@earendil-works/elanor-react";
import { type Party, QUERY_MAX, type Rung, type ShareRow, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	AddIcon,
	CheckRow,
	ChevronRightIcon,
	GroupIcon,
	Invite,
	LinkIcon,
	PersonIcon,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SmartToyIcon,
	useAction,
	useLocate,
	useMessages,
	useMessageText,
	usePeople,
	useViewHost,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { AddPeople } from "./add-people.tsx";
import { useDialog } from "./dialog.ts";
import { matchesWords } from "./fold.ts";
import { useFromText } from "./from-label.tsx";
import { LinkRows } from "./link-rows.tsx";
import { MakeGroup } from "./make-group.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";
import { PrivateSwitch } from "./private-switch.tsx";
import { type RoleChoice, roleText } from "./role-menu.tsx";
import { RowSheet } from "./row-sheet.tsx";
import { RUNGS } from "./rungs.ts";
import { labelsOf, targetOf, write } from "./share.ts";
import { inheritedChoice, shareOrder } from "./share-order.ts";
import { type ShareTicks, usePluginRoles, useShareTicks } from "./share-ticks.ts";
import { WhyLine } from "./share-why.tsx";

/**
 * Thing `thing`'s Share at `workspace`, or the workspace's own without `thing`, as rows (see the file's head); a
 * workspace's ends with its Private switch for a Share holder.
 */
export function ShareRows({
	workspace,
	thing,
	headed = true,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	/** Under the "Share" heading (a Settings face); a sheet titled Share draws none. */
	readonly headed?: boolean;
}) {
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
	const sorted = useMemo(
		() =>
			rows === undefined ? undefined : [...rows].sort((a, b) => groupsLast(a) - groupsLast(b) || shareOrder(a, b)),
		[rows],
	);
	const action = useAction();
	const [open, setOpen] = useState<"add" | "group" | "invite" | undefined>(undefined);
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
			{headed ? <RowHeading>{t("share")}</RowHeading> : null}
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
						{thing === undefined ? (
							<ActionRow
								data={{ "data-things-make-group-open": "" }}
								Icon={GroupIcon}
								label={t("makeGroup")}
								onChoose={() => setOpen("group")}
							/>
						) : null}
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
			{share === undefined ? null : <LinkRows share={share} thing={thing} workspace={workspace} />}
			{share !== undefined && open === "add" ? (
				<AddPeople
					home={home}
					onClose={() => setOpen(undefined)}
					share={share}
					thing={thing}
					workspace={workspace}
				/>
			) : null}
			{share !== undefined && open === "group" ? (
				<MakeGroup onClose={() => setOpen(undefined)} workspace={workspace} />
			) : null}
			{share !== undefined && open === "invite" ? (
				<Invite onClose={() => setOpen(undefined)} thing={thing} workspace={workspace} />
			) : null}
			{listing && sorted !== undefined ? (
				<PartyListSheet onClose={() => setListing(false)} onOpen={setParty} roles={labelsOf(roles)} rows={sorted} />
			) : null}
			{shown === undefined ? null : (
				<PartySheet
					onClose={() => setParty(undefined)}
					onThing={thing !== undefined}
					roles={roles}
					row={shown}
					share={share}
					thing={thing}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/** Where a party sorts: the people and agents (0) before the groups (1). */
function groupsLast(row: ShareRow): number {
	return row.party.kind === "group" ? 1 : 0;
}

/** How many parties Share shows as rows; past that, one row with their count, opening their list. */
const SHARE_FOLD = 6;

/** "People and agents N ›"'s sheet: its own history entry (Back closes it), the parties searched by name. */
function PartyListSheet({
	rows,
	roles,
	onOpen,
	onClose,
}: {
	readonly rows: readonly ShareRow[];
	readonly roles: ReturnType<typeof labelsOf>;
	readonly onOpen: (party: string) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("sharePeople")}>
			<PartyList onOpen={onOpen} roles={roles} rows={rows} />
		</SheetFrame>
	);
}

/** The parties, searched by name; a party's row opens its sheet. */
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
	// The place above a role comes from, by name ("keeps Pi").
	const above = useWorkspace(row.from ?? undefined);
	const _aboveName = useWatch(above.kind === "ready" ? above.ref.info : undefined)?.name ?? "";
	const role = row.owner ? t("owner") : roleText(row, roles, t(RUNG_WORD[row.role]), text);
	return <>{row.from === null ? role : `${role} · ${from}`}</>;
}

/**
 * A party's sheet (the one rule for every row, groups mock 12-13): the head (its icon, its name, its role and where it
 * is set), Open its page (a person's or a group's, where it admits the reader), Role (a pick of the rungs, Use inherited
 * where one comes from above; the plugin roles as check rows), why it has the role, then its removal for a Share
 * holder: "Remove from here" for a role set here, "Not here" for one from above (they stop coming in here and keep it
 * above); an owner's row has none (owners reach every place).
 */
function PartySheet({
	row,
	roles,
	share,
	workspace,
	thing,
	onThing,
	onClose,
}: {
	readonly row: ShareRow;
	readonly roles: ReturnType<typeof usePluginRoles>;
	readonly share: ShareTicks | undefined;
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** The Share of a thing (a role on the thing), not of a workspace. */
	readonly onThing: boolean;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const label = usePartyLabel();
	const host = useViewHost();
	const action = useAction();
	const from = useFromText(row.from);
	// The place above a role comes from, by name ("keeps Pi").
	const above = useWorkspace(row.from ?? undefined);
	const aboveName = useWatch(above.kind === "ready" ? above.ref.info : undefined)?.name ?? "";
	const held = useWorkspace(workspace);
	const placeName = useWatch(held.kind === "ready" ? held.ref.info : undefined)?.name ?? "";
	const name = label(row.party, row.name);
	const offered = row.party.kind === "agent" ? roles.agents : roles.people;
	const inherit = inheritedChoice(row);
	const inheritFrom = useFromText(inherit?.from ?? null);
	const target = row.opens ? targetOf(row.party, workspace) : undefined;
	const editable = share !== undefined && !row.owner;
	const choose = (choice: RoleChoice) =>
		share === undefined ? undefined : action.run((ctx) => write(share, row, choice, thing, ctx));
	const role = row.owner ? t("owner") : roleText(row, labelsOf(roles), t(RUNG_WORD[row.role]), text);
	const line = row.from === null ? t("roleIn", role, placeName) : `${role} · ${from}`;
	const removal = !editable ? undefined : row.from === null ? "remove" : "notHere";
	return (
		<RowSheet
			data={{ "data-things-party-sheet": row.partyKey }}
			Icon={partyIcon(row.party)}
			line={line}
			note={
				removal === "remove"
					? t(onThing ? "removeThingNote" : "removeNote", name)
					: removal === "notHere"
						? t("notHereNote", name, placeName, aboveName)
						: row.owner
							? t("ownerNote")
							: undefined
			}
			onClose={onClose}
			title={name}
		>
			{() => (
				<>
					<RowList>
						{target === undefined ? null : (
							<ActionRow
								data={{ "data-things-party-open": row.partyKey }}
								Icon={ChevronRightIcon}
								label={t("openPage", name)}
								onChoose={() => host.openTarget(target)}
								plain
							/>
						)}
						{editable ? (
							<PickRow
								data={{ "data-things-party-role": row.partyKey }}
								label={t("roleLabel")}
								onPick={(value) =>
									choose(value === INHERIT ? { kind: "inherit" } : { kind: "rung", role: value as Rung })
								}
								options={[
									...RUNGS.map((rung) => ({ value: rung as string, label: t(RUNG_WORD[rung]) })),
									...(inherit === null
										? []
										: [
												{
													value: INHERIT,
													label: t("useInherited", t(RUNG_WORD[inherit.role]), inheritFrom),
												},
											]),
								]}
								value={row.role}
							/>
						) : (
							<ValueRow label={t("roleLabel")} value={role} />
						)}
						{editable
							? offered.map((extra) => (
									<CheckRow
										checked={row.extras.includes(extra.name)}
										data={{ "data-things-party-extra": extra.name }}
										key={extra.name}
										label={text(extra.label)}
										onChange={() => choose({ kind: "extra", role: extra.name })}
									/>
								))
							: null}
					</RowList>
					<RowNote>
						<WhyLine onThing={onThing} roles={labelsOf(roles)} row={row} />
					</RowNote>
					{removal === undefined ? null : (
						<RowList>
							<ActionRow
								danger
								data={{ "data-things-party-remove": row.partyKey }}
								label={removal === "remove" ? t(onThing ? "removeFromThing" : "remove") : t("notHere")}
								onChoose={() => choose({ kind: "remove" })}
							/>
						</RowList>
					)}
					<ActionError text={action.error} />
				</>
			)}
		</RowSheet>
	);
}

/** Use inherited's value among the role's picks (no rung is named so). */
const INHERIT = "inherit";
