// `AddThing` (target §18): the add sheet, one history entry (Back closes it, whatever step it shows).
// The Configuration fold is the sheet's own state, kept across its steps, never stored or in the address. With
// `opens`, what was made opens while the sheet is still open, so the page takes the sheet's entry and Back lands where
// the person was; a make answered after Back opens nothing.

import { Button, Heading, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { type KindName, NAME_MAX, type PluginName, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ArrowBackIcon,
	ChevronRightIcon,
	EditIcon,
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
} from "@earendil-works/pi-roam/v1/web";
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
} from "@earendil-works/pi-roam/v1/web/kit";
import {
	type ComponentType,
	type KeyboardEvent,
	type Ref,
	use,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { interfaceOffers, isFolded, type Offer, type Offered, offersOf, type ThingChoice } from "./add-offers.ts";
import { ErrorLine } from "./error-line.tsx";
import { useKindsData } from "./kinds-data.ts";
import makeStyles from "./make-step.module.css";
import { OffersHold } from "./offers-hold.tsx";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { ChoiceRow, FoldRow, RowList } from "./rows.tsx";
import { SheetTitleIcon } from "./sheet-frame.tsx";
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

/** The path from the list. A make remembers which list its kind was picked from. */
type Step =
	| { readonly kind: "all" }
	| { readonly kind: "group"; readonly group: Group }
	| { readonly kind: "make"; readonly group: Group | undefined; readonly offer: Offer };

/** The sheet owns writes across steps and across Modal/Drawer remounts. */
type SheetMake = {
	readonly blocked: boolean;
	readonly refusal: string | undefined;
	readonly run: (offer: Offer, name: string, input: unknown) => void;
	readonly atOnce: (offer: Offer, name: string | undefined) => void;
};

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
	// A direct start stays at the root: there is no previous list, just the sheet's close.
	const [step, setStep] = useState<Step>({ kind: "all" });
	const make = held.kind === "ready" ? held.held.can.make : undefined;
	// Losing Make while a call is out must not lose its refusal or release the sheet's pending guard.
	const action = useAction(held.kind === "ready" ? held.held : undefined);
	const [madeAlready, setMadeAlready] = useState(false);
	const blocked = make === undefined || action.pending || madeAlready;
	// Each pick has its own identity, even picking the same kind after going back.
	const [sent, setSent] = useState<Step>();
	const automatic = useRef<Step>(undefined);
	if (!open) return null;
	// With `opens`, what was made opens while the sheet is open: the page's navigation takes the sheet's entry, so Back
	// from it lands where the person was, and the sheet's end hands it to `onAdded`. Without, the sheet closes first.
	const added = (what: Added) => {
		if (!live.current) return;
		made.current = what;
		setMadeAlready(true);
		if (opens !== true) return sheet.close();
		links.open(
			what.kind === "workspace"
				? { kind: "workspace", workspace: what.workspace }
				: { kind: "thing", workspace, thing: what.thing },
		);
	};
	const run: SheetMake["run"] = (offer, name, input) => {
		if (blocked || !name.trim()) return;
		setSent(step);
		void action.run(async (ctx) => {
			const args = { kind: offer.kind, name: name.trim(), input };
			if (offer.makes === "workspace")
				added({ kind: "workspace", workspace: (await make.makeWorkspace(args, ctx)).workspace });
			else added({ kind: "thing", thing: (await make.makeThing(args, ctx)).thing });
		});
	};
	const write: SheetMake = {
		blocked,
		refusal: sent === step ? action.error : undefined,
		atOnce: (offer, name) => {
			if (blocked || automatic.current === step) return;
			automatic.current = step;
			// If the previous write finished mid-rename, leave submission to the Make button.
			if (name !== undefined) run(offer, name, {});
		},
		run,
	};
	const previous = step.kind === "make" ? step.group : undefined;
	const backLabel = t("pickerBackToTab", previous?.title ?? t("allKinds"));
	const leading = step.kind !== "all" && (
		<span className={makeStyles.back}>
			<IconButton
				aria-label={backLabel}
				data-things-interface-back={step.kind === "group" ? "" : undefined}
				data-things-make-back={step.kind === "make" ? "" : undefined}
				density="default"
				hierarchy="tertiary"
				onClick={() => setStep(previous ? { kind: "group", group: previous } : { kind: "all" })}
				title={backLabel}
			>
				<ArrowBackIcon />
			</IconButton>
		</span>
	);
	return (
		<SheetTitleIcon.Provider value={leading}>
			<SheetFrame
				onClose={sheet.close}
				title={t("newIn", info === undefined ? "" : names.place(info.kind, info.name))}
			>
				<FrameBack />
				<OffersHold kind={kind} workspace={workspace}>
					{(offers, elsewhere, planned) => (
						<div
							className={styles.fields}
							data-things-add-thing={workspace}
							// Set once what the sheet offers is known: its `makes`, the kinds and what overrides read.
							data-things-held={offers === undefined ? undefined : ""}
						>
							<Steps
								step={step}
								onStep={setStep}
								elsewhere={elsewhere}
								instead={instead}
								kind={kind}
								offers={offers}
								write={write}
								planned={planned}
								start={start}
								workspace={workspace}
							/>
						</div>
					)}
				</OffersHold>
			</SheetFrame>
		</SheetTitleIcon.Provider>
	);
}

/** The built-in frame takes Back into its title and clears the context. Other frames get it in the body. */
function FrameBack() {
	return use(SheetTitleIcon);
}

/**
 * The sheet's steps over `offers` (`undefined` while they load): the list, or a kind's make step (a kind made
 * elsewhere: `instead`'s or `elsewhere`'s way to it).
 */
function Steps({
	workspace,
	kind,
	offers,
	planned,
	start,
	instead,
	elsewhere,
	step,
	onStep,
	write,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly offers: readonly Offer[] | undefined;
	/** The offers planned (`OffersHold`): known a moment before `offers` while the things list loads. */
	readonly planned: readonly Offer[] | undefined;
	readonly start: AddStart | undefined;
	readonly instead: AddInstead | undefined;
	readonly elsewhere: ReadonlyMap<KindName, MakeElsewhereEntry> | undefined;
	readonly step: Step;
	readonly onStep: (step: Step) => void;
	readonly write: SheetMake;
}) {
	const { t } = useMessages(page);
	// A pick: the kind's make step, or what the caller or the kind's plugin does instead (the page takes the sheet's
	// entry if it navigates).
	const choose = (offer: Offer) => {
		const open = instead?.get(offer.kind) ?? elsewhere?.get(offer.kind)?.open;
		if (open === undefined) onStep({ kind: "make", group: step.kind === "group" ? step.group : undefined, offer });
		else open(workspace);
	};
	// The search's words and whether Configuration is open, kept across the steps.
	const [query, setQuery] = useState("");
	const [unfolded, setUnfolded] = useState(false);
	// Keep a direct start's first offer like a pick: a later change to `makes` leaves its draft and refusal in place.
	const [initial, setInitial] = useState<Offer>();
	if (start !== undefined && initial === undefined) {
		const offered = offers?.find((each) => each.kind === start.kind);
		if (offered !== undefined) setInitial(offered);
	}
	const chosen = step.kind === "make" ? step.offer : initial;
	if (chosen !== undefined)
		return (
			<MakeStep
				write={write}
				key={chosen.kind}
				offer={chosen}
				// `start` may name the one it overrides (Override here); else the offer carries the one in effect above.
				overrides={start?.overrides ?? chosen.overrides}
				workspace={workspace}
			/>
		);
	// Not offered yet (`makes` and the kinds view come a moment after the sheet), or not to this reader here.
	if (start !== undefined) return offers === undefined ? null : <p className={styles.faded}>{t("notOffered")}</p>;
	if (step.kind === "group")
		return <GroupStep group={step.group} kind={kind} offers={offers} onChoose={choose} workspace={workspace} />;
	return (
		<Choices
			kind={kind}
			offers={offers}
			planned={planned}
			onChoose={choose}
			onFold={() => setUnfolded(!unfolded)}
			onGroup={(group) => onStep({ kind: "group", group })}
			query={query}
			setQuery={setQuery}
			unfolded={unfolded}
			workspace={workspace}
		/>
	);
}

/** Only the interface owner supplies its heading and the order of its add list. */
function useHeadingFor() {
	const headings = useRegistry(InterfaceHeadings);
	const interfaces = useKindsData(["interfaces"])?.interfaces;
	const ready = headings !== undefined && interfaces !== undefined;
	const headingFor = useCallback(
		(name: KindName) => (headings === undefined ? undefined : headingOf(headings, name, interfaces?.[name]?.plugin)),
		[headings, interfaces],
	);
	return { headingFor, ready };
}

/**
 * The list: the search, Recommended here, then More (Places, Things), then Configuration where the place folds it (open
 * with `unfolded`), filtered by the search's words. A sheet narrowed to one kind or interface lists only what was asked
 * for: where all its kinds come from one plugin (`sharedPlugin`, the search aside), that plugin's title heads More (the
 * model providers' "Model providers") and its rows end with a chevron, naming no plugin; else More's parts are headed
 * by their usual word only where Recommended shows above them, to keep the two apart.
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
	const { headingFor, ready: headingsReady } = useHeadingFor();
	const sortKey = kind === undefined ? undefined : headingFor(kind.name)?.sortKey;
	// The one plugin a narrowed sheet's kinds come from (see the function's head).
	const shared = kind === undefined ? undefined : sharedPlugin(planned ?? []);
	const titleOf = (name: KindName) => {
		const heading = headingFor(name);
		return heading === undefined ? name : text(heading.title);
	};
	// A sheet narrowed to one kind or interface groups nothing: its kinds are what was asked for.
	const foldedHere = folded ?? NONE_FOLDED;
	const interfaceTitle = kind === undefined ? titleOf : undefined;
	const shown = offersOf(offers ?? [], recommended ?? [], foldedHere, query, interfaceTitle, sortKey);
	// Held once for the list, not per row: the plugins of the rows that name theirs (never a folded Configuration's),
	// asked as soon as the offers are planned, so in the sheet's first wave.
	const plugins = usePluginInfo(
		shared === undefined
			? pluginsNamed(offersOf(planned ?? [], recommended ?? [], foldedHere, query, interfaceTitle), unfolded)
			: [shared],
	);
	// Shown once all are known: Recommended, the fold, the interface heading's sort key or the shared plugin's heading
	// appearing later would move the rows under a pointer.
	const known =
		headingsReady &&
		offers !== undefined &&
		recommended !== undefined &&
		folded !== undefined &&
		(shared === undefined || plugins !== undefined);
	// `marked`: a folded kind a search shows in Things.
	const row = (offer: Offer, marked: boolean) => (
		<OfferRow
			Icon={icon(offer.kind)}
			key={offer.kind}
			marked={marked}
			offer={offer}
			onChoose={onChoose}
			plugin={shared === undefined ? plugins?.get(offer.plugin)?.title : undefined}
			onward={shared !== undefined}
		/>
	);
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
	// The heading over More's part usually headed `word` (see the function's head).
	const heading = (word: string) =>
		shared !== undefined
			? plugins?.get(shared)?.title
			: kind === undefined || shown.recommended.length > 0
				? word
				: undefined;
	const placesTitle = heading(t("places"));
	const thingsTitle = heading(t("things"));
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
							{placesTitle === undefined ? null : <Heading level={4}>{placesTitle}</Heading>}
							<RowList>{shown.places.map((offer) => row(offer, false))}</RowList>
						</Stack>
					)}
					{shown.things.length === 0 ? null : (
						<Stack align="stretch" data-things-things="" gap="xSmall">
							{thingsTitle === undefined ? null : <Heading level={4}>{thingsTitle}</Heading>}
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
 * An interface's step: its heading, then its kinds by the owner's key and title, less what Recommended shows.
 * Each names its plugin where they come from more than one, else ends with a chevron (`sharedPlugin`).
 */
function GroupStep({
	workspace,
	kind,
	group,
	offers,
	onChoose,
}: {
	readonly workspace: WorkspaceId;
	readonly kind: ListKind | undefined;
	readonly group: Group;
	readonly offers: readonly Offer[] | undefined;
	readonly onChoose: (offer: Offer) => void;
}) {
	const icon = useKindIcon();
	const recommended = useRecommended(workspace, kind);
	const { headingFor, ready: headingsReady } = useHeadingFor();
	const sortKey = headingFor(group.name)?.sortKey;
	const kinds = useMemo(
		() => interfaceOffers(offers ?? [], recommended ?? [], group.name, sortKey),
		[offers, recommended, group.name, sortKey],
	);
	const shared = sharedPlugin(kinds);
	// The plugins of the step's own rows, held once for it.
	const plugins = usePluginInfo(
		useMemo(() => (shared === undefined ? pluginsOf(kinds) : NO_PLUGINS), [kinds, shared]),
	);
	return (
		<Stack align="stretch" data-things-interface-step={group.name} gap="medium">
			<Heading level={4}>{group.title}</Heading>
			{!headingsReady ? null : (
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
								onward={shared !== undefined}
								plugin={plugin}
							/>
						);
					})}
				</RowList>
			)}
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
 * after "Configuration" where `marked` (a folded kind a search shows in Things), then a chevron where `onward` (a list
 * whose kinds all come from one plugin names none: the pick goes on to the kind's make step).
 */
function OfferRow({
	offer,
	Icon,
	plugin,
	marked,
	onward,
	onChoose,
}: {
	readonly offer: Offer;
	readonly Icon: ComponentType;
	readonly plugin: string | undefined;
	readonly marked: boolean;
	readonly onward: boolean;
	readonly onChoose: (offer: Offer) => void;
}) {
	const { t } = useMessages(page);
	const aside = offer.overriding ? t("overrideHere") : plugin;
	const said = !marked ? aside : aside === undefined ? t("configuration") : t("configurationAside", aside);
	return (
		<ChoiceRow
			data={{
				"data-things-make": offer.kind,
				"data-things-overriding": offer.overriding ? "" : undefined,
				"data-things-configuration-mark": marked ? "" : undefined,
			}}
			end={
				onward ? (
					<>
						{said}
						<ChevronRightIcon />
					</>
				) : (
					said
				)
			}
			Icon={Icon}
			name={offer.title}
			onChoose={() => onChoose(offer)}
		/>
	);
}

/**
 * Making `offer`, the thing's Settings face before it exists: the head (the kind's icon, the name as the title
 * renamed in place, the kind when different); the kind's make form, its rows
 * (`MakeProps`); then one Make with one muted line saying what is missing (a blank name, or the form's line), a
 * refusal's text above it, the form keeping what was set. A kind with no make form asks nothing but its name: it is
 * made at once, named by its kind, and opens (Make stays for another try after a refusal).
 */
function MakeStep({
	workspace,
	offer,
	overrides,
	write,
}: {
	readonly workspace: WorkspaceId;
	readonly offer: Offer;
	readonly overrides: ThingId | undefined;
	readonly write: SheetMake;
}) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const Icon = useKindIcon()(offer.kind);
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
	const { blocked, refusal } = write;
	const nameField = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (form === false) write.atOnce(offer, nameField.current === null ? name : undefined);
	});
	const missing =
		name.trim() === "" ? t("nameMissing") : form === true && state.kind === "missing" ? state.line : undefined;
	const ready = !blocked && name.trim() !== "" && (form === false || state.kind === "ready");
	const go = () => {
		if (!ready) return;
		write.run(offer, name, state.kind === "ready" ? state.input : {});
	};
	return (
		<div className={makeStyles.step} data-things-make-step={offer.kind}>
			<div className={makeStyles.head}>
				<span className={makeStyles.kindIcon}>
					<Icon />
				</span>
				<div className={makeStyles.headText}>
					<NameInPlace ref={nameField} onChange={setEdited} value={name} />
					{name.trim() === offer.title ? null : <Text className={makeStyles.line}>{offer.title}</Text>}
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
			<div
				className={makeStyles.foot}
				data-form-state={form ? state.kind : undefined}
				data-narrow={narrow ? "" : undefined}
			>
				<ErrorLine text={refusal} />
				{missing === undefined ? null : (
					<Text className={makeStyles.missing} data-things-make-missing={name.trim() ? "form" : "name"}>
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

/** A make form not yet heard from. */
const WAITING: MakeState<unknown> = { kind: "waiting" };

/**
 * The name as the title, renamed in place: pressed, a text field (Enter or leaving it keeps what was typed, a blank
 * one too, which holds Make; Escape takes back the edit).
 */
export function NameInPlace({
	value,
	onChange,
	ref,
}: {
	readonly ref?: Ref<HTMLInputElement>;
	readonly value: string;
	readonly onChange: (name: string) => void;
}) {
	const { t } = useMessages(page);
	// The name before this edit, while the field shows.
	const [before, setBefore] = useState<string | undefined>(undefined);
	if (before === undefined)
		return (
			<button
				aria-label={`${t("rename")}: ${value.trim() || t("name")}`}
				className={makeStyles.titleButton}
				data-things-make-name-open=""
				onClick={() => setBefore(value)}
				type="button"
			>
				<Heading className={makeStyles.title} level={2}>
					{value.trim() || t("name")}
				</Heading>
				<EditIcon />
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
			ref={ref}
			maxLength={NAME_MAX}
			onBlur={() => setBefore(undefined)}
			onChange={(event) => onChange(event.currentTarget.value)}
			onKeyDown={(event: KeyboardEvent) => {
				const { isComposing, keyCode } = event.nativeEvent;
				if (isComposing || keyCode === 229) return;
				if (event.key === "Enter") setBefore(undefined);
				if (event.key === "Escape") {
					event.stopPropagation();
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

/** The plugins `offers` name at their rows, each once: none for one saying "Override here". */
function pluginsOf(offers: readonly Offer[]): readonly PluginName[] {
	return [...new Set(offers.filter((offer) => !offer.overriding).map((offer) => offer.plugin))];
}

/**
 * The one plugin all of `offers`, the kinds of one kind or interface, come from (none for no offers or several plugins):
 * its title names the group the list already is (every model provider's plugin is "Model providers").
 */
function sharedPlugin(offers: readonly Offer[]): PluginName | undefined {
	const first = offers[0]?.plugin;
	return offers.every((offer) => offer.plugin === first) ? first : undefined;
}

/** No plugin named. */
const NO_PLUGINS: readonly PluginName[] = [];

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
