// `Invite { workspace, thing?, onClose }` (target §10, §18): the invite sheet, for a Share holder. The rung the link
// gives (any of the four: an Admin link may be used more than once, so the sheet says what it hands out), its target
// (this place, or one thing living or coming down here that the reader may share; one that leaves the list holds
// the link until the person chooses again, never this place in its stead), its uses (one, a number, or
// unlimited), how long it is valid (an hour to 90 days, 7 days by default), an optional group (the groups an invite
// from here may join, `usePicker`'s `inviteGroup`), the inviter's note ("for Leo": the newcomer names themself), and a
// preview in words per thing of what a newcomer would see (`invitePreview`, from `useThings` and the kinds' tables on
// the page). Then the link to copy (`Workspace.invite`); its secret is only in its fragment.

import {
	Button,
	CopyButton,
	Dropdown,
	Field,
	Input,
	SegmentedControl,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type GroupId,
	type InviteUses,
	MachineV1,
	type Rung,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	compareNames,
	SheetFrame,
	useAction,
	useHeld,
	useManagedThings,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePopup,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { previewLines } from "./invite-preview.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { PartyPicker } from "./party-picker.tsx";
import { RUNGS } from "./rungs.ts";
import type { ShareTicks } from "./share-ticks.ts";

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

/** The invite sheet of `workspace`, its target `thing` there to begin with when given. */
export function Invite({
	workspace,
	thing,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing?: ThingId;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const { sheet, open } = useDialog(onClose);
	// A phone's segments are 48 px tall (page.md's touch targets).
	const segment = useNarrowViewport() ? styles.touch : undefined;
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const share = withTicks(held.kind === "ready" ? held.ref : undefined, "share");
	const targets = useTargets(workspace);
	const [note, setNote] = useState("");
	const [role, setRole] = useState<Rung>("participant");
	// The person's choice: a thing, or this place (`undefined`); kept as chosen, whatever the list does meanwhile.
	const [chosen, setTarget] = useState<ThingId | undefined>(thing);
	const target = linkTarget(chosen, targets);
	const [uses, setUses] = useState<Uses>({ kind: "one" });
	const [valid, setValid] = useState<string>(SEVEN_DAYS);
	const [group, setGroup] = useState<{ readonly group: GroupId; readonly label: string } | undefined>(undefined);
	// The link made, and the note it was made with.
	const [made, setMade] = useState<{ readonly url: string; readonly note: string } | undefined>(undefined);
	const action = useAction();
	if (!open) return null;
	const count = usesOf(uses);
	return (
		<SheetFrame onClose={sheet.close} title={t("inviteTitle", info?.name ?? "")}>
			<div className={styles.fields} data-things-invite={workspace}>
				{made === undefined ? (
					<>
						<Field.Root>
							<Field.Label>{t("inviteNote")}</Field.Label>
							<Input data-things-invite-note="" onValueChange={(value: string) => setNote(value)} value={note} />
							<Field.Description>{t("inviteNoteHint")}</Field.Description>
						</Field.Root>
						<Stack gap="xSmall">
							<Text>{t("inviteRole")}</Text>
							<SegmentedControl.Root
								onValueChange={(value) => setRole(RUNGS.find((each) => each === value[0]) ?? "participant")}
								value={[role]}
							>
								{RUNGS.map((each) => (
									<SegmentedControl.Item
										className={segment}
										data-things-invite-role={each}
										key={each}
										value={each}
									>
										{t(RUNG_WORD[each])}
									</SegmentedControl.Item>
								))}
							</SegmentedControl.Root>
						</Stack>
						<TargetField chosen={chosen} onTarget={setTarget} targets={targets} />
						<UsesField onUses={setUses} uses={uses} />
						{role === "admin" && count !== 1 ? (
							<Text className={styles.hint} data-things-invite-admin-many="">
								{t("inviteAdminMany")}
							</Text>
						) : null}
						<ValidField onValid={setValid} valid={valid} />
						<GroupField group={group} onGroup={setGroup} workspace={workspace} />
						<Preview group={group?.group} role={role} share={share} target={target} workspace={workspace} />
						<ActionError text={action.error} />
						<Button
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
							{t("makeLink")}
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
					</Stack>
				)}
			</div>
		</SheetFrame>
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
 * World's per-thing decision by the rule the write checks), live as the list is, managed rows too (`undefined` while it
 * loads). Hidden ones apply to nobody.
 */
function useTargets(workspace: WorkspaceId): readonly ThingListRow[] | undefined {
	// The management listing: a thing its reader may share without being let in on (Share only) is a target too.
	const listed = useManagedThings(workspace);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	return useMemo(() => rows?.filter((row) => !row.hidden && row.shares).sort(compareNames), [rows]);
}

/** Where a link goes: this place, or one thing there. */
type LinkTarget = { readonly kind: "place" } | { readonly kind: "thing"; readonly thing: ThingId };

/**
 * The link's target as `chosen` names it: this place only when the person chose it (`chosen` undefined); a thing only
 * while `targets` offers it. `undefined` while the list loads or once the chosen thing has left it (removed, hidden,
 * no longer theirs to share): no link and no preview until they choose again, never the whole place in its stead.
 */
function linkTarget(chosen: ThingId | undefined, targets: readonly ThingListRow[] | undefined): LinkTarget | undefined {
	if (chosen === undefined) return PLACE;
	return targets?.some((row) => row.thing === chosen) === true ? { kind: "thing", thing: chosen } : undefined;
}

const PLACE: LinkTarget = { kind: "place" };

/**
 * The link's target: this place, or one of `targets` (`undefined` while they load). A chosen thing the list doesn't
 * offer (yet, or any more) is named by no raw id: "Loading…", or "Not available any more" with a line asking to choose
 * again.
 */
function TargetField({
	targets,
	chosen,
	onTarget,
}: {
	readonly targets: readonly ThingListRow[] | undefined;
	readonly chosen: ThingId | undefined;
	readonly onTarget: (target: ThingId | undefined) => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const popup = usePopup();
	const offered = (targets ?? []).map((row) => ({
		value: row.thing as string,
		label: names.thing(row.kind, row.name),
		disabled: false,
	}));
	const missing = chosen !== undefined && !offered.some((item) => item.value === chosen);
	const items = [
		{ value: "", label: t("inviteThisPlace"), disabled: false },
		...offered,
		...(missing
			? [
					{
						value: chosen as string,
						label: t(targets === undefined ? "inviteTargetLoading" : "inviteTargetGone"),
						disabled: true,
					},
				]
			: []),
	];
	return (
		<Stack gap="xSmall">
			<Dropdown.Root
				{...popup}
				items={items}
				onValueChange={(value: string | null) => {
					// Only this place or a thing the list offers is chosen; the missing one's item stays where it was.
					if (value === "") onTarget(undefined);
					else {
						const row = targets?.find((each) => each.thing === value);
						if (row !== undefined) onTarget(row.thing);
					}
				}}
				value={chosen ?? ""}
			>
				<Dropdown.Label>{t("inviteTarget")}</Dropdown.Label>
				<Dropdown.Trigger data-things-invite-target="">
					<Dropdown.Value />
					<Dropdown.Icon />
				</Dropdown.Trigger>
				<Dropdown.Portal>
					<Dropdown.Positioner>
						<Dropdown.Popup>
							<Dropdown.List>
								{items.map((item) => (
									<Dropdown.Item
										data-things-invite-target-item={item.value}
										disabled={item.disabled}
										key={item.value}
										value={item.value}
									>
										<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									</Dropdown.Item>
								))}
							</Dropdown.List>
						</Dropdown.Popup>
					</Dropdown.Positioner>
				</Dropdown.Portal>
			</Dropdown.Root>
			{missing && targets !== undefined ? (
				<Text className={styles.hint} data-things-invite-target-gone={chosen}>
					{t("inviteTargetAgain")}
				</Text>
			) : null}
		</Stack>
	);
}

/** One use, a number of uses, or unlimited. */
function UsesField({ uses, onUses }: { readonly uses: Uses; readonly onUses: (uses: Uses) => void }) {
	const { t } = useMessages(page);
	const segment = useNarrowViewport() ? styles.touch : undefined;
	return (
		<Stack gap="xSmall">
			<Text>{t("inviteUses")}</Text>
			<SegmentedControl.Root onValueChange={(value) => onUses(usesChoice(value[0]))} value={[uses.kind]}>
				<SegmentedControl.Item className={segment} data-things-invite-uses="one" value="one">
					{t("usesOne")}
				</SegmentedControl.Item>
				<SegmentedControl.Item className={segment} data-things-invite-uses="count" value="count">
					{t("usesNumber")}
				</SegmentedControl.Item>
				<SegmentedControl.Item className={segment} data-things-invite-uses="unlimited" value="unlimited">
					{t("usesUnlimited")}
				</SegmentedControl.Item>
			</SegmentedControl.Root>
			{uses.kind === "count" ? (
				<Field.Root>
					<Field.Label>{t("usesCount")}</Field.Label>
					<Input
						data-things-invite-count=""
						inputMode="numeric"
						onValueChange={(text: string) => onUses({ kind: "count", text })}
						value={uses.text}
					/>
				</Field.Root>
			) : null}
		</Stack>
	);
}

/** The uses a segment picked stands for (a number starts empty: Make waits for one typed). */
function usesChoice(value: unknown): Uses {
	if (value === "count") return { kind: "count", text: "" };
	return value === "unlimited" ? { kind: "unlimited" } : { kind: "one" };
}

/** How long the link is valid: an hour to 90 days. */
function ValidField({ valid, onValid }: { readonly valid: string; readonly onValid: (valid: string) => void }) {
	const { t } = useMessages(page);
	const popup = usePopup();
	const label = (key: string) => (key === "hour" ? t("hour") : t("days", Number(key)));
	return (
		<Dropdown.Root
			{...popup}
			items={VALID.map(({ key }) => ({ value: key, label: label(key) }))}
			onValueChange={(value: string | null) => onValid(value ?? SEVEN_DAYS)}
			value={valid}
		>
			<Dropdown.Label>{t("expiresIn")}</Dropdown.Label>
			<Dropdown.Trigger data-things-invite-valid="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{VALID.map(({ key }) => (
								<Dropdown.Item data-things-invite-valid-item={key} key={key} value={key}>
									<Dropdown.ItemText>{label(key)}</Dropdown.ItemText>
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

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
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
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
		<Stack data-things-invite-preview="" gap="xSmall">
			<Text>{t("previewTitle")}</Text>
			{previewed.kind === "failed" ? <ActionError failure={previewed.error} /> : null}
			{lines !== undefined && lines.length === 0 ? <Text className={styles.hint}>{t("previewNothing")}</Text> : null}
			{lines === undefined ? null : (
				<ul className={styles.rows} data-things-invite-preview-ready="">
					{lines.map(({ row, ticks }) => (
						<li className={styles.row} data-things-invite-preview-line={row.thing} key={row.thing}>
							{t(
								"previewLine",
								names.thing(row.kind, row.name),
								ticks.map((tick) => text(tick.label)).join(", "),
							)}
						</li>
					))}
				</ul>
			)}
			{rows === undefined || previewed.kind !== "ready" ? null : (
				<AgentMachines agents={previewed.agents} rows={rows} />
			)}
		</Stack>
	);
}

/** The World's preview of a link (see `Preview`), asked again as its settings change. */
type Previewed =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: unknown }
	| {
			readonly kind: "ready";
			readonly things: readonly { readonly thing: ThingId; readonly ticks: readonly string[] }[];
			readonly agents: readonly ThingId[];
	  };

/**
 * Asks `share.invitePreview` for the link as it stands, again when it changes; the latest answer only. The agents'
 * machines are the same whatever the link: asked until an answer brings them, then kept.
 */
function usePreviewed(
	share: ShareTicks | undefined,
	role: Rung,
	target: LinkTarget | undefined,
	group: GroupId | undefined,
): Previewed {
	const [previewed, setPreviewed] = useState<Previewed>(LOADING);
	const agents = useRef<readonly ThingId[] | undefined>(undefined);
	// The target by value (a thing's is a new object each render): undecided, this place, or the thing.
	const undecided = target === undefined;
	const thing = target?.kind === "thing" ? target.thing : undefined;
	useEffect(() => {
		setPreviewed(LOADING);
		if (share === undefined || undecided) return;
		const abort = new AbortController();
		const context = withAbortSignal(abort.signal, BACKGROUND_CONTEXT);
		const args = {
			role,
			...(thing === undefined ? {} : { target: { thing } }),
			...(group === undefined ? {} : { group }),
			// A session's agents' machines, shown apart.
			...(agents.current === undefined ? { agentsOn: MachineV1.name } : {}),
		};
		share.invitePreview(args, context).then(
			(answer) => {
				if (abort.signal.aborted) return;
				agents.current ??= answer.agents;
				setPreviewed({ kind: "ready", things: answer.things, agents: agents.current });
			},
			(error: unknown) => {
				if (!abort.signal.aborted) setPreviewed({ kind: "failed", error });
			},
		);
		return () => abort.abort();
	}, [share, role, undecided, thing, group]);
	return previewed;
}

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
	return (
		<Text className={styles.hint} data-things-invite-agent-machines="">
			{t("previewAgentMachines", machines.join(", "))}
		</Text>
	);
}

/** The optional group: the groups an invite from here may join, searched (the picker's `inviteGroup`); one, or none. */
function GroupField({
	workspace,
	group,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly group: { readonly group: GroupId; readonly label: string } | undefined;
	readonly onGroup: (group: { readonly group: GroupId; readonly label: string } | undefined) => void;
}) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	return (
		<Stack data-things-invite-group="" gap="xSmall">
			<PartyPicker
				label={t("inviteGroup")}
				onPick={({ party, name }) => {
					// The inviteGroup list offers groups only.
					if (party.kind === "group") onGroup({ group: party.group, label: name });
				}}
				purpose="inviteGroup"
				workspace={workspace}
			/>
			{group === undefined ? null : (
				<Stack align="center" direction="row" gap="small">
					<Text data-things-invite-group-chosen={group.group}>{group.label}</Text>
					<Button
						className={narrow ? styles.touch : undefined}
						density={narrow ? undefined : "compact"}
						hierarchy="tertiary"
						onClick={() => onGroup(undefined)}
					>
						{t("noGroup")}
					</Button>
				</Stack>
			)}
		</Stack>
	);
}
