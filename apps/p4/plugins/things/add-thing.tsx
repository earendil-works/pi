// `AddThing` (target §18): the add sheet, one history entry (Back closes it, whatever step it shows).
// The Configuration fold is the sheet's own state, kept across its steps, never stored or in the address. With
// `opens`, what was made opens while the sheet is still open, so the page takes the sheet's entry and Back lands where
// the person was; a make answered after Back opens nothing.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { type KindName, NAME_MAX, type PluginName, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type Action,
	ArrowBackIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	type MakeState,
	Recommended,
	SearchField,
	SheetFrame,
	useAction,
	useKindIcon,
	useLinks,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	useRegistry,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import {
	type Added,
	headingOf,
	InterfaceHeadings,
	isConfiguration,
	KindMake,
	type ListKind,
	type MakeElsewhereEntry,
	recommendedAt,
	ThingPages,
	useDialog,
	useDrawingApp,
	usePluginInfo,
	WorkspacePages,
} from "@earendil-works/p4/v1/web/kit";
import {
	type ComponentProps,
	type ComponentType,
	type KeyboardEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { interfaceOffers, isFolded, type Offer, type Offered, offersOf, type ThingChoice } from "./add-offers.ts";
import type { AddThingPane as AddThingPaneComponent } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { useKindsData } from "./kinds-data.ts";
import makeStyles from "./make-step.module.css";
import { OffersHold } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { ChoiceRow, FoldRow, RowList } from "./rows.tsx";
import { INFO } from "./workspace-info.ts";

/** What the sheet starts on: one kind's make form, and the thing it overrides (Override here). */
export type AddStart = { readonly kind: KindName; readonly overrides?: ThingId };

/**
 * Kinds whose pick does what is given (at the sheet's place) instead of their make step, before `MakeElsewhere`'s (the
 * coding app's own Session, opening its start screen in place).
 */
export type AddInstead = ReadonlyMap<KindName, (workspace: WorkspaceId) => void>;

/** An interface's row picked: its name and heading; its kinds are read from the offers as they are now. */
type Group = { readonly name: KindName; readonly title: string };

/** The add sheet of `workspace` (see the file's head). */
export function AddThing({
	workspace,
	kind,
	start,
	instead,
	opens,
	onAdded,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind?: ListKind;
	readonly start?: AddStart;
	readonly instead?: AddInstead;
	readonly opens?: boolean;
	readonly onAdded: (added: Added) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	// What was made, once the sheet ended: the sheet ends with `onAdded` then, else (Back, its close) `onClose`.
	const made = useRef<Added | undefined>(undefined);
	// Whether the sheet is still open: a make answered after Back opens nothing.
	const live = useRef(true);
	const { sheet, open } = useDialog(() => {
		live.current = false;
		if (made.current === undefined) onClose();
		else onAdded(made.current);
	});
	const links = useLinks();
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	if (!open) return null;
	// With `opens`, what was made opens while the sheet is open: the page's navigation takes the sheet's entry, so Back
	// from it lands where the person was, and the sheet's end hands it to `onAdded`. Without, the sheet closes first.
	const added = (what: Added) => {
		if (!live.current) return;
		made.current = what;
		if (opens !== true) return sheet.close();
		links.open(
			what.kind === "workspace"
				? { kind: "workspace", workspace: what.workspace }
				: { kind: "thing", workspace, thing: what.thing },
		);
	};
	return (
		<SheetFrame onClose={sheet.close} title={t("newIn", info === undefined ? "" : names.place(info.kind, info.name))}>
			<OffersHold kind={kind} workspace={workspace}>
				{(offers, elsewhere, planned) => (
					<div
						className={styles.fields}
						data-things-add-thing={workspace}
						// Set once what the sheet offers is known: its `makes`, the kinds and what overrides read.
						data-things-held={offers === undefined ? undefined : ""}
					>
						<Steps
							close={sheet.close}
							elsewhere={elsewhere}
							instead={instead}
							kind={kind}
							offers={offers}
							onAdded={added}
							planned={planned}
							start={start}
							workspace={workspace}
						/>
					</div>
				)}
			</OffersHold>
		</SheetFrame>
	);
}

type AddPaneProps = ComponentProps<typeof AddThingPaneComponent>;

/** Reuses the add sheet's offers and forms in a page whose steps live in the host's route. */
export function AddThingPane({ workspace, kind, onAdded, ...pane }: AddPaneProps) {
	const live = useRef(false);
	useLayoutEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);
	return (
		<OffersHold kind={kind} workspace={workspace}>
			{(offers, elsewhere, planned) => (
				<div data-things-add-thing={workspace} data-things-held={offers === undefined ? undefined : ""}>
					<Steps
						close={pane.onBack}
						elsewhere={elsewhere}
						instead={undefined}
						key={pane.chosen ?? pane.group ?? workspace}
						kind={kind}
						offers={offers}
						onAdded={(added) => {
							if (live.current) onAdded(added);
						}}
						pane={pane}
						planned={planned}
						start={undefined}
						workspace={workspace}
					/>
				</div>
			)}
		</OffersHold>
	);
}

/**
 * The sheet's steps over `offers` (`undefined` while they load): the list, or a kind's make step (a kind made
 * elsewhere: `instead`'s or `elsewhere`'s way to it). The sheet makes once at a time, whatever step shows: its one
 * action, held here, and once a make succeeded (what it made opening) no other.
 */
function Steps({
	workspace,
	kind,
	offers,
	planned,
	start,
	instead,
	elsewhere,
	close,
	onAdded,
	pane,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly offers: readonly Offer[] | undefined;
	/** The offers planned (`OffersHold`): known a moment before `offers` while the things list loads. */
	readonly planned: readonly Offer[] | undefined;
	readonly start: AddStart | undefined;
	readonly instead: AddInstead | undefined;
	readonly elsewhere: ReadonlyMap<KindName, MakeElsewhereEntry> | undefined;
	readonly close: () => void;
	readonly onAdded: (added: Added) => void;
	readonly pane?: Omit<AddPaneProps, "workspace" | "kind" | "onAdded">;
}) {
	const { t } = useMessages(page);
	// The sheet's one action, on the workspace whose Make the steps call (held here as well: the same reference), so a
	// make out keeps it held.
	const place = useWorkspace(workspace, NO_READ);
	const action = useAction(place.kind === "ready" ? place.held.can.make : undefined);
	const [made, setMade] = useState(false);
	// The kind being made, kept as it was chosen: a `makes` that drops it meanwhile (another page made the one override
	// thing here first) leaves the form and the make's refusal in place.
	const [chosen, setChosen] = useState<Offer | undefined>(undefined);
	// A pick: the kind's make step, or what the caller or the kind's plugin does instead (the page takes the sheet's
	// entry if it navigates).
	const choose = (offer: Offer) => {
		const open = instead?.get(offer.kind) ?? elsewhere?.get(offer.kind)?.open;
		if (open !== undefined) open(workspace);
		else if (pane !== undefined) pane.onChoose(offer.kind);
		else setChosen(offer);
	};
	// The interface row picked in More (its name and heading), its kinds the step shown, as `offers` lists them now (and
	// the step a make step's back returns to).
	const [sheetGroup, setGroup] = useState<Group | undefined>(undefined);
	const text = useMessageText();
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useKindsData(["interfaces"])?.interfaces;
	const groupHeading =
		pane?.group === undefined || headings === undefined
			? undefined
			: headingOf(headings, pane.group, interfaces?.[pane.group]?.plugin);
	const group =
		pane?.group === undefined
			? sheetGroup
			: { name: pane.group, title: groupHeading === undefined ? pane.group : text(groupHeading.title) };
	// The search's words and whether Configuration is open, kept across the steps.
	const [query, setQuery] = useState("");
	const [unfolded, setUnfolded] = useState(false);
	const wanted = start?.kind ?? pane?.chosen;
	const offered = wanted === undefined ? undefined : offers?.find((each) => each.kind === wanted);
	// `start`'s kind is chosen once it is offered (`makes` and the kinds view come in a moment after the sheet).
	const [started, setStarted] = useState(false);
	if (!started && offered !== undefined) {
		setStarted(true);
		setChosen(offered);
	}
	if (chosen !== undefined)
		return (
			<MakeStep
				inPane={pane !== undefined}
				back={
					pane !== undefined
						? { label: group?.title ?? pane.backLabel, go: pane.onBack }
						: start !== undefined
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
	if (wanted !== undefined)
		return (
			<>
				{pane === undefined ? null : <PaneBack label={group?.title ?? pane.backLabel} onBack={pane.onBack} />}
				{offers === undefined ? null : <p className={styles.faded}>{t("notOffered")}</p>}
			</>
		);
	if (group !== undefined)
		return (
			<GroupStep
				back={pane?.onBack ?? (() => setGroup(undefined))}
				backLabel={pane?.backLabel}
				group={group}
				kind={kind}
				offers={offers}
				onChoose={choose}
				workspace={workspace}
			/>
		);
	return (
		<Choices
			kind={kind}
			offers={offers}
			planned={planned}
			onChoose={choose}
			onFold={() => setUnfolded(!unfolded)}
			onGroup={pane === undefined ? setGroup : (group) => pane.onGroup(group.name)}
			query={query}
			setQuery={setQuery}
			unfolded={unfolded}
			workspace={workspace}
		/>
	);
}

/**
 * The list: the search, Recommended here, then More (Places, Things), then Configuration where the place folds it (open
 * with `unfolded`), filtered by the search's words.
 */
function Choices({
	workspace,
	kind,
	offers,
	planned,
	query,
	setQuery,
	unfolded,
	onFold,
	onChoose,
	onGroup,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly offers: readonly Offer[] | undefined;
	readonly planned: readonly Offer[] | undefined;
	readonly query: string;
	readonly setQuery: (query: string) => void;
	readonly unfolded: boolean;
	readonly onFold: () => void;
	readonly onChoose: (offer: Offer) => void;
	readonly onGroup: (group: Group) => void;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const recommended = useRecommended(workspace, kind);
	const folded = useFolded(workspace, kind, planned);
	const icon = useKindIcon();
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useKindsData(["interfaces"])?.interfaces;
	// Shown once all are known: Recommended or the fold appearing later would move the rows under a pointer.
	const known = offers !== undefined && recommended !== undefined && folded !== undefined;
	// An interface's heading, its owner's.
	const headingFor = (name: KindName) =>
		headings === undefined ? undefined : headingOf(headings, name, interfaces?.[name]?.plugin);
	const titleOf = (name: KindName) => {
		const heading = headingFor(name);
		return heading === undefined ? name : text(heading.title);
	};
	// A sheet narrowed to one kind or interface groups nothing: its kinds are what was asked for.
	const foldedHere = folded ?? NONE_FOLDED;
	const interfaceTitle = kind === undefined ? titleOf : undefined;
	const shown = offersOf(offers ?? [], recommended ?? [], foldedHere, query, interfaceTitle);
	// Held once for the list, not per row: the plugins of the rows that name theirs (never a folded Configuration's),
	// asked as soon as the offers are planned, so in the sheet's first wave.
	const plugins = usePluginInfo(
		pluginsNamed(offersOf(planned ?? [], recommended ?? [], foldedHere, query, interfaceTitle), unfolded),
	);
	// `marked`: a folded kind a search shows in Things.
	const row = (offer: Offer, marked: boolean) => {
		const plugin = plugins?.get(offer.plugin)?.title;
		return (
			<OfferRow
				Icon={icon(offer.kind)}
				key={offer.kind}
				marked={marked}
				offer={offer}
				onChoose={onChoose}
				plugin={plugin}
			/>
		);
	};
	const choiceRow = (choice: ThingChoice, marked: boolean) =>
		choice.kind === "offer" ? (
			row(choice.offer, marked)
		) : (
			<GroupRow
				Icon={headingFor(choice.name)?.icon ?? icon(choice.name)}
				group={choice}
				key={choice.name}
				marked={marked}
				onGroup={onGroup}
			/>
		);
	const empty =
		shown.recommended.length === 0 &&
		shown.places.length === 0 &&
		shown.things.length === 0 &&
		shown.configuration.length === 0;
	return (
		<>
			<SearchField
				data={{ "data-things-add-query": "" }}
				onChange={setQuery}
				placeholder={t("search")}
				value={query}
			/>
			{!known ? null : empty ? (
				<p className={styles.faded}>{t("nothingToAdd")}</p>
			) : (
				<Stack align="stretch" data-things-make-choices="" gap="medium">
					{shown.recommended.length === 0 ? null : (
						<Stack align="stretch" data-things-recommended="" gap="xSmall">
							<Heading level={4}>{t("recommendedHere")}</Heading>
							<RowList>{shown.recommended.map((offer) => row(offer, false))}</RowList>
						</Stack>
					)}
					{shown.places.length === 0 ? null : (
						<Stack align="stretch" data-things-places="" gap="xSmall">
							<Heading level={4}>{t("places")}</Heading>
							<RowList>{shown.places.map((offer) => row(offer, false))}</RowList>
						</Stack>
					)}
					{shown.things.length === 0 ? null : (
						<Stack align="stretch" data-things-things="" gap="xSmall">
							<Heading level={4}>{t("things")}</Heading>
							<RowList>{shown.things.map((choice) => choiceRow(choice, isFolded(choice, foldedHere)))}</RowList>
						</Stack>
					)}
					{shown.configuration.length === 0 ? null : (
						<Stack align="stretch" data-things-configuration="" gap="xSmall">
							<RowList>
								<FoldRow
									count={shown.configuration.length}
									data={{ "data-things-configuration-fold": unfolded ? "open" : "folded" }}
									description={t("configurationLine")}
									label={t("configuration")}
									onToggle={onFold}
									open={unfolded}
								/>
								{unfolded ? shown.configuration.map((choice) => choiceRow(choice, false)) : null}
							</RowList>
						</Stack>
					)}
				</Stack>
			)}
		</>
	);
}

/**
 * An interface implemented by more than one offered kind: its icon and heading, ("Configuration" where `marked`) ›; its
 * pick shows its kinds' step.
 */
function GroupRow({
	group,
	Icon,
	marked,
	onGroup,
}: {
	readonly group: Extract<ThingChoice, { readonly kind: "interface" }>;
	readonly Icon: ComponentType;
	readonly marked: boolean;
	readonly onGroup: (group: Group) => void;
}) {
	const { t } = useMessages(page);
	return (
		<ChoiceRow
			data={{ "data-things-interface": group.name, "data-things-configuration-mark": marked ? "" : undefined }}
			end={
				<>
					{marked ? t("configuration") : null}
					<ChevronRightIcon />
				</>
			}
			Icon={Icon}
			name={group.title}
			onChoose={() => onGroup({ name: group.name, title: group.title })}
		/>
	);
}

/**
 * An interface's step: its back control to the list, its heading, then its kinds by title, each naming its plugin: the
 * kinds `offers` lists of it now that Recommended doesn't show, as the interface's row counted them.
 */
function GroupStep({
	workspace,
	kind,
	group,
	offers,
	back,
	backLabel,
	onChoose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly group: Group;
	readonly offers: readonly Offer[] | undefined;
	readonly back: () => void;
	readonly backLabel?: string;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const icon = useKindIcon();
	const recommended = useRecommended(workspace, kind);
	const kinds = useMemo(
		() => interfaceOffers(offers ?? [], recommended ?? [], group.name),
		[offers, recommended, group.name],
	);
	// The plugins of the step's own rows, held once for it.
	const plugins = usePluginInfo(useMemo(() => pluginsOf(kinds), [kinds]));
	return (
		<Stack align="stretch" data-things-interface-step={group.name} gap="medium">
			{backLabel === undefined ? (
				<div>
					<Button data-things-interface-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back}>
						{t("allKinds")}
					</Button>
				</div>
			) : (
				<PaneBack label={backLabel} onBack={back} />
			)}
			<Heading level={4}>{group.title}</Heading>
			<RowList>
				{kinds.map((offer) => {
					const plugin = plugins?.get(offer.plugin)?.title;
					return (
						<OfferRow
							Icon={icon(offer.kind)}
							key={offer.kind}
							marked={false}
							offer={offer}
							onChoose={onChoose}
							plugin={plugin}
						/>
					);
				})}
			</RowList>
		</Stack>
	);
}

/**
 * The kinds recommended at `workspace` for the app drawing the page, as `makes` offers them to the reader, narrowed to
 * `kind` (a kind, a workspace kind, or an interface's kinds) when given; `undefined` while the place, its `makes`, the
 * kinds or the registry load.
 */
export function useRecommended(workspace: WorkspaceId, kind: ListKind | undefined): readonly KindName[] | undefined {
	const held = useWorkspace(workspace, INFO_MAKES);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const makes = held.kind === "ready" ? held.held.data.makes : undefined;
	const kinds = useKindsData(["kinds"])?.kinds;
	const places = useRegistry(Recommended);
	const app = useDrawingApp();
	// One array while what it is made of stays (the place's kind, not its facts).
	const placeKind = info?.kind;
	return useMemo(() => {
		if (placeKind === undefined || makes === undefined || kinds === undefined || places === undefined)
			return undefined;
		const recommended = recommendedAt(places, placeKind, app, makes);
		return kind === undefined
			? recommended
			: recommended.filter((name) => name === kind.name || kinds[name]?.implements === kind.name);
	}, [placeKind, makes, kinds, places, app, kind]);
}

/**
 * The configuration kinds among `offers` (`isConfiguration`) where `workspace`'s kind folds them (`workspacePage`'s
 * `configuration`); none elsewhere, nor in a sheet narrowed to one kind or interface (its kinds are what was asked
 * for); `undefined` while the place or the page registries load.
 */
function useFolded(
	workspace: WorkspaceId,
	kind: ListKind | undefined,
	offers: readonly Offer[] | undefined,
): ReadonlySet<KindName> | undefined {
	const held = useWorkspace(workspace, INFO);
	const place = held.kind === "ready" ? held.held.data.info.kind : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	return useMemo(() => {
		if (place === undefined || things === undefined || workspaces === undefined || offers === undefined)
			return undefined;
		if (kind !== undefined || workspaces.get(place)?.value.configuration !== "folded") return NONE_FOLDED;
		return new Set(
			offers.flatMap((offer) =>
				offer.makes === "thing" && isConfiguration(things.get(offer.kind)?.value) ? [offer.kind] : [],
			),
		);
	}, [place, things, workspaces, offers, kind]);
}

/** No kind folded. */
const NONE_FOLDED: ReadonlySet<KindName> = new Set();

/**
 * One kind offered: its icon, its title, and at the end "Override here" where one from above applies, else its plugin,
 * after "Configuration" where `marked` (a folded kind a search shows in Things).
 */
function OfferRow({
	offer,
	Icon,
	plugin,
	marked,
	onChoose,
}: {
	readonly offer: Offer;
	readonly Icon: ComponentType;
	readonly plugin: string | undefined;
	readonly marked: boolean;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const aside = offer.overriding ? t("overrideHere") : plugin;
	return (
		<ChoiceRow
			data={{
				"data-things-make": offer.kind,
				"data-things-overriding": offer.overriding ? "" : undefined,
				"data-things-configuration-mark": marked ? "" : undefined,
			}}
			end={!marked ? aside : aside === undefined ? t("configuration") : t("configurationAside", aside)}
			Icon={Icon}
			name={offer.title}
			onChoose={() => onChoose(offer)}
		/>
	);
}

/**
 * Making `offer`, the thing's Settings face before it exists: its back control; the head (the kind's icon, the name as
 * the title, prefilled with the kind's title and renamed in place, where it will live); the kind's make form, its rows
 * (`MakeProps`); then one Make with one muted line saying what is missing (a blank name, or the form's line), a
 * refusal's text above it, the form keeping what was set. A kind with no make form asks nothing but its name: it is
 * made at once, named by its kind, and opens (Make stays for another try after a refusal).
 */
function MakeStep({
	workspace,
	offer,
	overrides,
	back,
	inPane,
	action,
	held: madeAlready,
	onAdded,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly overrides: ThingId | undefined;
	readonly back: { readonly label: string; readonly go: () => void };
	readonly inPane: boolean;
	/** The sheet's one action: a make out holds Make on every step. */
	readonly action: Action;
	/** A make succeeded already (what it made is opening): no other goes out. */
	readonly held: boolean;
	readonly onAdded: (added: Added) => void;
}) {
	const { t } = useMessages(page);
	const names = useNames();
	const narrow = useNarrowViewport();
	const Icon = useKindIcon()(offer.kind);
	const held = useWorkspace(workspace, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const make = held.kind === "ready" ? held.held.can.make : undefined;
	const things = useRegistry(ThingPages);
	const workspaces = useRegistry(WorkspacePages);
	// Whether the kind has a make form (a thing kind's or a workspace kind's); `undefined` while the registries load.
	const form =
		things === undefined || workspaces === undefined
			? undefined
			: (things.get(offer.kind)?.value.make ?? workspaces.get(offer.kind)?.value.make) !== undefined;
	const [state, setState] = useState<MakeState<unknown>>(WAITING);
	// The person's own name, once they edit it: from then on the form's proposal (`state.name`) doesn't show.
	const [edited, setEdited] = useState<string | undefined>(undefined);
	const name = edited ?? (state.name === undefined || state.name === "" ? offer.title : state.name);
	const blocked = make === undefined || action.pending || madeAlready;
	// This step's refusal: the sheet's one action is every step's, so a refusal of another step never shows here.
	const [refusal, setRefusal] = useState<string | undefined>(undefined);
	const run = async (input: unknown) => {
		setRefusal(undefined);
		const result = await action.run(async (ctx) => {
			if (make === undefined) return;
			const args = { kind: offer.kind, name: name.trim(), input };
			if (offer.makes === "workspace")
				onAdded({ kind: "workspace", workspace: (await make.makeWorkspace(args, ctx)).workspace });
			else onAdded({ kind: "thing", thing: (await make.makeThing(args, ctx)).thing });
		});
		if (result.kind === "failed") setRefusal(result.error);
	};
	// A kind without a make form: made once, as soon as nothing holds Make (the make tick in, no make of the sheet's
	// out, none succeeded).
	const atOnce = useRef(false);
	useEffect(() => {
		if (inPane || form !== false || blocked || atOnce.current) return;
		atOnce.current = true;
		run({});
	});
	const missing =
		name.trim() === "" ? t("nameMissing") : form === true && state.kind === "missing" ? state.line : undefined;
	const ready = !blocked && name.trim() !== "" && (form === false || state.kind === "ready");
	const go = () => {
		if (!ready) return;
		if (state.kind === "ready") run(state.input);
		else run({});
	};
	const place = info === undefined ? "" : names.place(info.kind, info.name);
	return (
		<div className={makeStyles.step} data-things-make-step={offer.kind}>
			{inPane ? (
				<PaneBack label={back.label} onBack={back.go} />
			) : (
				<div>
					<Button data-things-make-back="" hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={back.go}>
						{back.label}
					</Button>
				</div>
			)}
			<div className={makeStyles.head}>
				<span className={makeStyles.kindIcon}>
					<Icon />
				</span>
				<div className={makeStyles.headText}>
					<NameInPlace onChange={setEdited} value={name} />
					<Text className={makeStyles.line}>
						{name.trim() === offer.title ? t("inPlace", place) : t("kindIn", offer.title, place)}
					</Text>
				</div>
			</div>
			{form === true ? (
				<KindMake
					blocked={blocked}
					kind={offer.kind}
					onState={setState}
					overrides={overrides}
					workspace={workspace}
				/>
			) : null}
			<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
				<ErrorLine text={refusal} />
				{missing === undefined ? null : (
					<Text className={makeStyles.missing} data-things-make-missing="">
						{missing}
					</Text>
				)}
				<Button data-things-make-go="" disabled={!ready} onClick={go}>
					{t("make")}
				</Button>
			</div>
		</div>
	);
}

function PaneBack({ label, onBack }: { readonly label: string; readonly onBack: () => void }) {
	return (
		<div>
			<Button
				data-things-add-back=""
				density="compact"
				hierarchy="tertiary"
				iconStart={<ChevronLeftIcon />}
				onClick={onBack}
			>
				{label}
			</Button>
		</div>
	);
}

/** A make form not yet heard from. */
const WAITING: MakeState<unknown> = { kind: "waiting" };

/**
 * The name as the title, renamed in place: pressed, a text field (Enter or leaving it keeps what was typed, a blank
 * one too, which holds Make; Escape takes back the edit).
 */
export function NameInPlace({
	value,
	onChange,
}: {
	readonly value: string;
	readonly onChange: (name: string) => void;
}) {
	const { t } = useMessages(page);
	// The name before this edit, while the field shows.
	const [before, setBefore] = useState<string | undefined>(undefined);
	if (before === undefined)
		return (
			<button
				className={makeStyles.titleButton}
				data-things-make-name-open=""
				onClick={() => setBefore(value)}
				type="button"
			>
				<Heading className={makeStyles.title} level={2}>
					{value === "" ? t("name") : value}
				</Heading>
			</button>
		);
	return (
		<input
			aria-label={t("name")}
			autoComplete="off"
			// biome-ignore lint/a11y/noAutofocus: the press that asked to rename puts the cursor in the name.
			autoFocus
			className={makeStyles.titleInput}
			data-things-make-name=""
			maxLength={NAME_MAX}
			onBlur={() => setBefore(undefined)}
			onChange={(event) => onChange(event.currentTarget.value)}
			onKeyDown={(event: KeyboardEvent) => {
				if (event.key === "Enter") setBefore(undefined);
				if (event.key === "Escape") {
					onChange(before);
					setBefore(undefined);
				}
			}}
			value={value}
		/>
	);
}

/** What the recommendations read of the place. */
const INFO_MAKES = ["info", "makes"] as const;

/** The sheet's own hold of the workspace reads nothing: Make is a grant, in `held.can`. */
const NO_READ = [] as const;

/** The plugins `offers` name at their rows, each once: none for one saying "Override here". */
function pluginsOf(offers: readonly Offer[]): readonly PluginName[] {
	return [...new Set(offers.filter((offer) => !offer.overriding).map((offer) => offer.plugin))];
}

/**
 * The plugins the rows of `shown` name: each offer drawn (Configuration's only while `unfolded`), but one saying
 * "Override here"; an interface's row names none.
 */
function pluginsNamed(shown: Offered, unfolded: boolean): readonly PluginName[] {
	const offers = (choices: readonly ThingChoice[]) =>
		choices.flatMap((choice) => (choice.kind === "offer" ? [choice.offer] : []));
	return pluginsOf([
		...shown.recommended,
		...shown.places,
		...offers(shown.things),
		...(unfolded ? offers(shown.configuration) : []),
	]);
}
