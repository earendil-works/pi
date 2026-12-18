// `Invite { workspace, thing?, note?, onClose }` (target §10, §18): the invite sheet, for a Share holder. Its link always
// points at what the Share it opens from is about: the place, or `thing` there (a thing's own Share); the group page
// opens it with its role and group chosen to begin with. Two things are asked in place: the link's name ("Leo": its name
// for Admins here, and for a one-use link the newcomer's suggested name; the line under it says so), and Their role,
// a pick of the four rungs (Participant to begin with). The rest folds into Options, its line saying what they are now
// ("Unlimited uses · valid for 1 day"): Uses (unlimited to begin with, one, or a number, its field inline), Valid for
// (an hour to 90 days, a day to begin with), Also into a group (None or one of the groups an invite from here may join,
// `usePicker`'s `inviteGroup`, in a sheet). An Admin link used more than once says what it hands out. For a session,
// the machines its own agents work on (`InviteAgents`), which a newcomer who may send to them reaches. Then one Create
// link, and the link to copy (`Workspace.invite`), shown again from its row in Share by link (`LinkRows`). A
// link the server answered relative (the Pi has no public address) is completed with the page's origin; on a loopback
// address that link works only on this device, which the sheet says, with the offer of a public address
// (`PublicAddressSetup`, a plugin's).

import { Button, CopyButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	type AgentsThing,
	type GroupId,
	InviteAgents,
	type InviteUses,
	isLoopback,
	RUNGS,
	type Rung,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import {
	GroupIcon,
	InputRow,
	locatedThing,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useComponent,
	useHeld,
	useLocate,
	useMessages,
	useNames,
	useSheet,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useDialog, usePicker } from "@earendil-works/p4/v1/web/kit";
import { useMemo, useState } from "react";
import { PublicAddressSetup } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import styles from "./invite.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { PickSheet } from "./pick-sheet.tsx";
import { qrCode } from "./qr-code.ts";
import { FoldRow } from "./rows.tsx";
import type { ShareTicks } from "./share-ticks.ts";
import { INFO } from "./workspace-info.ts";

/** How long an invite may be valid, the first an hour, the rest days (the wire allows a minute to 90 days). */
const VALID = [
	{ key: "hour", ms: 60 * 60 * 1000 },
	...[1, 7, 30, 90].map((days) => ({ key: String(days), ms: days * 24 * 60 * 60 * 1000 })),
] as const;

/** The default validity: a day. */
const ONE_DAY = "1";

/** How long a link made without asking is valid (Copy invite link…): the sheet's default. */
export const LINK_VALID_MS = 24 * 60 * 60 * 1000;

/**
 * How often a link giving `role` made without asking may be used (Copy invite link…): the sheet's default, unlimited;
 * one for an Admin link, as a link copied without a question can't warn that everyone opening it becomes an Admin.
 */
export function linkUses(role: Rung): InviteUses {
	return role === "admin" ? 1 : "unlimited";
}

/** How many times the link may be used, as the sheet asks it. */
type Uses =
	| { readonly kind: "one" }
	| { readonly kind: "count"; readonly text: string }
	| { readonly kind: "unlimited" };

/** The group the link joins, as chosen: its id and name. */
type Joins = { readonly group: GroupId; readonly name: string };

/** The sheet the invite sheet opens over itself: the group's choices. */
const GROUP = "group";

/**
 * The invite sheet of `workspace` (of `thing` there when given), to begin with: the link's name `note` (empty when not
 * given), the role `role` (Participant when not given), joining group `group` (none when not given); the person may
 * change each.
 */
export function Invite({
	workspace,
	thing,
	note: initialNote = "",
	role: initialRole = "participant",
	group: initialGroup,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly note?: string;
	readonly role?: Rung;
	readonly group?: Joins;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const { sheet, open } = useDialog(onClose);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	// A thing's link names the thing (the same hold its Share holds for its path), else the place.
	const shared = locatedThing(useLocate(thing === undefined ? undefined : { kind: "thing", workspace, thing }));
	const [note, setNote] = useState(initialNote);
	const [role, setRole] = useState<Rung>(initialRole);
	const [uses, setUses] = useState<Uses>({ kind: "unlimited" });
	const [valid, setValid] = useState<string>(ONE_DAY);
	const [group, setGroup] = useState<Joins | undefined>(initialGroup);
	// Options folded to begin with (the defaults fit most links), unfolded when the opener chose a group: the group shows.
	const [options, setOptions] = useState(initialGroup !== undefined);
	// The link made, as the server answered it, and the note it was made with.
	const [made, setMade] = useState<{ readonly url: string; readonly note: string } | undefined>(undefined);
	const action = useAction(share);
	const validWords = useValidWords();
	if (!open) return null;
	const count = usesOf(uses);
	// A link being made: the form stays as it was sent until its answer, never showing a link it doesn't make.
	const frozen = action.pending;
	return (
		<SheetFrame onClose={sheet.close} title={t("inviteTitle")}>
			<div className={styles.sheet} data-things-invite={workspace}>
				<p className={styles.place} data-things-invite-to="">
					{shared !== undefined
						? names.thing(shared.kind, shared.name)
						: info === undefined || thing !== undefined
							? ""
							: names.place(info.kind, info.name)}
				</p>
				{made === undefined ? (
					<>
						<div className={styles.note}>
							<RowList>
								<InputRow
									autoFocus
									data={{ "data-things-invite-note": "" }}
									label={t("inviteNoteLabel")}
									onChange={(text) => (frozen ? undefined : setNote(text))}
									placeholder={t("inviteNotePlaceholder")}
									value={note}
								/>
							</RowList>
							<RowNote>{t("inviteNoteLine")}</RowNote>
						</div>
						<RowList>
							<PickRow
								data={{ "data-things-invite-role": role }}
								label={t("inviteRole")}
								onPick={frozen ? undefined : setRole}
								options={RUNGS.map((rung) => ({ value: rung, label: t(RUNG_WORD[rung]) }))}
								value={role}
							/>
							<FoldRow
								count={undefined}
								data={{ "data-things-invite-options": options ? "open" : "folded" }}
								description={
									options ? undefined : (
										<OptionsLine group={group} uses={uses} valid={valid} workspace={workspace} />
									)
								}
								label={t("inviteOptions")}
								onToggle={() => setOptions(!options)}
								open={options}
							/>
							{options ? (
								<>
									<UsesRows frozen={frozen} onUses={setUses} uses={uses} />
									<PickRow
										data={{ "data-things-invite-valid": valid }}
										label={t("expiresIn")}
										onPick={frozen ? undefined : setValid}
										options={VALID.map(({ key }) => ({ value: key, label: validWords(key) }))}
										value={valid}
									/>
									<GroupRow frozen={frozen} group={group} onGroup={setGroup} workspace={workspace} />
								</>
							) : null}
						</RowList>
						{role === "admin" && count !== 1 ? (
							<RowNote data={{ "data-things-invite-admin-many": "" }}>
								{t(thing === undefined ? "inviteAdminMany" : "inviteAdminManyThing")}
							</RowNote>
						) : null}
						<SessionMachines share={share} workspace={workspace} />
						<ErrorLine text={action.error} />
						<Button
							className={styles.create}
							data-things-invite-go=""
							disabled={share === undefined || count === undefined || action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									if (share === undefined || count === undefined) return;
									const trimmed = note.trim();
									const link = await share.invite(
										{
											...(trimmed === "" ? {} : { note: trimmed }),
											...(thing === undefined ? {} : { target: { thing } }),
											role,
											uses: count,
											expires: VALID.find(({ key }) => key === valid)?.ms,
											...(group === undefined ? {} : { group: group.group }),
										},
										ctx,
									);
									setMade({ url: link.url, note: trimmed });
								})
							}
						>
							{t("createLink")}
						</Button>
					</>
				) : (
					<Stack gap="small">
						<Text data-things-invite-for="">
							{made.note === "" ? t("inviteLink") : t("inviteLinkFor", made.note)}
						</Text>
						<Text className={styles.muted}>{t("inviteLinkAgain")}</Text>
						<LinkToCopy url={made.url} />
					</Stack>
				)}
			</div>
		</SheetFrame>
	);
}

/** Valid for's choices in words: "1 hour", "1 day", "7 days". */
function useValidWords(): (key: string) => string {
	const { t } = useMessages(page);
	return (key) => (key === "hour" ? t("hour") : t("days", Number(key)));
}

/** The folded Options' line: what the link's uses, validity and group are now ("Unlimited uses · valid for 1 day"). */
function OptionsLine({
	workspace,
	uses,
	valid,
	group,
}: {
	readonly workspace: WorkspaceId;
	readonly uses: Uses;
	readonly valid: string;
	readonly group: Joins | undefined;
}) {
	const { t } = useMessages(page);
	const validWords = useValidWords();
	const count = usesOf(uses);
	const used =
		count === "unlimited" ? t("usesUnlimitedLine") : count === undefined ? t("usesUnsetLine") : t("usesLine", count);
	const line = t("inviteOptionsLine", used, validWords(valid));
	return group === undefined ? line : <GroupLine group={group} line={line} workspace={workspace} />;
}

/** The folded Options' line with the group it joins, named as Also into a group names it (`nameOf`). */
function GroupLine({
	workspace,
	group,
	line,
}: {
	readonly workspace: WorkspaceId;
	readonly group: Joins;
	readonly line: string;
}) {
	const { t } = useMessages(page);
	const name = nameOf(useJoinable(workspace), group);
	return <>{t("inviteOptionsGroup", line, name)}</>;
}

/**
 * Invite link `url` as the server answered it, to copy: completed with the page's origin when relative (the Pi has no
 * public address), the note that it works only on this device where the page is on a loopback address (with a
 * plugin's offer of a public address), and its QR code. The invite sheet's made link and a link's Show link both.
 */
export function LinkToCopy({ url, autoFocus = false }: { readonly url: string; readonly autoFocus?: boolean }) {
	const { t } = useMessages(page);
	const absolute = new URL(url, location.origin);
	const local = !URL.canParse(url) && isLoopback(absolute);
	return (
		<Stack data-things-link-to-copy="" gap="small">
			<Input autoFocus={autoFocus} data-things-invite-url="" readOnly value={absolute.href} />
			<CopyButton data-things-invite-copy="" value={absolute.href}>
				{t("copy")}
			</CopyButton>
			{local ? <LocalOnly /> : null}
			<QrImage text={absolute.href} />
		</Stack>
	);
}

/**
 * The link as a QR code a phone scans: dark on light in every theme (scanners read a dark code on a light ground), in
 * its quiet zone of 4 modules.
 */
function QrImage({ text }: { readonly text: string }) {
	const { t } = useMessages(page);
	const modules = useMemo(() => qrCode({ text }), [text]);
	const size = modules.length + 8;
	const path = modules
		.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : [])))
		.join("");
	return (
		<svg
			aria-label={t("qrCodeLabel")}
			className={styles.qr}
			data-things-invite-qr=""
			role="img"
			shapeRendering="crispEdges"
			viewBox={`0 0 ${size} ${size}`}
		>
			<path d={path} />
		</svg>
	);
}

/** Under a link that works only on this device: says so, then a plugin's offer of a public address, if any. */
function LocalOnly() {
	const { t } = useMessages(page);
	const Setup = useComponent(PublicAddressSetup);
	return (
		<>
			<Text className={styles.muted} data-things-invite-local="">
				{t("inviteLinkLocal")}
			</Text>
			{Setup === undefined ? null : <Setup />}
		</>
	);
}

/** Uses: one, a number (its field inline under it, starting empty: Create waits for one typed), or unlimited. */
function UsesRows({
	uses,
	frozen,
	onUses,
}: {
	readonly uses: Uses;
	/** A link being made: read only. */
	readonly frozen: boolean;
	readonly onUses: (uses: Uses) => void;
}) {
	const { t } = useMessages(page);
	return (
		<>
			<PickRow
				data={{ "data-things-invite-uses": uses.kind }}
				label={t("inviteUses")}
				onPick={
					frozen
						? undefined
						: (kind) =>
								onUses(
									kind === "count" ? { kind, text: "" } : kind === "unlimited" ? { kind } : { kind: "one" },
								)
				}
				options={[
					{ value: "one", label: t("usesOne") },
					{ value: "count", label: t("usesNumber") },
					{ value: "unlimited", label: t("usesUnlimited") },
				]}
				value={uses.kind}
			/>
			{uses.kind === "count" ? (
				<InputRow
					autoFocus
					data={{ "data-things-invite-count": "" }}
					label={t("usesCount")}
					onChange={(text) => (frozen ? undefined : onUses({ kind: "count", text }))}
					placeholder="5"
					value={uses.text}
				/>
			) : null}
		</>
	);
}

/**
 * Also into a group: None, or one of the groups an invite from here may join (`usePicker`'s `inviteGroup`). The chosen
 * group is named as the rows held name it now (renamed while the sheet is open), by the name it was chosen with while
 * they load or once it left them: the pick stays.
 */
function GroupRow({
	workspace,
	group,
	frozen,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly group: Joins | undefined;
	/** A link being made: read only. */
	readonly frozen: boolean;
	readonly onGroup: (group: Joins | undefined) => void;
}) {
	const { t } = useMessages(page);
	const sheet = useSheet();
	const { listed, groups } = useJoinable(workspace);
	return (
		<>
			<ValueRow
				data={{ "data-things-invite-group": group?.group ?? "" }}
				label={t("inviteGroup")}
				onChoose={frozen ? undefined : () => sheet.open(GROUP)}
				value={group === undefined ? t("groupNone") : nameOf({ groups }, group)}
			/>
			<ErrorLine text={listed.kind === "failed" ? listed.error : undefined} />
			{sheet.isOpen(GROUP) ? (
				<PickSheet
					choices={[
						{ key: "", label: t("groupNone"), current: group === undefined },
						...[...groups]
							.sort((a, b) => a.name.localeCompare(b.name))
							.map((each) => ({
								key: each.group as string,
								label: each.name,
								Icon: GroupIcon,
								current: each.group === group?.group,
							})),
					]}
					data="group"
					onClose={sheet.close}
					onPick={(key) => {
						onGroup(groups.find((each) => each.group === key));
						sheet.close();
					}}
					title={t("inviteGroup")}
				/>
			) : null}
		</>
	);
}

/** The groups an invite from `workspace` may join (`usePicker`'s `inviteGroup`), held whole, by id and name. */
function useJoinable(workspace: WorkspaceId) {
	const listed = usePicker(workspace, { purpose: "inviteGroup" });
	const groups = useMemo(
		() =>
			listed.kind !== "ready"
				? []
				: listed.rows.flatMap((row) =>
						row.party.kind === "group" ? [{ group: row.party.group, name: row.name }] : [],
					),
		[listed],
	);
	return { listed, groups };
}

/**
 * `group`'s name as the joinable groups name it now (renamed while the sheet is open), else the name it was chosen
 * with (while they load, or once it left them: the pick stays).
 */
function nameOf(joinable: { readonly groups: readonly Joins[] }, group: Joins): string {
	return joinable.groups.find((each) => each.group === group.group)?.name ?? group.name;
}

/** The uses the sheet's choice sends (`undefined`: a number not yet a whole count of at least one). */
function usesOf(uses: Uses): InviteUses | undefined {
	switch (uses.kind) {
		case "one":
			return 1;
		case "unlimited":
			return "unlimited";
		case "count": {
			const count = Number(uses.text);
			return Number.isInteger(count) && count >= 1 ? count : undefined;
		}
	}
}

/**
 * For a session, the machines its own agents work on now (`InviteAgents`, the same whatever the link): a newcomer who
 * may send to the agent reaches them through it. Held for a Share holder only; nothing where no agent has a machine.
 */
function SessionMachines({
	workspace,
	share,
}: {
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks | undefined;
}) {
	const listed = useThings(workspace);
	const agents = useHeld(
		InviteAgents,
		share === undefined ? undefined : { workspace, agentsOn: MachineV1.name },
		AGENTS,
	);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const working = agents.kind === "ready" ? agents.held.data.agents.rows : undefined;
	return (
		<div data-things-invite-machines="">
			<HoldError hold={agents} />
			<HoldError hold={listed} />
			{rows === undefined || working === undefined ? null : <AgentMachines agents={working} rows={rows} />}
		</div>
	);
}

/** What the agents' machines' hold reads. */
const AGENTS = ["agents"] as const;

/**
 * For a session, the machines its own agents work on now (the World's answer, `InviteAgents`, the things
 * implementing `MachineV1` they have a tick on): what the newcomer reaches through the agent when they may send to it,
 * shown apart from their own use; nothing where no agent has a machine (outside a session no agents' rows exist).
 */
function AgentMachines({
	rows,
	agents,
}: {
	readonly rows: readonly ThingListRow[];
	readonly agents: readonly AgentsThing[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const working = new Set(agents.map(({ thing }) => thing));
	const machines = rows
		.filter((row) => working.has(row.thing))
		.map((row) => names.thing(row.kind, row.name))
		.sort((a, b) => a.localeCompare(b));
	if (machines.length === 0) return null;
	return (
		<RowNote data={{ "data-things-invite-agent-machines": "" }}>
			{t("previewAgentMachines", machines.join(", "))}
		</RowNote>
	);
}
