// Share's invite links as rows (target §10, §18, §20), for its Share holders: `InviteLinks { workspace }` (whole and
// live; a thing's Share only the links to that thing, a group's page only the links joining that group), soonest to
// expire first: the open ones under "Open invite links", the ones used up or expired that still have people here under
// "Used invite links" (their sheet never shows the address again: only who came, and Revoke to take it back), nothing
// while there are none. A row: the inviter's note (else the thing it
// points at, else "Invite link"), and under it its role, uses and expiry ("Participant · 1 of 1 · expires in 6 days");
// in Share, its Revoke at its end (Revoke's question below, at once); pressing the row opens its sheet (`LinkSheet`,
// the row's sheet of the one rule): Show link (its address again, `Workspace.inviteLink`, to copy), where it points,
// the role, uses, expiry, who made it, the group it joins, the people who came through it (`InviteLink`, held while
// the sheet shows; each opening their page where it admits the reader, `opens`), and Revoke… last. Revoke asks first
// (`RevokeConfirm`, once the link's people are known, never guessing none while they load: people who came through it
// meanwhile join the question; a link gone closes it), with people whether to remove them too (their role rows and
// the memberships the link added: `removePeople`), naming those it removes from the Pi as well (the people the link
// made whom nothing else names: `goes`).

import type { GroupId, LinkPerson, LinkRow, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	CheckRow,
	DeleteIcon,
	GroupIcon,
	LinkIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useLinks,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useInviteLink, useInviteLinks } from "@earendil-works/pi-roam/v1/web/kit";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import { LinkToCopy } from "./invite-dialog.tsx";
import { page, RUNG_WORD } from "./page-messages.ts";
import { PersonRow } from "./person-row.tsx";
import { ConfirmSheet } from "./row-sheet.tsx";
import { ActRow } from "./rows.tsx";
import type { ShareTicks } from "./share-ticks.ts";
import { useSetterText } from "./share-why.tsx";

/**
 * The open links of `workspace` (to `thing` only, joining `group` only, when given), for Share holder `share`, as rows.
 */
export function LinkRows({
	workspace,
	thing,
	group,
	share,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	readonly group?: GroupId;
	readonly share: ShareTicks;
}) {
	const { t } = useMessages(page);
	const links = useInviteLinks(workspace);
	const rows = links.kind === "ready" ? links.rows : undefined;
	const shown = useMemo(
		() =>
			rows
				?.filter(
					(row) =>
						(thing === undefined || row.target?.thing === thing) &&
						(group === undefined || row.group?.group === group),
				)
				.sort((a, b) => a.expiresAt - b.expiresAt || a.invite.localeCompare(b.invite)),
		[rows, thing, group],
	);
	// At the next expiry still ahead, rendered again: the link moves to the used ones, with no change of the list.
	const now = useNowUntil(nextExpiry(shown));
	// The link whose sheet is open, by its id (its row read live from the list).
	const [open, setOpen] = useState<LinkRow["invite"] | undefined>(undefined);
	// The link a row's Revoke asks about, by its id: the question goes once the link leaves the list.
	const [revoking, setRevoking] = useState<LinkRow["invite"] | undefined>(undefined);
	// The links refused: why, under their heading, never as if there were none.
	if (links.kind === "failed")
		return (
			<>
				<RowHeading>{t("openLinks")}</RowHeading>
				<ErrorLine text={links.error} />
			</>
		);
	if (shown === undefined || shown.length === 0) return null;
	const link = shown.find((row) => row.invite === open);
	const revoked = shown.find((row) => row.invite === revoking);
	const opened = shown.filter((row) => isOpen(row, now));
	const used = shown.filter((row) => !isOpen(row, now));
	return (
		<>
			{opened.length === 0 ? null : (
				<>
					<RowHeading>{t("openLinks")}</RowHeading>
					<RowList data={{ "data-things-links": workspace }}>
						{opened.map((row) => (
							<LinkRowView key={row.invite} link={row} onOpen={setOpen} onRevoke={setRevoking} />
						))}
					</RowList>
				</>
			)}
			{used.length === 0 ? null : (
				<>
					<RowHeading>{t("usedLinks")}</RowHeading>
					<RowList data={{ "data-things-used-links": workspace }}>
						{used.map((row) => (
							<LinkRowView key={row.invite} link={row} onOpen={setOpen} onRevoke={setRevoking} />
						))}
					</RowList>
				</>
			)}
			{revoked === undefined ? null : (
				<RevokeAsk link={revoked} onClose={() => setRevoking(undefined)} share={share} workspace={workspace} />
			)}
			{open === undefined ? null : (
				<LinkSheet
					gone={link === undefined}
					link={link}
					onClose={() => setOpen(undefined)}
					share={share}
					workspace={workspace}
				/>
			)}
		</>
	);
}

/** The soonest expiry still ahead among `links` (none: none ahead). */
function nextExpiry(links: readonly LinkRow[] | undefined): number | undefined {
	const now = Date.now();
	let next: number | undefined;
	for (const { expiresAt } of links ?? [])
		if (expiresAt > now && (next === undefined || expiresAt < next)) next = expiresAt;
	return next;
}

/**
 * Now, read at each render and rendered again at `at` (an expiry): what depends on it (a link open or used, its address
 * shown) follows with no change of the list, which tells nothing at a kept link's expiry.
 */
function useNowUntil(at: number | undefined): number {
	const [, rendered] = useState(0);
	useEffect(() => {
		if (at === undefined) return;
		const timer = setTimeout(
			() => rendered((count) => count + 1),
			Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1),
		);
		return () => clearTimeout(timer);
	}, [at]);
	return Date.now();
}

/** Whether `link` still lets people in at `now`: not expired, uses left (a closed one is kept for its revoke). */
function isOpen(link: LinkRow, now: number): boolean {
	return link.expiresAt > now && (link.uses === "unlimited" || link.used < link.uses);
}

/** A link's name: the inviter's note, else the thing it points at, else "Invite link". */
export function useLinkName(): (link: LinkRow) => string {
	const { t } = useMessages(page);
	return useCallback(
		(link: LinkRow) => (link.note !== "" ? link.note : link.target !== null ? link.target.name : t("inviteLinkOpen")),
		[t],
	);
}

/**
 * A link's role, uses and expiry in a few words: "Participant · 1 of 1 · expires 21 Dec 2026, 15:00". The expiry is
 * its date and time, not a count from now: a count read at a render goes stale with no clock to render it again.
 */
export function useLinkLine(): (link: LinkRow) => string {
	const { t } = useMessages(page);
	return useCallback(
		(link: LinkRow) =>
			[
				t(RUNG_WORD[link.role]),
				link.uses === "unlimited" ? t("linkUnlimited") : t("linkUsed", link.used, link.uses),
				t("linkExpiresOn", link.expiresAt),
			].join(" · "),
		[t],
	);
}

/**
 * One link's row: its name, its line under it, with `onRevoke` its Revoke at its end; pressing the row opens its
 * sheet.
 */
export const LinkRowView = memo(function LinkRowView({
	link,
	onOpen,
	onRevoke,
}: {
	readonly link: LinkRow;
	/** Opens the link's sheet, given its id: one function for the list, so an unchanged row doesn't render. */
	readonly onOpen: (invite: LinkRow["invite"]) => void;
	/** Asks to revoke the link, given its id (one function for the list, as `onOpen`). */
	readonly onRevoke?: (invite: LinkRow["invite"]) => void;
}) {
	const { t } = useMessages(page);
	const name = useLinkName();
	const line = useLinkLine();
	const title = name(link);
	const row = {
		data: { "data-things-link": link.invite },
		Icon: LinkIcon,
		label: <span data-things-link-note="">{title}</span>,
		description: line(link),
		onChoose: () => onOpen(link.invite),
	};
	if (onRevoke === undefined) return <ValueRow {...row} />;
	return (
		<ActRow
			act={{
				label: t("revokeLink", title),
				Icon: DeleteIcon,
				onChoose: () => onRevoke(link.invite),
				data: { "data-things-link-row-revoke": link.invite },
			}}
			{...row}
		/>
	);
});

/** Revoke's question asked from a link's row, once the link's people are known (`InviteLink`); why, if they can't be. */
function RevokeAsk({
	link,
	workspace,
	share,
	onClose,
}: {
	readonly link: LinkRow;
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const name = useLinkName();
	const held = useInviteLink(workspace, link.invite);
	if (held.kind !== "ready") return <HoldError hold={held} />;
	return <RevokeConfirm link={link} name={name(link)} onClose={onClose} people={held.rows} share={share} />;
}

/**
 * A link's sheet over the live `link` (`undefined` while its list doesn't say: drawn as last seen), closing once it is
 * `gone` (its ready list leaves it out: revoked elsewhere, or closed with nobody left), for Share holder `share` of `workspace`,
 * where the link was made (see the file's head).
 */
export function LinkSheet({
	link,
	gone,
	workspace,
	share,
	onClose,
}: {
	readonly link: LinkRow | undefined;
	readonly gone: boolean;
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks | undefined;
	readonly onClose: () => void;
}) {
	// The row's last value: the sheet closes itself once the link is gone, drawing it meanwhile.
	const [last, setLast] = useState(link);
	if (link !== undefined && link !== last) setLast(link);
	const shown = link ?? last;
	if (shown === undefined) return null;
	return <LinkSheetOf link={link} shown={shown} gone={gone} workspace={workspace} share={share} onClose={onClose} />;
}

/** A link's sheet drawn from `shown`, its people held (`InviteLink`); see `LinkSheet`. */
function LinkSheetOf({
	link,
	shown,
	gone,
	workspace,
	share,
	onClose,
}: {
	readonly link: LinkRow | undefined;
	readonly shown: LinkRow;
	readonly gone: boolean;
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const [revoking, setRevoking] = useState(false);
	const setter = useSetterText();
	const links = useLinks();
	const name = useLinkName();
	const held = useInviteLink(workspace, shown.invite);
	const people = held.kind === "ready" ? held.rows : undefined;
	// Its address goes at its expiry, also while shown: rendered again then.
	const open = isOpen(shown, useNowUntil(shown.expiresAt));
	return (
		<RowSheet
			data={{ "data-things-link-sheet": shown.invite }}
			Icon={LinkIcon}
			line={t("linkSheetLine", shown.target === null ? t("linkThisPlace") : shown.target.name)}
			onClose={onClose}
			title={name(shown)}
		>
			{({ close }) => (
				<>
					<GoneCloses close={close} gone={gone} />
					{share === undefined || !open ? null : <ShowLink invite={shown.invite} share={share} />}
					<RowList>
						<ValueRow
							label={t("linkPointsTo")}
							value={shown.target === null ? t("linkThisPlace") : shown.target.name}
						/>
						<ValueRow label={t("inviteRole")} value={t(RUNG_WORD[shown.role])} />
						<ValueRow
							label={t("inviteUses")}
							value={
								shown.uses === "unlimited"
									? t("linkUsedUnlimited", shown.used)
									: t("linkUsed", shown.used, shown.uses)
							}
						/>
						<ValueRow label={t("linkExpires")} value={t("linkExpiresAt", shown.expiresAt)} />
						<ValueRow label={t("linkMadeBy")} value={setter(shown.by)} />
						{shown.group === null ? null : (
							<ValueRow Icon={GroupIcon} label={t("linkJoins")} value={shown.group.name} />
						)}
					</RowList>
					<HoldError hold={held} />
					{people === undefined || people.length === 0 ? null : (
						<>
							<RowHeading>{t("linkCame")}</RowHeading>
							<RowList data={{ "data-things-link-people": String(people.length) }}>
								{people.map(({ person, name: named, opens }) => (
									<PersonRow
										data={{ "data-things-link-person": person }}
										key={person}
										name={named}
										href={opens ? links.href({ kind: "person", workspace, person }) : undefined}
										person={person}
									/>
								))}
							</RowList>
						</>
					)}
					{share === undefined ? null : (
						<RowList>
							<ActionRow
								danger
								data={{ "data-things-link-revoke": shown.invite }}
								label={t("revokeOpen")}
								onChoose={() => setRevoking(true)}
							/>
						</RowList>
					)}
					{revoking && share !== undefined && link !== undefined && people !== undefined ? (
						<RevokeConfirm
							link={link}
							people={people}
							name={name(link)}
							onClose={() => setRevoking(false)}
							onDone={close}
							share={share}
						/>
					) : null}
				</>
			)}
		</RowSheet>
	);
}

/**
 * Show link: the link's address again, asked when pressed (`Workspace.inviteLink`: it never changes, so its answer
 * stays shown), to copy as the invite sheet shows a made one (`LinkToCopy`); for a link made before links were kept,
 * or one no longer to hand on, why there is none.
 */
function ShowLink({ invite, share }: { readonly invite: LinkRow["invite"]; readonly share: ShareTicks }) {
	const { t } = useMessages(page);
	const action = useAction(share);
	// `undefined`: not asked yet; `null`: the server keeps no link for it. Its answer, as the server gave it.
	const [url, setUrl] = useState<string | null | undefined>(undefined);
	if (url === undefined)
		return (
			<>
				<RowList>
					<ActionRow
						data={{ "data-things-link-show": invite }}
						disabled={action.pending}
						Icon={LinkIcon}
						label={t("linkShow")}
						onChoose={() =>
							action.run(async (ctx) => {
								const shown = await share.inviteLink({ invite }, ctx);
								setUrl(shown === null ? null : shown.url);
							})
						}
					/>
				</RowList>
				<ErrorLine text={action.error} />
			</>
		);
	if (url === null) return <RowNote data={{ "data-things-link-not-kept": invite }}>{t("linkNotKept")}</RowNote>;
	// The pressed row goes: the focus moves on to the link it showed.
	return (
		<div data-things-link-url={invite}>
			<LinkToCopy autoFocus url={url} />
		</div>
	);
}

/** Closes the sheet once its row is gone (an effect: the sheet's close is a history step). */
export function GoneCloses({ gone, close }: { readonly gone: boolean; readonly close: () => void }) {
	useEffect(() => {
		if (gone) close();
	}, [gone, close]);
	return null;
}

/**
 * Revoke's question over the live `link` (`ConfirmSheet`): the link stops at once; with people who came through it,
 * whether to remove them too (ticked to begin with): the role and the group membership the link gave them go, and
 * those the link made whom nothing else names leave the Pi.
 */
function RevokeConfirm({
	link,
	people,
	name,
	share,
	onClose,
	onDone,
}: {
	readonly link: LinkRow;
	/** The link's people, live (`InviteLink`), known: what the question names. */
	readonly people: readonly LinkPerson[];
	readonly name: string;
	readonly share: ShareTicks;
	readonly onClose: () => void;
	/** Revoked: the link's sheet closes too (asked from its row: nothing more). */
	readonly onDone?: () => void;
}) {
	const { t } = useMessages(page);
	const [remove, setRemove] = useState(true);
	const count = people.length;
	const names = (goes: boolean) => people.filter((person) => person.goes === goes).map((person) => person.name);
	const stay = names(false);
	const go = names(true);
	return (
		<ConfirmSheet
			act={t("revoke")}
			data={{ "data-things-revoke": link.invite }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				await share.revokeInvite({ invite: link.invite, removePeople: count > 0 && remove }, ctx);
				onDone?.();
			}}
			text={t("revokeText")}
			title={t("revokeTitle", name)}
		>
			{count === 0 ? null : (
				<>
					<RowList>
						<CheckRow
							checked={remove}
							data={{ "data-things-revoke-people": String(count) }}
							label={t("revokePeople", count)}
							onChange={setRemove}
						/>
					</RowList>
					{/* What the removal does, only while it is asked for. */}
					{!remove || stay.length === 0 ? null : (
						<RowNote>
							{t(
								link.group === null ? "revokePeopleLine" : "revokePeopleGroupLine",
								stay,
								link.group?.name ?? "",
							)}
						</RowNote>
					)}
					{!remove || go.length === 0 ? null : (
						<RowNote data={{ "data-things-revoke-goes": String(go.length) }}>{t("revokeGoesLine", go)}</RowNote>
					)}
				</>
			)}
		</ConfirmSheet>
	);
}
