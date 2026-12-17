// The session's prompt settings, using the prompt plugin's settings and make parts at the session's workspace.

import { Button, Stack, Switch } from "@earendil-works/elanor-react";
import {
	type Context,
	type ManagedRow,
	mayMake,
	type SessionId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	AgentsFilesKind,
	InstructionsKind,
	messages as promptMessages,
	SkillsKind,
	TemplatesKind,
} from "@earendil-works/p4/v1/prompt";
import { messages as thingsMessages } from "@earendil-works/p4/v1/things";
import {
	ActionRow,
	AddIcon,
	BuildIcon,
	ConfirmPopover,
	DescriptionIcon,
	DraftIcon,
	EditSquareIcon,
	ErrorLine,
	locatedThing,
	overrideStateOf,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	ThingPart,
	useAction,
	useFilePolicy,
	useLocate,
	useManagedThings,
	useMessages,
	useNames,
	useRegistry,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { ThingPages } from "@earendil-works/p4/v1/web/kit";
import { InstructionText, SessionPromptSummary } from "@earendil-works/p4/v1/web/prompt";
import type { ReactNode } from "react";
import { LoadoutHeader } from "./loadout-header.tsx";
import { KnowledgeMake } from "./loadout-knowledge-make.tsx";
import styles from "./loadout-pane.module.css";
import { messages } from "./messages.ts";

/** The four prompt settings in overview order, and their address segments. */
export const KNOWLEDGE_KINDS = ["instructions", "agents-files", "skills", "templates"] as const;

export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

export type KnowledgePage =
	| { readonly kind: KnowledgeKind }
	| { readonly kind: "knowledge-thing"; readonly category: KnowledgeKind; readonly thing: ThingId }
	| { readonly kind: "knowledge-make"; readonly category: KnowledgeKind; readonly overrides?: ThingId };

const SETTINGS = {
	instructions: { type: InstructionsKind, title: "kindTitle", Icon: EditSquareIcon },
	"agents-files": { type: AgentsFilesKind, title: "agentsFilesTitle", Icon: DescriptionIcon },
	skills: { type: SkillsKind, title: "skillsTitle", Icon: BuildIcon },
	templates: { type: TemplatesKind, title: "templatesTitle", Icon: DraftIcon },
} as const;

/** Shows the prompt settings provided by installed kinds. */
export function KnowledgeRows({
	session,
	onOpen,
}: {
	readonly session: SessionId;
	readonly onOpen: (page: KnowledgeKind) => void;
}) {
	const { t } = useMessages(messages);
	const { t: prompt } = useMessages(promptMessages);
	const names = useNames();
	const pages = useRegistry(ThingPages);
	const listed = useManagedThings(session);
	return KNOWLEDGE_KINDS.map((key) => {
		const { type, title, Icon } = SETTINGS[key];
		if (pages?.get(type.name) === undefined) return null;
		const rows = listed.kind === "ready" ? listed.rows.filter((row) => row.kind === type.name) : [];
		const shown = rows.filter((row) => row.available && row.letIn && !row.hidden && row.blocked === null);
		const disabled = shown.length === 0 && rows.some((row) => row.hidden);
		let value: ReactNode;
		if (disabled) value = t("disabled");
		else if (key !== "instructions") value = <SessionPromptSummary field={key} session={session} />;
		else if (shown.length > 1) value = t("loadoutActiveCount", shown.length);
		else if (shown[0] !== undefined) value = names.thing(shown[0].kind, shown[0].name);
		else if (listed.kind === "ready") value = t("loadoutNoInstructions");
		return (
			<ValueRow
				data={{ "data-loadout-knowledge": key }}
				Icon={Icon}
				key={key}
				label={prompt(title)}
				onChoose={() => onOpen(key)}
				value={value}
			/>
		);
	});
}

/** A category, instruction's text, or make form in the session's own Settings pane. */
export function KnowledgeScreen({
	session,
	page,
	onBack,
	onOpen,
	onMade,
}: {
	readonly session: SessionId;
	readonly page: KnowledgePage;
	readonly onBack: () => void;
	readonly onOpen: (page: KnowledgePage) => void;
	readonly onMade: (page: KnowledgePage) => void;
}) {
	const { t } = useMessages(messages);
	const { t: prompt } = useMessages(promptMessages);
	const names = useNames();
	const { t: things } = useMessages(thingsMessages);
	const earlier = useLocate(
		page.kind === "knowledge-make" && page.category === "instructions" && page.overrides !== undefined
			? { kind: "thing", workspace: session, thing: page.overrides }
			: undefined,
	);
	const from = locatedThing(earlier);
	const category = page.kind === "knowledge-thing" || page.kind === "knowledge-make" ? page.category : page.kind;
	const { Icon, type, title } = SETTINGS[category];
	const label = prompt(title);
	switch (page.kind) {
		case "knowledge-make":
			return (
				<>
					<LoadoutHeader
						backLabel={from === undefined ? label : names.thing(from.kind, from.name)}
						Icon={Icon}
						onBack={onBack}
						title={page.overrides === undefined ? t("newKind", label) : things("overrideHere")}
					/>
					<KnowledgeMake
						copy={category === "instructions" && page.overrides !== undefined}
						key={`${session}/${category}/${page.overrides ?? ""}`}
						kind={type.name}
						onMade={(thing) =>
							onMade(
								category === "instructions" ? { kind: "knowledge-thing", category, thing } : { kind: category },
							)
						}
						overrides={page.overrides}
						session={session}
						title={label}
					/>
				</>
			);
		case "knowledge-thing":
			return (
				<KnowledgeThing
					category={category}
					onBack={onBack}
					onCopy={() => onOpen({ kind: "knowledge-make", category, overrides: page.thing })}
					session={session}
					thing={page.thing}
				/>
			);
		default:
			return (
				<>
					<LoadoutHeader
						backLabel={t("settings")}
						Icon={Icon}
						onBack={onBack}
						subtitle={category === "instructions" ? prompt("instructionsLine") : undefined}
						title={label}
					/>
					<KnowledgeCategory category={category} onOpen={onOpen} session={session} />
				</>
			);
	}
}

/** Lists additive instructions, or shows the effective file setting and its existing controls. */
function KnowledgeCategory({
	category,
	session,
	onOpen,
}: {
	readonly category: KnowledgeKind;
	readonly session: SessionId;
	readonly onOpen: (page: KnowledgePage) => void;
}) {
	const { t, locale } = useMessages(messages);
	const { t: prompt } = useMessages(promptMessages);
	const { t: things } = useMessages(thingsMessages);
	const names = useNames();
	const { type, title } = SETTINGS[category];
	const location = useLocate({ kind: "workspace", workspace: session });
	const listed = useManagedThings(session, { kind: type });
	const pages = useRegistry(ThingPages);
	const workspace = useWorkspace(session, ["makes"]);
	const policy = useFilePolicy(type.name);
	const here = workspace.kind === "ready" ? workspace.held : undefined;
	const hide = here?.can.hide;
	const move = here?.can.move;
	const action = useAction(hide);
	if (listed.kind === "failed") return <ErrorLine text={listed.error} />;
	if (listed.kind === "loading" || pages === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (listed.kind !== "ready" || pages.get(type.name) === undefined) return <RowNote>{t("notAvailable")}</RowNote>;
	const canMake = here !== undefined && mayMake(here.data.makes, type) && here.can.make !== undefined;
	const state = overrideStateOf(listed.rows, type.name, canMake ? [type.name] : [], {
		hide: hide !== undefined,
		move: move !== undefined,
	});
	const additive = category === "instructions";
	const effective = additive ? undefined : state.inEffect;
	const places = new Map(
		location.kind === "ready" ? location.path.map((step) => [step.workspace, names.place(step.kind, step.name)]) : [],
	);
	const groups = new Map<WorkspaceId | null, ManagedRow[]>();
	for (const row of listed.rows.toSorted((a, b) => a.level - b.level || a.name.localeCompare(b.name, locale))) {
		if (!additive && row.thing !== effective?.thing && !row.hidden && row.from !== null) continue;
		const group = groups.get(row.from);
		if (group === undefined) groups.set(row.from, [row]);
		else group.push(row);
	}
	return (
		<Stack align="stretch" aria-busy={action.pending} gap="small">
			{groups.size === 0 ? <RowNote>{additive ? prompt("empty") : things("noneApplies")}</RowNote> : null}
			{Array.from(groups, ([from, rows]) => {
				const place = from === null ? undefined : places.get(from);
				const group =
					from === null
						? t("loadoutFromHere")
						: place === undefined
							? t("loadoutInherited")
							: t("loadoutFrom", place);
				const items = rows.map((row) => {
					const locked = policy === "loading" || (policy?.seed === row.thing && policy.lock !== null);
					const name = names.thing(row.kind, row.name);
					const canRead = row.letIn && row.available && row.blocked === null;
					const onTurn =
						hide === undefined || from === null || locked || row.blocked !== null
							? undefined
							: (shown: boolean) => void action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx));
					if (additive) {
						return (
							<InstructionRow
								disabled={action.pending}
								key={row.thing}
								name={name}
								onOpen={
									canRead ? () => onOpen({ kind: "knowledge-thing", category, thing: row.thing }) : undefined
								}
								onTurn={onTurn}
								row={row}
							/>
						);
					}
					const isEffective = row.thing === effective?.thing && canRead;
					return (
						<Stack align="stretch" gap="small" key={row.thing}>
							{!isEffective || onTurn !== undefined ? (
								<RowList>
									<SwitchRow
										checked={!row.hidden}
										data={{ "data-loadout-knowledge-switch": row.thing }}
										description={row.hidden ? t("hiddenHere") : canRead ? undefined : t("notAvailable")}
										disabled={action.pending}
										label={name}
										onChange={onTurn}
									/>
								</RowList>
							) : null}
							{isEffective ? (
								<ThingPart part="Settings" readOnly={from !== null} thing={row.thing} workspace={session} />
							) : null}
						</Stack>
					);
				});
				return (
					<section aria-label={group} data-loadout-knowledge-source="" key={from ?? session}>
						<RowHeading>{group}</RowHeading>
						{additive ? <RowList>{items}</RowList> : items}
					</section>
				);
			})}
			{additive ? (
				canMake && (
					<RowList>
						<ActionRow
							data={{ "data-loadout-knowledge-new": "" }}
							Icon={AddIcon}
							label={t("newKind", prompt(title))}
							onChoose={() => onOpen({ kind: "knowledge-make", category })}
						/>
					</RowList>
				)
			) : state.changeHere ? (
				<RowList>
					<ActionRow
						data={{ "data-loadout-knowledge-new": "" }}
						Icon={AddIcon}
						label={things(state.overrides === undefined ? "makeOneHere" : "overrideHere")}
						onChoose={() =>
							onOpen({
								kind: "knowledge-make",
								category,
								...(state.overrides === undefined ? {} : { overrides: state.overrides }),
							})
						}
					/>
				</RowList>
			) : null}
			{!additive && state.useAbove && state.mine !== undefined && state.mine.kept === null && move !== undefined ? (
				<UseInherited
					thing={state.mine.thing}
					onRemove={async (thing, ctx) => {
						await move.removeThing({ thing }, ctx);
					}}
				/>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** A named instruction opens its text independently of the session's inherited switch. */
function InstructionRow({
	row,
	name,
	onOpen,
	onTurn,
	disabled,
}: {
	readonly row: ManagedRow;
	readonly name: string;
	readonly onOpen: (() => void) | undefined;
	readonly onTurn: ((shown: boolean) => void) | undefined;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(messages);
	const description = row.hidden
		? t("hiddenHere")
		: row.blocked === null && row.available
			? undefined
			: t("notAvailable");
	const data = { "data-loadout-knowledge-thing": row.thing };
	if (onTurn === undefined)
		return <ValueRow data={data} description={description} Icon={EditSquareIcon} label={name} onChoose={onOpen} />;
	return (
		<ValueRow
			control={
				<Switch.Root
					aria-label={t(row.hidden ? "loadoutMcpEnable" : "loadoutMcpDisable", name)}
					checked={!row.hidden}
					data-loadout-knowledge-switch={row.thing}
					disabled={disabled}
					onCheckedChange={onTurn}
				>
					<Switch.Thumb />
				</Switch.Root>
			}
			data={data}
			description={description}
			Icon={EditSquareIcon}
			label={
				onOpen === undefined ? (
					name
				) : (
					<Button
						className={styles.inlineName}
						data-loadout-knowledge-open=""
						density="compact"
						hierarchy="tertiary"
						onClick={onOpen}
					>
						{name}
					</Button>
				)
			}
		/>
	);
}

/** Reads an inherited instruction, edits a local one, and offers a local copy where the workspace permits it. */
function KnowledgeThing({
	category,
	session,
	thing,
	onBack,
	onCopy,
}: {
	readonly category: KnowledgeKind;
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly onBack: () => void;
	readonly onCopy: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: prompt } = useMessages(promptMessages);
	const { t: things } = useMessages(thingsMessages);
	const names = useNames();
	const { Icon, type, title } = SETTINGS[category];
	const location = useLocate({ kind: "thing", workspace: session, thing });
	const located = locatedThing(location);
	const row =
		located?.kind === type.name && located.available && located.letIn && located.blocked === null
			? located
			: undefined;
	const owner = location.kind === "ready" ? location.path.find((step) => step.workspace === row?.from) : undefined;
	const source =
		row?.from === null
			? t("loadoutFromHere")
			: owner === undefined
				? undefined
				: t("loadoutFrom", names.place(owner.kind, owner.name));
	const readAt = row?.hidden ? (owner?.present ? owner.workspace : undefined) : session;
	const workspace = useWorkspace(row?.from ? session : undefined, ["makes"]);
	const policy = useFilePolicy(type.name);
	const locked = policy === "loading" || (policy?.seed === row?.thing && policy?.lock != null);
	const here = workspace.kind === "ready" ? workspace.held : undefined;
	const canCopy =
		category === "instructions" &&
		row?.from != null &&
		!row.hidden &&
		!locked &&
		here?.can.hide !== undefined &&
		here.can.make !== undefined &&
		mayMake(here.data.makes, type);
	return (
		<>
			<LoadoutHeader
				backLabel={prompt(title)}
				Icon={Icon}
				onBack={onBack}
				subtitle={source}
				title={row === undefined ? prompt(title) : names.thing(row.kind, row.name)}
			/>
			{row?.hidden ? <RowNote>{t("hiddenHere")}</RowNote> : null}
			{location.kind === "failed" ? (
				<ErrorLine text={location.error} />
			) : location.kind === "loading" ? (
				<RowNote>{t("loading")}</RowNote>
			) : row === undefined || readAt === undefined ? (
				<RowNote>{t("notAvailable")}</RowNote>
			) : category === "instructions" ? (
				<InstructionText readOnly={row.from !== null} thing={thing} workspace={readAt} />
			) : (
				<ThingPart part="Settings" readOnly={row.from !== null} thing={thing} workspace={readAt} />
			)}
			{canCopy ? (
				<RowList>
					<ActionRow
						data={{ "data-loadout-knowledge-copy": "" }}
						label={things("overrideHere")}
						onChoose={onCopy}
					/>
				</RowList>
			) : null}
		</>
	);
}

/** Confirms before removing a local setting and using the inherited one again. */
function UseInherited({
	thing,
	onRemove,
}: {
	readonly thing: ThingId;
	readonly onRemove: (thing: ThingId, ctx: Context) => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const { t: prompt } = useMessages(promptMessages);
	return (
		<div>
			<ConfirmPopover
				act={t("loadoutUseInherited")}
				onConfirm={(ctx) => onRemove(thing, ctx)}
				text={prompt("useInheritedNote")}
				title={t("loadoutUseInherited")}
				trigger={
					<Button data-loadout-knowledge-inherited="" density="compact" hierarchy="tertiary">
						{t("loadoutUseInherited")}
					</Button>
				}
			/>
		</div>
	);
}
