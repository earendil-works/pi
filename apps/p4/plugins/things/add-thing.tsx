// `AddThing` (target §18): the add sheet, one history entry (Back closes it, whatever step it shows): Recommended here
// (what `Recommended` names for the place's workspace kind and the app drawing the page, `recommended.ts`), then More,
// everything `makes` offers, Places (workspace kinds) and Things apart, each row naming its plugin and an override kind
// with one from above reading "Override here"; in Things an interface implemented by more than one offered kind is one
// row named by its heading ("Model provider"), whose pick lists its kinds as a step of its own, its back control
// returning to the list (`add-offers.ts`, `offers-hold.tsx`); one search field, bounded by the query's wire bound,
// filtering both and kept across the steps. A pick of a kind shows its make step in the same sheet: its make form
// (`MakeProps`: the sheet's name field inside it, one Make; an override kind's form gets the thing it overrides) or,
// for a kind without one, the name and Make; its back control returns to where it was picked (the list, "All kinds",
// or the interface's step, its heading), or with `start` (opened on one kind's form: "+ New"'s menu, Override here)
// closes the sheet. Done, with `opens` what was
// made opens through the view host while the sheet is open (the page takes the sheet's entry, so Back lands where the
// person was; a make answered after Back opens nothing), then `onAdded` gets it; without, the sheet closes and
// `onAdded` gets it. The maker is Admin of what they made.

import { Button, Field, Heading, Input, Stack } from "@earendil-works/elanor-react";
import {
	type KindName,
	QUERY_MAX,
	type StarterThing,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type Action,
	ArrowBackIcon,
	ChevronRightIcon,
	KindMake,
	type ListKind,
	SheetFrame,
	useAction,
	useDrawingApp,
	useHeld,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useRef, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { type Offer, offersOf, type ThingChoice } from "./add-offers.ts";
import type { Added } from "./contract.web.ts";
import { useDialog } from "./dialog.ts";
import { ThingKindsView } from "./kinds-view.ts";
import { useKindIcon } from "./names.ts";
import { OffersHold, offerLabel } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { Recommended, recommendedAt } from "./recommended.ts";
import { headingOf, InterfaceHeadings, PluginTitles, ThingPages, WorkspacePages } from "./thing-page.ts";

/** What the sheet starts on: one kind's make form, and the thing it overrides (Override here). */
export type AddStart = { readonly kind: KindName; readonly overrides?: ThingId };

/** The add sheet of `workspace` (see the file's head). */
export function AddThing({
	workspace,
	kind,
	start,
	opens,
	onAdded,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly start?: AddStart;
	readonly opens?: boolean;
	readonly onAdded: (added: Added) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	// What was made, once the sheet ended: the sheet ends with `onAdded` then, else (Back, its close) `onClose`.
	const made = useRef<Added | undefined>(undefined);
	// Whether the sheet is still open: a make answered after Back opens nothing.
	const live = useRef(true);
	const { sheet, open } = useDialog(() => {
		live.current = false;
		if (made.current === undefined) onClose();
		else onAdded(made.current);
	});
	const host = useViewHost();
	const held = useWorkspace(workspace);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (!open) return null;
	// With `opens`, what was made opens while the sheet is open: the page's navigation takes the sheet's entry, so Back
	// from it lands where the person was, and the sheet's end hands it to `onAdded`. Without, the sheet closes first.
	const added = (what: Added) => {
		if (!live.current) return;
		made.current = what;
		if (opens !== true) return sheet.close();
		host.openTarget(
			what.kind === "workspace"
				? { kind: "workspace", workspace: what.workspace }
				: { kind: "thing", workspace, thing: what.thing },
		);
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("newIn", info?.name ?? "")}>
			<OffersHold kind={kind} workspace={workspace}>
				{(offers) => (
					<div
						className={styles.fields}
						data-things-add-thing={workspace}
						// Set once what the sheet offers is known: its `makes`, the kinds and what overrides read.
						data-things-held={offers === undefined ? undefined : ""}
					>
						<Steps
							close={sheet.close}
							kind={kind}
							offers={offers}
							onAdded={added}
							start={start}
							workspace={workspace}
						/>
					</div>
				)}
			</OffersHold>
		</SheetFrame>
	);
}

/**
 * The sheet's steps over `offers` (`undefined` while they load): the list, or a kind's make step. The sheet makes once
 * at a time, whatever step shows: its one action, held here, and once a make succeeded (what it made opening) no other.
 */
function Steps({
	workspace,
	kind,
	offers,
	start,
	close,
	onAdded,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly offers: readonly Offer[] | undefined;
	readonly start: AddStart | undefined;
	readonly close: () => void;
	readonly onAdded: (added: Added) => void;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const [made, setMade] = useState(false);
	// The kind being made, kept as it was chosen: a `makes` that drops it meanwhile (another page made the one override
	// thing here first) leaves the form and the make's refusal in place.
	const [chosen, setChosen] = useState<Offer | undefined>(undefined);
	// The interface row picked in More, its kinds the step shown (and the one a make step's back returns to).
	const [group, setGroup] = useState<Extract<ThingChoice, { readonly kind: "interface" }> | undefined>(undefined);
	// The search's words, kept across the steps.
	const [query, setQuery] = useState("");
	const offered = start === undefined ? undefined : offers?.find((each) => each.kind === start.kind);
	// `start`'s kind is chosen once it is offered (`makes` and the kinds view come in a moment after the sheet).
	const [started, setStarted] = useState(false);
	if (!started && offered !== undefined) {
		setStarted(true);
		setChosen(offered);
	}
	if (chosen !== undefined)
		return (
			<MakeStep
				back={
					start !== undefined
						? { label: t("cancel"), go: close }
						: group !== undefined
							? { label: group.title, go: () => setChosen(undefined) }
							: { label: t("allKinds"), go: () => setChosen(undefined) }
				}
				action={action}
				held={made}
				key={chosen.kind}
				offer={chosen}
				onAdded={(what) => {
					setMade(true);
					onAdded(what);
				}}
				// `start` may name the one it overrides (Override here); else the offer carries the one in effect above.
				overrides={start?.overrides ?? chosen.overrides}
				workspace={workspace}
			/>
		);
	// Not offered yet (`makes` and the kinds view come a moment after the sheet), or not to this reader here.
	if (start !== undefined) return offers === undefined ? null : <p className={styles.faded}>{t("notOffered")}</p>;
	if (group !== undefined) return <GroupStep back={() => setGroup(undefined)} group={group} onChoose={setChosen} />;
	return (
		<Choices
			kind={kind}
			offers={offers}
			onChoose={setChosen}
			onGroup={setGroup}
			query={query}
			setQuery={setQuery}
			workspace={workspace}
		/>
	);
}

/** The list: the search, Recommended here, then More (Places, Things), filtered by the search's words. */
function Choices({
	workspace,
	kind,
	offers,
	query,
	setQuery,
	onChoose,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly offers: readonly Offer[] | undefined;
	readonly query: string;
	readonly setQuery: (query: string) => void;
	readonly onChoose: (offer: Offer) => void;
	readonly onGroup: (group: Extract<ThingChoice, { readonly kind: "interface" }>) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const recommended = useRecommended(workspace, kind);
	// Read once for the list, not per row: each registry read is a subscription of its own.
	const titles = useRegistry(PluginTitles);
	const icon = useKindIcon();
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useWatch(useHeld(ThingKindsView, {})?.interfaces);
	// Shown once both are known: Recommended appearing later would move the rows under a pointer.
	const known = offers !== undefined && recommended !== undefined;
	// An interface's heading, its owner's.
	const headingFor = (name: KindName) =>
		headings === undefined ? undefined : headingOf(headings, name, interfaces?.[name]?.plugin);
	const titleOf = (name: KindName) => {
		const heading = headingFor(name);
		return heading === undefined ? name : text(heading.title);
	};
	// A sheet narrowed to one kind or interface groups nothing: its kinds are what was asked for.
	const shown = offersOf(offers ?? [], recommended ?? [], query, kind === undefined ? titleOf : undefined);
	const row = (offer: Offer) => {
		const plugin = titles?.get(offer.plugin)?.title;
		return (
			<OfferRow
				Icon={icon(offer.kind)}
				key={offer.kind}
				label={offerLabel(offer, t)}
				narrow={narrow}
				offer={offer}
				onChoose={onChoose}
				plugin={plugin === undefined ? undefined : text(plugin)}
			/>
		);
	};
	const empty = shown.recommended.length === 0 && shown.places.length === 0 && shown.things.length === 0;
	return (
		<>
			<Field.Root>
				<Field.Label>{t("search")}</Field.Label>
				<Input
					autoFocus
					data-things-add-query=""
					maxLength={QUERY_MAX}
					onValueChange={(value: string) => setQuery(value)}
					value={query}
				/>
			</Field.Root>
			{!known ? null : empty ? (
				<p className={styles.faded}>{t("nothingToAdd")}</p>
			) : (
				<Stack data-things-make-choices="" gap="medium">
					{shown.recommended.length === 0 ? null : (
						<Stack data-things-recommended="" gap="xSmall">
							<Heading level={4}>{t("recommendedHere")}</Heading>
							<ul className={styles.rows}>{shown.recommended.map(row)}</ul>
						</Stack>
					)}
					{shown.places.length === 0 ? null : (
						<Stack data-things-places="" gap="xSmall">
							<Heading level={4}>{t("places")}</Heading>
							<ul className={styles.rows}>{shown.places.map(row)}</ul>
						</Stack>
					)}
					{shown.things.length === 0 ? null : (
						<Stack data-things-things="" gap="xSmall">
							<Heading level={4}>{t("things")}</Heading>
							<ul className={styles.rows}>
								{shown.things.map((choice) =>
									choice.kind === "offer" ? (
										row(choice.offer)
									) : (
										<GroupRow
											Icon={headingFor(choice.name)?.Icon ?? icon(choice.name)}
											group={choice}
											key={choice.name}
											narrow={narrow}
											onGroup={onGroup}
										/>
									),
								)}
							</ul>
						</Stack>
					)}
				</Stack>
			)}
		</>
	);
}

/** An interface implemented by more than one offered kind: its icon and heading; its pick shows its kinds' step. */
function GroupRow({
	group,
	Icon,
	narrow,
	onGroup,
}: {
	readonly group: Extract<ThingChoice, { readonly kind: "interface" }>;
	readonly Icon: ComponentType;
	readonly narrow: boolean;
	readonly onGroup: (group: Extract<ThingChoice, { readonly kind: "interface" }>) => void;
}) {
	return (
		<li className={styles.row}>
			<Button
				className={styles.offer}
				data-narrow={narrow ? "" : undefined}
				data-things-interface={group.name}
				hierarchy="tertiary"
				iconEnd={<ChevronRightIcon />}
				iconStart={<Icon />}
				onClick={() => onGroup(group)}
			>
				<span className={styles.name}>{group.title}</span>
			</Button>
		</li>
	);
}

/** An interface's step: its back control to the list, its heading, then its kinds by title, each naming its plugin. */
function GroupStep({
	group,
	back,
	onChoose,
}: {
	readonly group: Extract<ThingChoice, { readonly kind: "interface" }>;
	readonly back: () => void;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const titles = useRegistry(PluginTitles);
	const icon = useKindIcon();
	return (
		<Stack data-things-interface-step={group.name} gap="medium">
			<div>
				<Button data-things-interface-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back}>
					{t("allKinds")}
				</Button>
			</div>
			<Heading level={4}>{group.title}</Heading>
			<ul className={styles.rows}>
				{group.offers.map((offer) => {
					const plugin = titles?.get(offer.plugin)?.title;
					return (
						<OfferRow
							Icon={icon(offer.kind)}
							key={offer.kind}
							label={offerLabel(offer, t)}
							narrow={narrow}
							offer={offer}
							onChoose={onChoose}
							plugin={plugin === undefined ? undefined : text(plugin)}
						/>
					);
				})}
			</ul>
		</Stack>
	);
}

/**
 * The kinds recommended at `workspace` for the app drawing the page, as `makes` offers them to the reader, narrowed to
 * `kind` (a kind, a workspace kind, or an interface's kinds) when given; `undefined` while the place, its `makes`, the
 * kinds or the registry load.
 */
export function useRecommended(workspace: WorkspaceId, kind: ListKind | undefined): readonly KindName[] | undefined {
	const held = useWorkspace(workspace);
	const ws = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ws?.info);
	const makes = useWatch(ws?.makes);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const places = useRegistry(Recommended);
	const app = useDrawingApp();
	if (info === undefined || makes === undefined || kinds === undefined || places === undefined) return undefined;
	const recommended = recommendedAt(places, info.kind, app, makes);
	return kind === undefined
		? recommended
		: recommended.filter((name) => name === kind.name || kinds[name]?.implements === kind.name);
}

/** One kind offered: its icon, its label (with "Override here" where one from above applies), its plugin's title. */
function OfferRow({
	offer,
	Icon,
	label,
	plugin,
	narrow,
	onChoose,
}: {
	readonly offer: Offer;
	readonly Icon: ComponentType;
	readonly label: string;
	readonly plugin: string | undefined;
	readonly narrow: boolean;
	readonly onChoose: (offer: Offer) => void;
}) {
	return (
		<li className={styles.row}>
			<Button
				className={styles.offer}
				data-narrow={narrow ? "" : undefined}
				data-things-make={offer.kind}
				data-things-overriding={offer.overriding ? "" : undefined}
				hierarchy="tertiary"
				iconStart={<Icon />}
				onClick={() => onChoose(offer)}
			>
				<span className={styles.name}>{label}</span>
				{plugin === undefined ? null : <span className={styles.from}>{plugin}</span>}
			</Button>
		</li>
	);
}

/**
 * Making `offer`: its back control, then its make form (the name field inside it, one Make) or, for a kind without
 * one, the name and Make; a refusal's text under it, the form keeping what was typed.
 */
function MakeStep({
	workspace,
	offer,
	overrides,
	back,
	action,
	held: madeAlready,
	onAdded,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly overrides: ThingId | undefined;
	readonly back: { readonly label: string; readonly go: () => void };
	/** The sheet's one action: a make out holds Make on every step. */
	readonly action: Action;
	/** A make succeeded already (what it made is opening): no other goes out. */
	readonly held: boolean;
	readonly onAdded: (added: Added) => void;
}) {
	const { t } = useMessages(page);
	const held = useWorkspace(workspace);
	const make = held.kind === "ready" ? withTicks(held.ref, "make") : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	const hasForm = (things?.get(offer.kind)?.value.Make ?? workspaces?.get(offer.kind)?.value.Make) !== undefined;
	const [name, setName] = useState(offer.title);
	const blocked = make === undefined || name.trim() === "" || action.pending || madeAlready;
	const run = (input: unknown, starters: readonly StarterThing[] | undefined) =>
		action.run(async (ctx) => {
			if (make === undefined) return;
			const args = { kind: offer.kind, name: name.trim(), input };
			if (offer.makes === "workspace")
				onAdded({
					kind: "workspace",
					workspace: (
						await make.makeWorkspace(starters === undefined ? args : { ...args, things: [...starters] }, ctx)
					).workspace,
				});
			else onAdded({ kind: "thing", thing: (await make.makeThing(args, ctx)).thing });
		});
	const nameField = (
		<Field.Root>
			<Field.Label>{t("name")}</Field.Label>
			<Input data-things-make-name="" onValueChange={(value: string) => setName(value)} value={name} />
		</Field.Root>
	);
	return (
		<Stack data-things-make-step={offer.kind} gap="medium">
			<div>
				<Button data-things-make-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back.go}>
					{back.label}
				</Button>
			</div>
			{hasForm ? (
				<KindMake
					blocked={blocked}
					kind={offer.kind}
					name={nameField}
					onReady={run}
					overrides={overrides}
					submit={t("make")}
					workspace={workspace}
				/>
			) : (
				<>
					{nameField}
					<ActionError text={action.error} />
					<div>
						<Button data-things-make-go="" disabled={blocked} onClick={() => run({}, undefined)}>
							{t("make")}
						</Button>
					</div>
				</>
			)}
			{hasForm ? <ActionError text={action.error} /> : null}
		</Stack>
	);
}
