// `Invite { workspace, thing?, onClose }` (target §10, §18): the invite sheet, for a Share holder, on the settings rows
// (`rows.tsx`) like every Settings face; the group page opens it with its role and group chosen to begin with. The
// inviter's note ("Leo": the newcomer's suggested name, and the link's name for Admins here; the line under it says
// so) typed in place; Their role, a pick of the four rungs (an
// Admin link may be used more than once, so the sheet says what it hands out); To, this place or one thing living or
// coming down here the reader may share and whose kind's face shows Share (no login or machine), in a sheet of its own
// (one that leaves the list holds the link until the person chooses again, never this place in its stead); Uses, one, a
// number (its field inline) or unlimited; Valid for, an hour to 90 days, 7 days by default; Also into a group, None or
// one of the groups an invite from here may join (`usePicker`'s `inviteGroup`), in a sheet; then What they will see, a
// muted summary in words per thing (`invitePreview`), and one Create link. Then the link to copy (`Workspace.invite`):
// its secret is only in its fragment and the server keeps only its hash, so it shows this once.

import { Button, CopyButton, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	compareNames,
	type GroupId,
	type InviteUses,
	RUNGS,
	type Rung,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import {
	GroupIcon,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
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
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./invite.module.css";
import { previewLines } from "./invite-preview.ts";
import { useKindsData } from "./kinds-data.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import { PickSheet } from "./pick-sheet.tsx";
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
	const [made, setMade] = useState<{ readonly url: string; readonly note: string } | undefined>(undefined);
	const action = useAction(share);
	if (!open) return null;
	const count = usesOf(uses);
	// A link being made: the form stays as it was sent until its answer, never showing a link it doesn't make.
	const frozen = action.pending;
	return (
		<SheetFrame
			onClose={sheet.close}
			title={t("inviteTitle", info === undefined ? "" : names.place(info.kind, info.name))}
		>
			<div className={styles.sheet} data-things-invite={workspace}>
				{made === undefined ? (
					<>
						<RowList>
							<InputRow
								data={{ "data-things-invite-note": "" }}
								label={t("inviteNoteLabel")}
								onChange={(text) => (frozen ? undefined : setNote(text))}
								placeholder={t("inviteNotePlaceholder")}
								value={note}
							/>
						</RowList>
						<RowNote>{t("inviteNoteLine")}</RowNote>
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
									setMade({ url: new URL(link.url, location.origin).href, note: trimmed });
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
					</Stack>
				)}
			</div>
		</SheetFrame>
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
 * What a newcomer coming in by the link would get here, in words per thing: the World's answer
 * (`Workspace.invitePreview`, the link's rung and the group's rows by the same rules as their answers), asked again as
 * the rung, the target or the group changes (none while the target is undecided: loading, or the chosen thing gone);
 * then, for a session, the machines its own agents work on, apart from what the newcomer may use.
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
	const text = useMessageText();
	const names = useNames();
	const kinds = useKindsData(["kinds"])?.kinds;
	const listed = useThings(workspace);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const previewed = usePreviewed(share, role, target, group);
	const lines = useMemo(
		() =>
			kinds === undefined || rows === undefined || previewed.kind !== "ready"
				? undefined
				: [...previewLines(rows, kinds, previewed.things)].sort((a, b) => compareNames(a.row, b.row)),
		[kinds, rows, previewed],
	);
	return (
		<>
			<RowHeading>{t("previewTitle")}</RowHeading>
			<div className={styles.summary} data-things-invite-preview="">
				{previewed.kind === "failed" ? <ErrorLine text={previewed.error} /> : null}
				{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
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
				{rows === undefined || previewed.kind !== "ready" ? null : (
					<AgentMachines agents={previewed.agents} rows={rows} />
				)}
			</div>
		</>
	);
}

/** The World's preview of a link (see `Preview`), asked again as its settings change. */
type Previewed =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly things: readonly { readonly thing: ThingId; readonly ticks: readonly string[] }[];
			readonly agents: readonly ThingId[];
	  };

/**
 * Asks `share.invitePreview` for the link as it stands through the component's `useAction`, again when it changes (not
 * when only the language does); its answer only for the asking it answers. The agents' machines are the same whatever the link: asked until an answer brings them, then kept.
 */
function usePreviewed(
	share: ShareTicks | undefined,
	role: Rung,
	target: LinkTarget | undefined,
	group: GroupId | undefined,
): Previewed {
	const [answered, setAnswered] = useState<Answered | undefined>(undefined);
	const agents = useRef<readonly ThingId[] | undefined>(undefined);
	// The preview of the latest link asked: one asked while another is out goes at once, the one before aborted.
	const action = useAction(share);
	const ask = useEffectEvent(action.overlap);
	// The target by value (a thing's is a new object each render): undecided, this place, or the thing.
	const undecided = target === undefined;
	const thing = target?.kind === "thing" ? target.thing : undefined;
	// One object per link asked: the same link asked again after another (A, B, A) is a new one.
	const request = useMemo(
		(): Request | undefined => (share === undefined || undecided ? undefined : { share, role, thing, group }),
		[share, role, undecided, thing, group],
	);
	useEffect(() => {
		if (request === undefined) return;
		const abort = new AbortController();
		const answer = (previewed: Previewed) => {
			if (!abort.signal.aborted) setAnswered({ request, previewed });
		};
		const args = {
			role: request.role,
			...(request.thing === undefined ? {} : { target: { thing: request.thing } }),
			...(request.group === undefined ? {} : { group: request.group }),
			// A session's agents' machines, shown apart.
			...(agents.current === undefined ? { agentsOn: MachineV1.name } : {}),
		};
		void ask((ctx) => request.share.invitePreview(args, withAbortSignal(abort.signal, ctx))).then((preview) => {
			if (preview.kind === "failed") return answer({ kind: "failed", error: preview.error });
			agents.current ??= preview.value.agents;
			answer({ kind: "ready", things: preview.value.things, agents: agents.current });
		});
		return () => abort.abort();
	}, [request]);
	// An answer shows only for the asking it answers: another link, or one asked again, is loading at once.
	return request !== undefined && answered?.request === request ? answered.previewed : LOADING;
}

/** A preview asked: the link as it stood. */
type Request = {
	readonly share: ShareTicks;
	readonly role: Rung;
	readonly thing: ThingId | undefined;
	readonly group: GroupId | undefined;
};

/** A preview and the asking it answers. */
type Answered = { readonly request: Request; readonly previewed: Previewed };

const LOADING: Previewed = { kind: "loading" };

/**
 * For a session, the machines its own agents work on now (the World's answer, `previewed.agents`, the things
 * implementing `MachineV1` they have a tick on): what the newcomer reaches through the agent when they may send to it,
 * shown apart from their own use; nothing where no agent has a machine (outside a session no agents' rows exist).
 */
function AgentMachines({
	rows,
	agents,
}: {
	readonly rows: readonly ThingListRow[];
	readonly agents: readonly ThingId[];
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const working = new Set(agents);
	const machines = rows
		.filter((row) => working.has(row.thing))
		.map((row) => names.thing(row.kind, row.name))
		.sort((a, b) => a.localeCompare(b));
	if (machines.length === 0) return null;
	return <p data-things-invite-agent-machines="">{t("previewAgentMachines", machines.join(", "))}</p>;
}
