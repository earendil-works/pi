// The provider choice (`ProviderChoice`), the act while an app asks for a model provider: Radius's card (two rows tall,
// its rainbow ring, what else it gives), OpenRouter's (one row, its purple), the common providers as rows, then all
// model providers. Each card is the sign-in's press (Auth's `SignInPress`): at rest the whole card is one button; for a
// provider with several ways to sign in, pressed it grows to hold Auth's ways inside it, its chevron turned down
// (pressed again, or Escape, folds them; opening another's folds them too, so one is open at most); while signing in
// the same skeleton holds "Waiting for you to sign in…" (none while a step under it asks for a key or shows a code)
// and a ghost Cancel, focus on it (Cancel puts the button back and focuses it; the ring shows there only when the
// press was the keyboard's); signed in, how many models came. A signed-in built-in provider is made in Pi here; Radius
// makes its own models provider once the Pi is signed in (no Radius card without the Radius plugin's thing).
// `onSignedIn` hands the flight its source, the card's mark.

import type { IdOf, KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { type AttemptId, flowOf } from "@earendil-works/p4/v1/auth";
import { BUILT_IN_PROVIDERS, builtInKindOf, ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { RadiusAccount, RadiusModels } from "@earendil-works/p4/v1/radius";
import {
	AddThing,
	CheckIcon,
	ChevronRightIcon,
	CloudIcon,
	ErrorLine,
	KeyIcon,
	MemoryIcon,
	PublicIcon,
	useAction,
	useComponent,
	useMakeIn,
	useMessages,
	useThing,
} from "@earendil-works/p4/v1/web";
import { SignInPress, type SignInPressProps, type SignInPressState } from "@earendil-works/p4/v1/web/auth";
import {
	type ComponentType,
	createContext,
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	type Ref,
	type RefObject,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { messages } from "./messages.ts";
import styles from "./provider-choice.module.css";
import { Mark } from "./provider-mark.tsx";

/** The common providers shown as rows, by pi-ai's id. */
const COMMON = ["anthropic", "openai", "github-copilot", "google"] as const;

/** OAuth only for the Pi's Radius sign-in (as Settings offers it). */
const OAUTH = ["oauth"] as const;

/** A sign-in finished: where its mark sits (the flight's source), none for a row (its mark appears in place). */
export type SignedIn = { readonly source: HTMLElement | null };

/** What the choice takes (see `ProviderChoice`). */
export type ProviderChoiceProps = {
	readonly pi: WorkspaceId;
	readonly radius: IdOf<typeof RadiusAccount> | undefined;
	/** How many models the new provider brought, once known. */
	readonly models: number | undefined;
	readonly onSignedIn: (signedIn: SignedIn) => void;
};

/** The provider choice (see the file's head). */
export function ProviderChoice({ pi, radius, models, onSignedIn }: ProviderChoiceProps) {
	const { t } = useMessages(messages);
	const Press = useComponent(SignInPress);
	const [adding, setAdding] = useState(false);
	const ways = useRef<(() => void) | undefined>(undefined);
	return (
		<OpenWays value={ways}>
			<div className={styles.providers} data-home-providers="">
				{Press === undefined ? null : (
					<>
						{radius === undefined ? null : (
							<RadiusCard models={models} onSignedIn={onSignedIn} pi={pi} Press={Press} radius={radius} />
						)}
						<BuiltInCard models={models} onSignedIn={onSignedIn} pi={pi} Press={Press} />
					</>
				)}
				<ul aria-label={t("moreProviders")} className={styles.rows}>
					{Press === undefined
						? null
						: COMMON.map((type) => (
								<CommonRow key={type} onSignedIn={onSignedIn} pi={pi} Press={Press} providerType={type} />
							))}
					<li>
						<button className={`${styles.row} ${styles.more}`} onClick={() => setAdding(true)} type="button">
							<span aria-hidden="true" className={styles.letter}>
								<KeyIcon />
							</span>
							<span className={styles.name}>{t("allProviders")}</span>
							<span className={styles.how}>{t("orCompatible")}</span>
							<ChevronRightIcon />
						</button>
					</li>
				</ul>
				{adding ? (
					<AddThing
						kind={ModelProviderV5}
						onAdded={() => {
							setAdding(false);
							onSignedIn(NO_SOURCE);
						}}
						onClose={() => setAdding(false)}
						workspace={pi}
					/>
				) : null}
			</div>
		</OpenWays>
	);
}

/**
 * The fold of the one card or row whose ways to sign in are open, if any: opening another's folds it, so at most one
 * is open. Only ways open are folded: a sign-in running in another card goes on (one starts only when a way is picked).
 */
const OpenWays = createContext<RefObject<(() => void) | undefined> | null>(null);

/** Holds the card's or row's ways as the one open while `press` is choosing, folding the ones open before. */
function useOneOpen(press: SignInPressState): void {
	const ways = useContext(OpenWays);
	const cancel = press.kind === "choosing" ? press.cancel : undefined;
	const fold = useRef(cancel);
	fold.current = cancel;
	const open = cancel !== undefined;
	useEffect(() => {
		if (!open || ways === null) return;
		const mine = () => fold.current?.();
		ways.current?.();
		ways.current = mine;
		return () => {
			if (ways.current === mine) ways.current = undefined;
		};
	}, [open, ways]);
}

const NO_SOURCE: SignedIn = { source: null };

/** The press component, as `useComponent` answers it. */
type PressComponent = ComponentType<SignInPressProps>;

/**
 * Radius's card: the Pi's own Radius sign-in, its models provider made by Radius once signed in. Signed in with that
 * provider turned off (disconnected), it says who is signed in and its press turns the provider back on, with no new
 * sign-in. A failed sign-in or turn-on says why under it.
 */
function RadiusCard({
	pi,
	radius,
	models,
	Press,
	onSignedIn,
}: {
	readonly pi: WorkspaceId;
	readonly radius: IdOf<typeof RadiusAccount>;
	readonly models: number | undefined;
	readonly Press: PressComponent;
	readonly onSignedIn: (signedIn: SignedIn) => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(RadiusAccount, pi, radius, RADIUS_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const action = useAction(held);
	const mark = useRef<HTMLSpanElement>(null);
	// Both fields read on every render: the hold warns about a read field a render never touches.
	const account = held?.data.account;
	const signedIn = account?.status === "signedIn" ? account : undefined;
	const modelsOff = held !== undefined && !held.data.models && signedIn !== undefined;
	const turnOn: SignInPressState | undefined =
		manage === undefined || !modelsOff
			? undefined
			: {
					kind: "rest",
					pending: action.pending,
					// Turning the kept provider back on is one way: nothing to choose.
					options: null,
					start: () =>
						void action
							.run((ctx) => manage.setModels({ on: true }, ctx))
							.then((done) => {
								if (done.kind === "done") onSignedIn({ source: mark.current });
							}),
				};
	return (
		<>
			<Press
				flow={flowOf(RadiusAccount)}
				methods={OAUTH}
				name={t("radius")}
				onDone={(attempt) => {
					if (manage === undefined) return;
					void action
						.run((ctx) => manage.signIn({ attempt }, ctx))
						.then((done) => {
							if (done.kind === "done") onSignedIn({ source: mark.current });
						});
				}}
			>
				{(press) => (
					<FeaturedCard
						action={turnOn === undefined ? t("signInRadius") : t("addRadiusModels")}
						description={`${t("radiusPoints")} ${t("radiusWhy")}`}
						line={
							// Signed in, its models off: say so, the press adding them (no new sign-in).
							signedIn !== undefined && turnOn !== undefined ? (
								<span className={styles.status}>
									<CheckIcon />
									{t("radiusModelsOff", signedIn.user ?? signedIn.organization)}
								</span>
							) : (
								<span aria-hidden="true" className={styles.points}>
									<span className={styles.point}>
										<MemoryIcon />
										{t("pointInference")}
									</span>
									<span className={styles.point}>
										<PublicIcon />
										{t("pointRoaming")}
									</span>
									<span className={styles.point}>
										<CloudIcon />
										{t("pointBackups")}
									</span>
								</span>
							)
						}
						mark={<Mark kind={RadiusModels.name} name={t("radius")} />}
						markOf={RadiusModels.name}
						markRef={mark}
						models={models}
						name={t("radius")}
						press={manage === undefined ? NO_PRESS : (turnOn ?? press)}
						provider="radius"
					/>
				)}
			</Press>
			{/* Its sign-in or turn-on failed: why, under the card. */}
			<ErrorLine text={action.error} />
		</>
	);
}

/** What Radius's card reads of the Radius thing: whether it is signed in, and whether its models provider is kept. */
const RADIUS_READ = ["account", "models"] as const;

/** A press that can't start (the Radius thing not held for managing). */
const NO_PRESS: SignInPressState = { kind: "loading" };

/** OpenRouter's card: a built-in provider made in Pi once signed in. */
function BuiltInCard({
	pi,
	models,
	Press,
	onSignedIn,
}: {
	readonly pi: WorkspaceId;
	readonly models: number | undefined;
	readonly Press: PressComponent;
	readonly onSignedIn: (signedIn: SignedIn) => void;
}) {
	const { t } = useMessages(messages);
	const make = useMade(pi, "openrouter", onSignedIn);
	const mark = useRef<HTMLSpanElement>(null);
	if (make === undefined) return null;
	return (
		<Press flow={make.flow} name={make.name} onDone={(attempt) => make.run(attempt, mark.current)}>
			{(press) => (
				<FeaturedCard
					action={t("signInOpenRouter")}
					description={undefined}
					line={undefined}
					mark={<Mark kind={make.kind} name={make.name} />}
					markOf={make.kind}
					markRef={mark}
					models={models}
					name={make.name}
					press={press}
					provider="openrouter"
				/>
			)}
		</Press>
	);
}

/**
 * Making built-in provider `providerType` in Pi from a finished sign-in, then handing on (`run`, with the mark the
 * flight starts from); its flow and name. None for a type pi-ai doesn't list.
 */
function useMade(pi: WorkspaceId, providerType: string, onSignedIn: (signedIn: SignedIn) => void) {
	const makeIn = useMakeIn();
	const action = useAction();
	const Kind = builtInKindOf(providerType);
	const name = BUILT_IN_PROVIDERS.find((provider) => provider.providerType === providerType)?.name;
	if (Kind === undefined || name === undefined) return undefined;
	return {
		kind: Kind.name,
		flow: flowOf(Kind),
		name,
		run: (attempt: AttemptId, source: HTMLElement | null) =>
			void action
				.run((ctx) => makeIn(pi, Kind, { name, input: { attempt } }, ctx))
				.then((done) => {
					if (done.kind === "done") onSignedIn({ source });
				}),
	};
}

/** What a featured card takes (see `FeaturedCard`). */
type FeaturedCardProps = {
	readonly provider: "radius" | "openrouter";
	readonly name: string;
	/** The press's words at rest ("Sign in to Radius"). */
	readonly action: string;
	/** Read with the button: what its points and line say. */
	readonly description: string | undefined;
	readonly mark: ReactNode;
	readonly markRef: Ref<HTMLSpanElement>;
	/** The kind of the provider thing the mark is of: the flight finds the mark as it is drawn now by it. */
	readonly markOf: KindName;
	/** Under the name at rest (Radius's points); none: the name is the one line. */
	readonly line: ReactNode;
	readonly models: number | undefined;
	readonly press: SignInPressState;
};

/**
 * A featured provider's card, one skeleton in every state so nothing moves between them: mark | text | end. At rest
 * its head is one button (its name the action), its end a chevron; with several ways to sign in, pressed it grows to
 * hold Auth's ways inside it, the chevron turned down, and pressed again (or Escape) folds them; waiting, a group whose
 * second line (or, with one line, whose name's place) is the status, none while a step under the card asks the person,
 * and whose end is Cancel; signed in, the status says how many models came.
 */
function FeaturedCard(props: FeaturedCardProps) {
	const { provider, name, action, description, mark, markRef, markOf, line, models, press } = props;
	const { t } = useMessages(messages);
	const button = useRef<HTMLButtonElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const via = useRef<Via>("pointer");
	useFocusFollows(press.kind, button, cancel, via);
	useOneOpen(press);
	const markBox = (
		<span aria-hidden="true" className={styles.mark} data-mark-of={markOf} ref={markRef}>
			{mark}
		</span>
	);
	const title = <span className={styles.title}>{name}</span>;
	if (press.kind === "waiting" || press.kind === "done") {
		const status =
			press.kind === "done" ? (
				<output className={styles.status} data-done="">
					<CheckIcon />
					{models === undefined ? t("signedIn") : t("signedInModels", models)}
				</output>
			) : press.asksHere ? null : (
				<output className={styles.status}>
					<span aria-hidden="true" className={styles.spinner} />
					{t("waitingSignIn")}
				</output>
			);
		return (
			// Not a fieldset: its content box, not the card, would be the grid, drawn at the card's top instead of centred.
			// biome-ignore lint/a11y/useSemanticElements: as above; the group names the card for assistive tech.
			<div aria-label={name} className={styles.card} data-provider={provider} data-state={press.kind} role="group">
				<div className={styles.head}>
					{markBox}
					<span className={styles.text}>
						{line === undefined && status !== null ? null : title}
						{status === null ? null : line === undefined ? <span className={styles.only}>{status}</span> : status}
					</span>
					<span className={styles.end}>
						{press.kind === "waiting" ? <CancelButton onCancel={press.cancel} ref={cancel} via={via} /> : null}
					</span>
				</div>
			</div>
		);
	}
	const fold = foldOf(press);
	return (
		<div className={styles.card} data-provider={provider} data-state={fold.open ? "choosing" : undefined}>
			<button
				aria-description={description}
				aria-expanded={fold.options === null ? undefined : fold.open}
				aria-label={action}
				className={styles.head}
				disabled={fold.press === undefined}
				onClick={(event) => {
					via.current = viaOf(event);
					fold.press?.();
				}}
				onKeyDown={(event) => foldOnEscape(event, fold, via)}
				ref={button}
				type="button"
			>
				{markBox}
				<span className={styles.text}>
					{title}
					{line}
				</span>
				<span aria-hidden="true" className={styles.end} data-chevron="">
					<ChevronRightIcon />
				</span>
			</button>
			<Fold fold={fold} />
		</div>
	);
}

/**
 * A card's or row's press and fold at rest and while choosing: what its press does (none while it can't: loading, no
 * sign-in, a call out), Auth's ways to sign in (none with one way), whether they are open, and their fold.
 */
type FoldState = {
	readonly press: (() => void) | undefined;
	readonly options: ReactNode;
	readonly open: boolean;
	readonly close: (() => void) | undefined;
};

/** The fold of `press` (see `FoldState`). */
function foldOf(press: SignInPressState): FoldState {
	switch (press.kind) {
		case "rest":
			return {
				press: press.pending ? undefined : press.start,
				options: press.options,
				open: false,
				close: undefined,
			};
		case "choosing":
			return { press: press.cancel, options: press.options, open: true, close: press.cancel };
		default:
			return NO_FOLD;
	}
}

const NO_FOLD: FoldState = { press: undefined, options: null, open: false, close: undefined };

/**
 * Auth's ways to sign in inside a card or row, growing open and folding shut (at once with reduced motion); folded,
 * inert, so neither focus nor a screen reader reaches them.
 */
function Fold({ fold }: { readonly fold: FoldState }) {
	if (fold.options === null) return null;
	return (
		<div className={styles.fold} data-open={fold.open ? "" : undefined} inert={!fold.open}>
			<div className={styles.folded}>{fold.options}</div>
		</div>
	);
}

/** A card's or row's ghost Cancel, recording how it was pressed (`via`). */
function CancelButton({
	onCancel,
	ref,
	via,
}: {
	readonly onCancel: () => void;
	readonly ref: Ref<HTMLButtonElement>;
	readonly via: RefObject<Via>;
}) {
	const { t } = useMessages(messages);
	return (
		<button
			className={styles.cancel}
			onClick={(event) => {
				via.current = viaOf(event);
				onCancel();
			}}
			ref={ref}
			type="button"
		>
			{t("cancel")}
		</button>
	);
}

/** Escape on a card's or row's press while its ways are open folds them (a keyboard press), not the act around it. */
function foldOnEscape(event: KeyboardEvent, fold: FoldState, via: RefObject<Via>): void {
	if (event.key !== "Escape" || fold.close === undefined) return;
	event.preventDefault();
	via.current = "keyboard";
	fold.close();
}

/** How the person last pressed in a card or row: with the keyboard (or a screen reader) or a pointer. */
type Via = "keyboard" | "pointer";

/** How click `event` was made: a click with no pointer behind it (Enter, Space, a screen reader) has `detail` 0. */
function viaOf(event: MouseEvent): Via {
	return event.detail === 0 ? "keyboard" : "pointer";
}

/**
 * Focus follows the sign-in: to Cancel as it starts waiting unless a step under the card took it (a key's field), back
 * to the press when it is at rest again (cancelled, or the ways folded); while
 * choosing a way, Auth's first way has it. Only on a change of state: a card drawn at rest takes no focus. The element
 * pressed may be gone, so the browser can't
 * tell on its own whether a ring belongs on the new one: it shows only after a keyboard press (`via`, the last press
 * in the card), as `:focus-visible` would; after a pointer's, focus moves without one.
 */
function useFocusFollows(
	kind: SignInPressState["kind"],
	button: RefObject<HTMLButtonElement | null>,
	cancel: RefObject<HTMLButtonElement | null>,
	via: RefObject<Via>,
): void {
	const was = useRef(kind);
	useLayoutEffect(() => {
		const before = was.current;
		was.current = kind;
		if (before === kind) return;
		const focusVisible = via.current === "keyboard";
		if (kind === "waiting" && document.activeElement === document.body) cancel.current?.focus({ focusVisible });
		else if (kind === "rest" && before === "waiting") button.current?.focus({ focusVisible });
		// Folded: the press kept its place; a way focused inside the fold is inert now, and the browser knows whether the
		// fold was the keyboard's (Escape among the ways). Folded as another opened, the focus is that one's: left there.
		else if (kind === "rest" && before === "choosing" && focusWasHere(button.current)) button.current?.focus();
	}, [kind, button, cancel, via]);
}

/** Whether the focus is in `press`'s card or row (on a way, now folded), or lost with it. */
function focusWasHere(press: HTMLButtonElement | null): boolean {
	const focused = document.activeElement;
	return focused !== press && (focused === document.body || press?.parentElement?.contains(focused) === true);
}

/**
 * A common provider's row: its mark (its logo, else its letter; flying to the slot once signed in), its name, its
 * status once pressed, a chevron (Cancel while waiting).
 */
function CommonRow({
	pi,
	providerType,
	Press,
	onSignedIn,
}: {
	readonly pi: WorkspaceId;
	readonly providerType: (typeof COMMON)[number];
	readonly Press: PressComponent;
	readonly onSignedIn: (signedIn: SignedIn) => void;
}) {
	const make = useMade(pi, providerType, onSignedIn);
	const mark = useRef<HTMLSpanElement>(null);
	if (make === undefined) return null;
	return (
		<Press flow={make.flow} name={make.name} onDone={(attempt) => make.run(attempt, mark.current)}>
			{(press) => <CommonRowFace kind={make.kind} markRef={mark} name={make.name} press={press} />}
		</Press>
	);
}

/**
 * A common provider's row in each state of its sign-in (see `CommonRow`): pressed, a provider with several ways to sign
 * in grows to hold them, as a featured card does.
 */
function CommonRowFace({
	kind,
	name,
	press,
	markRef,
}: {
	readonly kind: KindName;
	readonly name: string;
	readonly press: SignInPressState;
	/** The mark itself, without its tile: what flies to the slot once signed in. */
	readonly markRef: Ref<HTMLSpanElement>;
}) {
	const { t } = useMessages(messages);
	const button = useRef<HTMLButtonElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const via = useRef<Via>("pointer");
	useFocusFollows(press.kind, button, cancel, via);
	useOneOpen(press);
	const letter = (
		<span aria-hidden="true" className={styles.letter}>
			<span className={styles.rowMark} data-mark-of={kind} ref={markRef}>
				<Mark kind={kind} name={name} />
			</span>
		</span>
	);
	if (press.kind === "waiting" || press.kind === "done")
		return (
			<li aria-label={name} data-state={press.kind}>
				<div className={styles.row}>
					{letter}
					<span className={styles.name}>{name}</span>
					{press.kind === "waiting" ? (
						<>
							{press.asksHere ? null : <output className={styles.how}>{t("waitingSignIn")}</output>}
							<CancelButton onCancel={press.cancel} ref={cancel} via={via} />
						</>
					) : (
						<>
							<output className={styles.how} data-done="">
								{t("signedIn")}
							</output>
							<ChevronRightIcon />
						</>
					)}
				</div>
			</li>
		);
	const fold = foldOf(press);
	return (
		<li data-state={fold.open ? "choosing" : undefined}>
			<button
				aria-expanded={fold.options === null ? undefined : fold.open}
				className={styles.row}
				disabled={fold.press === undefined}
				onClick={(event) => {
					via.current = viaOf(event);
					fold.press?.();
				}}
				onKeyDown={(event) => foldOnEscape(event, fold, via)}
				ref={button}
				type="button"
			>
				{letter}
				<span className={styles.name}>{name}</span>
				<ChevronRightIcon />
			</button>
			<Fold fold={fold} />
		</li>
	);
}
