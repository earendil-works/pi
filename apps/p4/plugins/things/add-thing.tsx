// `AddThing` (target §18): the add dialog, in a sheet (Back closes it first). Two parts: Make, what `makes` offers
// (thing kinds and workspace kinds in one list, grouped by interface under its owner's heading, then by plugin under
// its title, a plugin with one entry a plain row; then the kind's make step when it has one, else a name), and Link,
// what may be linked here (`useLinkable`, Link alone): two modes of one dialog, a segmented control on every width. One
// search field over both, bounded by the query's wire bound, filtering both on the page (Make's offers, and Link's
// whole list by the server's word rule, `matchesWords`). Before the make or the link, the kind's default ticks per
// party in plain words, one checkbox each; unticked sends `without: { <party>: "all" }`. Done, the sheet closes and
// `onAdded` gets the new thing or workspace and which it is (the dialog it was opened from stays).

import {
	Button,
	Checkbox,
	Field,
	Heading,
	Input,
	SegmentedControl,
	SelectionControlAndLabel,
	Stack,
	Text,
} from "@earendil-works/elanor-react";
import {
	type KindName,
	type MessageData,
	QUERY_MAX,
	type ThingListRow,
	ticksOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	compareNames,
	DescriptionIcon,
	KindMake,
	type ListKind,
	matchesWords,
	SheetFrame,
	useAction,
	useHeld,
	useLinkable,
	useMessages,
	useMessageText,
	useNames,
	useRegistry,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useMemo, useRef, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { type DefaultParty, defaultsOf, groupOffers, listed, type Offer, withoutOf } from "./add-offers.ts";
import type { Added } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { isMakeTick, makeTickTarget } from "./makes.ts";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { headingOf, InterfaceHeadings, PluginTitles, ThingPages, WorkspacePages } from "./thing-page.ts";

/**
 * What the dialog shows: the choices, a kind chosen to make (its step's input once it handed it over), or a thing to
 * link.
 */
type Step =
	| { readonly kind: "choose" }
	| { readonly kind: "make"; readonly offer: Offer; readonly input: unknown }
	| { readonly kind: "link"; readonly row: ThingListRow };

/** The add dialog of `workspace`, narrowed to `kind`. */
export function AddThing({
	workspace,
	kind,
	part: opensOn = "make",
	onAdded,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly part?: "make" | "link";
	readonly onAdded: (made: string, what: Added) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	// What was added, once the sheet closed: the dialog ends with `onAdded` then, else (Back, its close) `onClose`.
	const made = useRef<{ readonly id: string; readonly what: Added } | undefined>(undefined);
	const { sheet, open } = useDialog(() =>
		made.current === undefined ? onClose() : onAdded(made.current.id, made.current.what),
	);
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const link = ws && withTicks(ws, "link");
	const [part, setPart] = useState<"make" | "link">(opensOn);
	const [query, setQuery] = useState("");
	const [step, setStep] = useState<Step>({ kind: "choose" });
	if (!open) return null;
	// It closes its sheet and leaves what follows to its caller's `onAdded`: a caller navigating there goes back over
	// the closed sheet, then pushes, when it was the only sheet open; over another (Manage's What is here) its close
	// moves nothing and the navigation replaces the open sheets' entry. No built-in caller navigates.
	const added = (id: string, what: Added) => {
		made.current = { id, what };
		sheet.close();
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("addTo", info?.name ?? "")}>
			<div
				className={styles.fields}
				data-things-add-thing={workspace}
				// Set once the workspace's reference and its `makes` are in: what Make and Link are offered from.
				data-things-held={info === undefined || makes === undefined ? undefined : ""}
			>
				{step.kind === "choose" ? (
					<>
						{link === undefined ? null : (
							<SegmentedControl.Root
								onValueChange={(value) => setPart(value[0] === "link" ? "link" : "make")}
								value={[part]}
							>
								<SegmentedControl.Item data-things-add-part="make" value="make">
									{t("make")}
								</SegmentedControl.Item>
								<SegmentedControl.Item data-things-add-part="link" value="link">
									{t("link")}
								</SegmentedControl.Item>
							</SegmentedControl.Root>
						)}
						<Field.Root>
							<Field.Label>{t("search")}</Field.Label>
							<Input
								data-things-add-query=""
								maxLength={QUERY_MAX}
								onValueChange={(value: string) => setQuery(value)}
								value={query}
							/>
						</Field.Root>
						{part === "make" || link === undefined ? (
							<MakeChoices
								kind={kind}
								onChoose={(offer) => setStep({ kind: "make", offer, input: undefined })}
								query={query}
								workspace={workspace}
							/>
						) : (
							<LinkChoices
								kind={kind}
								onChoose={(row) => setStep({ kind: "link", row })}
								query={query}
								workspace={workspace}
							/>
						)}
					</>
				) : step.kind === "make" ? (
					<MakeStep
						offer={step.offer}
						onAdded={added}
						onBack={() => setStep({ kind: "choose" })}
						onInput={(input) => setStep({ ...step, input })}
						input={step.input}
						workspace={workspace}
					/>
				) : (
					<LinkStep
						onAdded={added}
						onBack={() => setStep({ kind: "choose" })}
						row={step.row}
						workspace={workspace}
					/>
				)}
			</div>
		</SheetFrame>
	);
}

/** The kinds `makes` offers here, grouped, filtered by `query`. */
function MakeChoices({
	workspace,
	kind,
	query,
	onChoose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly query: string;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const offers = useOffers(workspace, kind);
	const titles = useRegistry(PluginTitles);
	const headings = useRegistry(InterfaceHeadings);
	const kindsView = useWatch(useHeld(ThingKindsView, {})?.interfaces);
	const icon = useKindIcon();
	const groups = groupOffers(offers, query);
	if (groups.length === 0) return <p className={styles.faded}>{t("nothingToAdd")}</p>;
	const row = (offer: Offer) => {
		const Icon = icon(offer.kind);
		return (
			<li className={styles.row} key={offer.kind}>
				<Button
					data-things-make={offer.kind}
					hierarchy="tertiary"
					iconStart={<Icon />}
					onClick={() => onChoose(offer)}
				>
					{offer.title}
				</Button>
			</li>
		);
	};
	const plugin = ({
		plugin: name,
		heading,
		offers: own,
	}: {
		plugin: string;
		heading: boolean;
		offers: readonly Offer[];
	}) => {
		const title = titles?.get(name)?.value.title;
		return (
			<Stack data-things-plugin={name} gap="xSmall" key={name}>
				{heading && title !== undefined ? <Heading level={5}>{text(title)}</Heading> : null}
				<ul className={styles.rows}>{own.map(row)}</ul>
			</Stack>
		);
	};
	return (
		<Stack data-things-make-choices="" gap="small">
			{groups.map((group) => {
				if (group.kind === "plugin") return plugin(group.plugins);
				const heading =
					headings === undefined ? undefined : headingOf(headings, group.name, kindsView?.[group.name]?.plugin);
				return (
					<Stack data-things-interface={group.name} gap="xSmall" key={group.name}>
						<Heading level={4}>{heading === undefined ? group.name : text(heading.title)}</Heading>
						{group.plugins.map(plugin)}
					</Stack>
				);
			})}
		</Stack>
	);
}

/**
 * The kinds `makes` offers here (thing kinds and workspace kinds), narrowed to `wanted` (a kind, a workspace kind, or
 * the kinds implementing an interface), each with its plugin, interface and title as the page registered it.
 */
function useOffers(workspace: WorkspaceId, wanted: ListKind | undefined): readonly Offer[] {
	const held = useWorkspace(workspace);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const view = useHeld(ThingKindsView, {});
	const kinds = useWatch(view?.kinds);
	const workspaceKinds = useWatch(view?.workspaceKinds);
	const titleOf = useKindTitle();
	return (makes ?? []).flatMap((name): Offer[] => {
		const kind = kinds?.[name];
		const workspaceKind = workspaceKinds?.[name];
		const face = kind?.implements ?? "";
		if (wanted !== undefined && wanted.name !== name && wanted.name !== face) return [];
		if (kind !== undefined)
			return [{ makes: "thing", kind: name, plugin: kind.plugin, implements: face, title: titleOf(name) }];
		if (workspaceKind !== undefined)
			return [
				{ makes: "workspace", kind: name, plugin: workspaceKind.plugin, implements: "", title: titleOf(name) },
			];
		// Not in the kinds view yet (it is a moment behind `makes`): offered once it is.
		return [];
	});
}

/** A kind's title (a thing kind's or a workspace kind's) in the reader's language; its name while none is registered. */
function useKindTitle(): (kind: KindName) => string {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const text = useMessageText();
	return (kind) => {
		const title: MessageData | undefined = things?.get(kind)?.value.title ?? workspaces?.get(kind)?.value.title;
		return title === undefined ? kind : text(title);
	};
}

/** A kind's icon (a thing kind's or a workspace kind's), a page's default while none is registered. */
function useKindIcon(): (kind: KindName) => ComponentType {
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	return (kind) => things?.get(kind)?.value.Icon ?? workspaces?.get(kind)?.value.Icon ?? DescriptionIcon;
}

/** What may be linked here, whole, those whose name matches `query` (the server's word rule), by name. */
function LinkChoices({
	workspace,
	kind,
	query,
	onChoose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly query: string;
	readonly onChoose: (row: ThingListRow) => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const icon = useKindIcon();
	const linkable = useLinkable(workspace, { kind });
	const rows = linkable.kind === "ready" ? linkable.rows : undefined;
	// Filtered and sorted again only when the rows (a new array per change) or the query change.
	const shown = useMemo(() => rows?.filter((row) => matchesWords(row.name, query)).sort(compareNames), [rows, query]);
	if (linkable.kind === "failed") return <ActionError failure={linkable.error} />;
	if (shown === undefined) return null;
	if (shown.length === 0) return <p className={styles.faded}>{t("nothingToAdd")}</p>;
	return (
		<Stack data-things-link-choices="" gap="xSmall">
			<ul className={styles.rows}>
				{shown.map((row) => {
					const Icon = icon(row.kind);
					return (
						<li className={styles.row} key={row.thing}>
							<Button
								data-things-link={row.thing}
								hierarchy="tertiary"
								iconStart={<Icon />}
								onClick={() => onChoose(row)}
							>
								{names.thing(row.kind, row.name)}
							</Button>
						</li>
					);
				})}
			</ul>
		</Stack>
	);
}

/** Making `offer`: its make step when it has one, then the name and its default ticks; Make. */
function MakeStep({
	workspace,
	offer,
	input,
	onInput,
	onAdded,
	onBack,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly input: unknown;
	readonly onInput: (input: unknown) => void;
	readonly onAdded: (made: string, what: Added) => void;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const make = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const hasStep = (things?.get(offer.kind)?.value.Make ?? workspaces?.get(offer.kind)?.value.Make) !== undefined;
	const [name, setName] = useState(offer.title);
	const [unticked, setUnticked] = useState<ReadonlySet<DefaultParty>>(new Set());
	const action = useAction();
	if (hasStep && input === undefined) return <KindMake kind={offer.kind} onReady={onInput} workspace={workspace} />;
	return (
		<Stack data-things-make-step={offer.kind} gap="medium">
			<Field.Root>
				<Field.Label>{t("name")}</Field.Label>
				<Input data-things-make-name="" onValueChange={(value: string) => setName(value)} value={name} />
			</Field.Root>
			<Defaults kind={offer.kind} onChange={setUnticked} title={offer.title} unticked={unticked} />
			<ActionError text={action.error} />
			<Stack direction="row" gap="small">
				<Button
					data-things-make-go=""
					disabled={make === undefined || name.trim() === "" || action.pending}
					onClick={() =>
						action.run(async (ctx) => {
							if (make === undefined) return;
							const args = {
								kind: offer.kind,
								name: name.trim(),
								input: input ?? {},
								without: withoutOf(unticked),
							};
							if (offer.makes === "workspace")
								onAdded((await make.makeWorkspace(args, ctx)).workspace, "workspace");
							else onAdded((await make.makeThing(args, ctx)).thing, "thing");
						})
					}
				>
					{t("make")}
				</Button>
				<Button hierarchy="secondary" onClick={onBack}>
					{t("cancel")}
				</Button>
			</Stack>
		</Stack>
	);
}

/** Linking `row` here: its kind's default ticks; Link. */
function LinkStep({
	workspace,
	row,
	onAdded,
	onBack,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ThingListRow;
	readonly onAdded: (made: string, what: Added) => void;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const held = useWorkspace(workspace);
	const link = held.kind === "ready" ? withTicks(held.ref, "link") : undefined;
	const [unticked, setUnticked] = useState<ReadonlySet<DefaultParty>>(new Set());
	const action = useAction();
	const title = names.thing(row.kind, row.name);
	return (
		<Stack data-things-link-step={row.thing} gap="medium">
			<Heading level={4}>{title}</Heading>
			<Defaults kind={row.kind} onChange={setUnticked} title={title} unticked={unticked} />
			<ActionError text={action.error} />
			<Stack direction="row" gap="small">
				<Button
					data-things-link-go=""
					disabled={link === undefined || action.pending}
					onClick={() =>
						action.run(async (ctx) => {
							if (link === undefined) return;
							await link.linkThing({ thing: row.thing, without: withoutOf(unticked) }, ctx);
							onAdded(row.thing, "thing");
						})
					}
				>
					{t("link")}
				</Button>
				<Button hierarchy="secondary" onClick={onBack}>
					{t("cancel")}
				</Button>
			</Stack>
		</Stack>
	);
}

/**
 * `kind`'s default ticks per party in words ("Everyone here may Read and Write"), one checkbox each, ticked at first;
 * `onChange` gets the parties left unticked.
 */
function Defaults({
	kind,
	title,
	unticked,
	onChange,
}: {
	readonly kind: KindName;
	readonly title: string;
	readonly unticked: ReadonlySet<DefaultParty>;
	readonly onChange: (unticked: ReadonlySet<DefaultParty>) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const titleOf = useKindTitle();
	const view = useHeld(ThingKindsView, {});
	const thingKind = useWatch(view?.kinds)?.[kind];
	const workspaceKind = useWatch(view?.workspaceKinds)?.[kind];
	const label = (tick: string): string => {
		const own = thingKind?.ticks.find(({ name }) => name === tick)?.label;
		if (own !== undefined) return text(own);
		const workspaceTick = ticksOf(Workspace).find(({ name }) => name === tick)?.label;
		if (workspaceTick !== undefined) return text(workspaceTick);
		// A Make tick of a workspace kind's defaults: `@make:<kind>`, `@make:*`.
		if (!isMakeTick(tick)) return tick;
		const target = makeTickTarget(tick);
		return target.kind === "any" ? t("makeAnything") : `${t("make")} ${titleOf(target.name)}`;
	};
	const defaults = defaultsOf(thingKind?.defaultTicks ?? workspaceKind?.defaultTicks ?? {}, label);
	if (defaults.length === 0) return null;
	return (
		<Stack data-things-defaults={kind} gap="xSmall">
			<Text>{t("startsWith", title)}</Text>
			{defaults.map(({ party, ticks }) => (
				<SelectionControlAndLabel
					control={
						<Checkbox.Root
							checked={!unticked.has(party)}
							data-things-default={party}
							onCheckedChange={(checked: boolean) => {
								const next = new Set(unticked);
								if (checked) next.delete(party);
								else next.add(party);
								onChange(next);
							}}
						>
							<Checkbox.Indicator />
						</Checkbox.Root>
					}
					key={party}
				>
					{t("partyMay", party === "everyone" ? t("everyoneHere") : t("agents"), listed(ticks, t("and")))}
				</SelectionControlAndLabel>
			))}
		</Stack>
	);
}
