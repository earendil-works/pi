// `Invite { workspace, thing?, onClose }` (target §10, §18): the invite sheet, for a Share holder, on the settings rows
// (`rows.tsx`) like every Settings face; the group page opens it with its role and group chosen to begin with. The
// inviter's note ("Leo": the newcomer's suggested name, and the link's name for Admins here; the line under it says
// so) typed in place; Their role, a pick of the four rungs (an
// Admin link may be used more than once, so the sheet says what it hands out); To, this place or one thing living or
// coming down here the reader may share and whose kind's face shows Share (no login or machine), in a sheet of its own
// (one that leaves the list holds the link until the person chooses again, never this place in its stead); Uses, one, a
// number (its field inline) or unlimited; Valid for, an hour to 90 days, 7 days by default; Also into a group, None or
// one of the groups an invite from here may join (`usePicker`'s `inviteGroup`), in a sheet; then What they will see, folded
// to begin with (its count of things at its end), unfolded a muted summary in words per thing (`InvitePreview`, held
// for the link as it stands, live), and one Create link. Then
// the link to copy (`Workspace.invite`): the server keeps only its secret's hash, so it shows this once. A link the server
// answered relative (the Pi has no public address) is completed with the page's origin; on a loopback address that link
// works only on this device, which the sheet says, with the offer of a public address (`PublicAddressSetup`, a
// plugin's).

import { Button, CopyButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	type AgentsThing,
	compareNames,
	type GroupId,
	InviteAgents,
	InvitePreview,
	type InviteUses,
	isLoopback,
	NO_GROUP,
	NO_THING,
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
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useComponent,
	useHeld,
	useKindIcon,
	useManagedThings,
	useMessages,
	useMessageText,
	useNames,
	useSheet,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useDialog, usePicker, useThingFaces } from "@earendil-works/p4/v1/web/kit";
import { useMemo, useState } from "react";
import { PublicAddressSetup } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { HoldError } from "./hold-error.tsx";
import styles from "./invite.module.css";
import { type PreviewLine, previewLines } from "./invite-preview.ts";
import { useKindsData } from "./kinds-data.ts";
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

/** The default validity: 7 days. */
const SEVEN_DAYS = "7";

/** How many times the link may be used, as the sheet asks it. */
type Uses =
	| { readonly kind: "one" }
	| { readonly kind: "count"; readonly text: string }
	| { readonly kind: "unlimited" };

/** The group the link joins, as chosen: its id and name. */
type Joins = { readonly group: GroupId; readonly name: string };

/** The sheets the invite sheet opens over itself: To's choices and the group's. */
const TO = "to";
const GROUP = "group";

/**
 * The invite sheet of `workspace`, to begin with: its target `thing` there, the role `role` (Participant when not
 * given), joining group `group` (none when not given); the person may change each.
 */
export function Invite({
	workspace,
	thing,
	role: initialRole = "participant",
	group: initialGroup,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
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
	const targets = useTargets(workspace);
	const [note, setNote] = useState("");
	const [role, setRole] = useState<Rung>(initialRole);
	// The person's choice: a thing, or this place (`undefined`); kept as chosen, whatever the list does meanwhile.
	const [chosen, setTarget] = useState<ThingId | undefined>(thing);
	const target = linkTarget(chosen, targets);
	const [uses, setUses] = useState<Uses>({ kind: "one" });
	const [valid, setValid] = useState<string>(SEVEN_DAYS);
	const [group, setGroup] = useState<Joins | undefined>(initialGroup);
	// The link made, and the note it was made with.
	const [made, setMade] = useState<
		{ readonly url: string; readonly note: string; readonly local: boolean } | undefined
	>(undefined);
	const action = useAction(share);
	if (!open) return null;
	const count = usesOf(uses);
	// A link being made: the form stays as it was sent until its answer, never showing a link it doesn't make.
	const frozen = action.pending;
	return (
		<SheetFrame onClose={sheet.close} title={t("inviteTitle")}>
			<div className={styles.sheet} data-things-invite={workspace}>
				<p className={styles.place}>{info === undefined ? "" : names.place(info.kind, info.name)}</p>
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
							<TargetRow chosen={chosen} frozen={frozen} onTarget={setTarget} targets={targets} />
							<UsesRows frozen={frozen} onUses={setUses} uses={uses} />
							<PickRow
								data={{ "data-things-invite-valid": valid }}
								label={t("expiresIn")}
								onPick={frozen ? undefined : setValid}
								options={VALID.map(({ key }) => ({
									value: key,
									label: key === "hour" ? t("hour") : t("days", Number(key)),
								}))}
								value={valid}
							/>
							<GroupRow frozen={frozen} group={group} onGroup={setGroup} workspace={workspace} />
						</RowList>
						{role === "admin" && count !== 1 ? (
							<RowNote data={{ "data-things-invite-admin-many": "" }}>{t("inviteAdminMany")}</RowNote>
						) : null}
						<Preview group={group?.group} role={role} share={share} target={target} workspace={workspace} />
						<ErrorLine text={action.error} />
						<Button
							className={styles.create}
							data-things-invite-go=""
							disabled={share === undefined || target === undefined || count === undefined || action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									if (share === undefined || target === undefined || count === undefined) return;
									const trimmed = note.trim();
									const link = await share.invite(
										{
											...(trimmed === "" ? {} : { note: trimmed }),
											...(target.kind === "thing" ? { target: { thing: target.thing } } : {}),
											role,
											uses: count,
											expires: VALID.find(({ key }) => key === valid)?.ms,
											...(group === undefined ? {} : { group: group.group }),
										},
										ctx,
									);
									const url = new URL(link.url, location.origin);
									setMade({ url: url.href, note: trimmed, local: !URL.canParse(link.url) && isLoopback(url) });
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
						<Input data-things-invite-url="" readOnly value={made.url} />
						<CopyButton data-things-invite-copy="" value={made.url}>
							{t("copy")}
						</CopyButton>
						<Text className={styles.muted}>{t("inviteLinkOnce")}</Text>
						{made.local ? <LocalOnly /> : null}
						<QrImage text={made.url} />
					</Stack>
				)}
			</div>
		</SheetFrame>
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

/**
 * To: this place, or one of `targets` (`undefined` while they load), as a row whose sheet lists them. A chosen thing
 * the list doesn't offer (yet, or any more) is named by no raw id: "Loading…", or "Not available any more" with a
 * line asking to choose again.
 */
function TargetRow({
	targets,
	chosen,
	frozen,
	onTarget,
}: {
	readonly targets: Targets;
	readonly chosen: ThingId | undefined;
	/** A link being made: read only. */
	readonly frozen: boolean;
	readonly onTarget: (target: ThingId | undefined) => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const sheet = useSheet();
	const rows = targets.kind === "ready" ? targets.rows : undefined;
	const row = rows?.find((each) => each.thing === chosen);
	const value =
		chosen === undefined
			? t("inviteThisPlace")
			: row !== undefined
				? names.thing(row.kind, row.name)
				: t(rows === undefined ? "inviteTargetLoading" : "inviteTargetGone");
	return (
		<>
			<ValueRow
				data={{ "data-things-invite-target": chosen ?? "" }}
				label={t("inviteTarget")}
				onChoose={frozen ? undefined : () => sheet.open(TO)}
				value={value}
			/>
			{chosen !== undefined && row === undefined && rows !== undefined ? (
				<RowNote data={{ "data-things-invite-target-gone": chosen }}>{t("inviteTargetAgain")}</RowNote>
			) : null}
			<ErrorLine text={targets.kind === "failed" ? targets.error : undefined} />
			{sheet.isOpen(TO) ? (
				<PickSheet
					choices={[
						{ key: "", label: t("inviteThisPlace"), current: chosen === undefined },
						...(rows ?? []).map((each) => ({
							key: each.thing as string,
							label: names.thing(each.kind, each.name),
							Icon: icon(each.kind),
							current: each.thing === chosen,
						})),
					]}
					data="target"
					onClose={sheet.close}
					onPick={(key) => {
						onTarget(key === "" ? undefined : rows?.find((each) => each.thing === key)?.thing);
						sheet.close();
					}}
					title={t("inviteTarget")}
				/>
			) : null}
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
	return (
		<>
			<ValueRow
				data={{ "data-things-invite-group": group?.group ?? "" }}
				label={t("inviteGroup")}
				onChoose={frozen ? undefined : () => sheet.open(GROUP)}
				value={
					group === undefined
						? t("groupNone")
						: (groups.find((each) => each.group === group.group)?.name ?? group.name)
				}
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
 * The things an invite from `workspace` may name, by name: those the reader may share there (each row's `shares`, the
 * World's per-thing decision by the rule the write checks) whose kind's Settings face shows Share (`useThingFaces`: no
 * invite to a login or a machine), live as the list is, managed rows too; loading, or the list's refusal. Hidden ones
 * apply to nobody.
 */
function useTargets(workspace: WorkspaceId): Targets {
	// The management listing: a thing its reader may share without being let in on (Share only) is a target too.
	const listed = useManagedThings(workspace);
	const faces = useThingFaces();
	return useMemo((): Targets => {
		if (listed.kind === "failed") return { kind: "failed", error: listed.error };
		if (listed.kind !== "ready") return LOADING_TARGETS;
		const rows = listed.rows.filter((row) => !row.hidden && row.shares && faces(row.kind).share).sort(compareNames);
		return { kind: "ready", rows };
	}, [listed, faces]);
}

/** The things a link may name (see `useTargets`): loading, the list's refusal, or its rows. */
type Targets =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly rows: readonly ThingListRow[] };

const LOADING_TARGETS: Targets = { kind: "loading" };

/** Where a link goes: this place, or one thing there. */
type LinkTarget = { readonly kind: "place" } | { readonly kind: "thing"; readonly thing: ThingId };

/**
 * The link's target as `chosen` names it: this place only when the person chose it (`chosen` undefined); a thing only
 * while `targets` offers it. `undefined` while the list loads or is refused, or once the chosen thing has left it
 * (removed, hidden, no longer theirs to share): no link and no preview until they choose again, never the whole
 * place in its stead.
 */
function linkTarget(chosen: ThingId | undefined, targets: Targets): LinkTarget | undefined {
	if (chosen === undefined) return PLACE;
	return targets.kind === "ready" && targets.rows.some((row) => row.thing === chosen)
		? { kind: "thing", thing: chosen }
		: undefined;
}

const PLACE: LinkTarget = { kind: "place" };

/**
 * What a newcomer coming in by the link would get here, in words per thing: the World's answer (`InvitePreview`, the
 * link's rung and the group's rows by the same rules as their answers), held for the link as it stands and live (a
 * group's role or a thing made here changes it; another rung, target or group holds its own; none while the target is
 * undecided: loading, or the chosen thing gone); then, for a session, the machines its own agents work on
 * (`InviteAgents`, the same whatever the link), apart from what the newcomer may use. Held for a Share holder only.
 */
function Preview({
	workspace,
	share,
	role,
	target,
	group,
}: {
	readonly workspace: WorkspaceId;
	readonly share: ShareTicks | undefined;
	readonly role: Rung;
	readonly target: LinkTarget | undefined;
	readonly group: GroupId | undefined;
}) {
	const { t } = useMessages(page);
	const kinds = useKindsData(["kinds"])?.kinds;
	const listed = useThings(workspace);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const thing = target?.kind === "thing" ? target.thing : NO_THING;
	const previewed = useHeld(
		InvitePreview,
		share === undefined || target === undefined ? undefined : { workspace, thing, role, group: group ?? NO_GROUP },
		THINGS,
	);
	const agents = useHeld(
		InviteAgents,
		share === undefined ? undefined : { workspace, agentsOn: MachineV1.name },
		AGENTS,
	);
	const given = previewed.kind === "ready" ? previewed.held.data.things.rows : undefined;
	const lines = useMemo(
		() =>
			kinds === undefined || rows === undefined || given === undefined
				? undefined
				: [...previewLines(rows, kinds, given)].sort((a, b) => compareNames(a.row, b.row)),
		[kinds, rows, given],
	);
	const working = agents.kind === "ready" ? agents.held.data.agents.rows : undefined;
	// Folded to begin with: the details are long, and the sheet's rows say the link's role already.
	const [open, setOpen] = useState(false);
	return (
		<div className={styles.preview} data-things-invite-preview="">
			<RowList>
				<FoldRow
					count={lines?.length}
					data={{ "data-things-invite-preview-fold": open ? "open" : "folded" }}
					label={t("previewTitle")}
					onToggle={() => setOpen(!open)}
					open={open}
				/>
			</RowList>
			{/* A refusal or failure shows folded too: never as if there were nothing to see. */}
			<HoldError hold={previewed} />
			<HoldError hold={agents} />
			<HoldError hold={listed} />
			{open ? <PreviewLines lines={lines} rows={rows} working={working} /> : null}
		</div>
	);
}

/** The preview's lines unfolded (see `Preview`): a muted line per thing, then a session's agents' machines. */
function PreviewLines({
	lines,
	rows,
	working,
}: {
	readonly lines: readonly PreviewLine[] | undefined;
	readonly rows: readonly ThingListRow[] | undefined;
	readonly working: readonly AgentsThing[] | undefined;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const names = useNames();
	return (
		<div className={styles.summary} data-things-invite-preview-lines="">
			{lines !== undefined && lines.length === 0 ? <p>{t("previewNothing")}</p> : null}
			{lines === undefined
				? null
				: lines.map(({ row, ticks }) => (
						<p data-things-invite-preview-line={row.thing} key={row.thing}>
							{t(
								"previewLine",
								names.thing(row.kind, row.name),
								ticks.map((tick) => text(tick.label)).join(", "),
							)}
						</p>
					))}
			{rows === undefined || working === undefined ? null : <AgentMachines agents={working} rows={rows} />}
		</div>
	);
}

/** What the preview's hold reads. */
const THINGS = ["things"] as const;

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
	return <p data-things-invite-agent-machines="">{t("previewAgentMachines", machines.join(", "))}</p>;
}
