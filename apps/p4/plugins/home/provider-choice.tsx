// The provider choice (`ProviderChoice`), the act while an app asks for a model provider: Radius's card (two rows tall,
// its rainbow ring, what else it gives), OpenRouter's (one row, its purple), the common providers as rows, then all
// model providers. Each card is the sign-in's press (Auth's `SignInPress`): at rest the whole card is one button; for a
// provider with several ways to sign in, pressed it holds a ghost Cancel while Auth shows the ways under it (Cancel or
// Escape folds them); while signing in the same skeleton holds "Waiting for you to sign in…" and a ghost Cancel, focus
// on it (Cancel puts the button back and focuses it; the ring shows there only when the press was the keyboard's);
// signed in, how many models came. A signed-in built-in provider is made in Pi here; Radius
// makes its own models provider once the Pi is signed in (no Radius card without the Radius plugin's thing). `onSignedIn`
// hands the flight its source, the card's mark.

import type { IdOf, KindName, WorkspaceId } from "@earendil-works/p4/v1";
import { type AttemptId, flowOf } from "@earendil-works/p4/v1/auth";
import { BUILT_IN_PROVIDERS, builtInKindOf, ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { RadiusAccount, RadiusModels } from "@earendil-works/p4/v1/radius";
import {
	AddThing,
	CheckIcon,
	ChevronRightIcon,
	CloudIcon,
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
	type KeyboardEvent,
	type MouseEvent,
	type ReactNode,
	type Ref,
	type RefObject,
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

/** What the choice reads of the Radius thing: nothing (its `signIn` is a call). */
const NO_READ = [] as const;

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
	return (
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
	);
}

const NO_SOURCE: SignedIn = { source: null };

/** The press component, as `useComponent` answers it. */
type PressComponent = ComponentType<SignInPressProps>;

/** Radius's card: the Pi's own Radius sign-in, its models provider made by Radius once signed in. */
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
	const hold = useThing(RadiusAccount, pi, radius, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const action = useAction(held);
	const mark = useRef<HTMLSpanElement>(null);
	return (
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
					action={t("signInRadius")}
					description={`${t("radiusPoints")} ${t("radiusWhy")}`}
					line={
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
					}
					mark={<Mark kind={RadiusModels.name} name={t("radius")} />}
					markRef={mark}
					models={models}
					name={t("radius")}
					press={manage === undefined ? NO_PRESS : press}
					provider="radius"
				/>
			)}
		</Press>
	);
}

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
	/** Under the name at rest (Radius's points); none: the name is the one line. */
	readonly line: ReactNode;
	readonly models: number | undefined;
	readonly press: SignInPressState;
};

/**
 * A featured provider's card, one skeleton in every state so nothing moves between them: mark | text | end. At rest
 * one button (its name the action), its end a chevron; waiting, a group whose second line (or, with one line, whose
 * name's place) is the status and whose end is Cancel; choosing a way (Auth's rows under it), a group as at rest whose
 * end is Cancel; signed in, the status says how many models came.
 */
function FeaturedCard({ provider, name, action, description, mark, markRef, line, models, press }: FeaturedCardProps) {
	const { t } = useMessages(messages);
	const button = useRef<HTMLButtonElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const via = useRef<Via>("pointer");
	useFocusFollows(press.kind, button, cancel, via);
	const markBox = (
		<span aria-hidden="true" className={styles.mark} ref={markRef}>
			{mark}
		</span>
	);
	const title = <span className={styles.title}>{name}</span>;
	if (press.kind === "choosing")
		return (
			// biome-ignore lint/a11y/useSemanticElements: as the waiting card's group below.
			<div
				aria-label={name}
				className={styles.card}
				data-provider={provider}
				data-state={press.kind}
				onKeyDown={(event) => foldOnEscape(event, press.cancel)}
				role="group"
			>
				{markBox}
				<span className={styles.text}>
					{title}
					{line}
				</span>
				<span className={styles.end}>
					<CancelButton onCancel={press.cancel} ref={cancel} via={via} />
				</span>
			</div>
		);
	if (press.kind === "waiting" || press.kind === "done") {
		const status =
			press.kind === "waiting" ? (
				<output className={styles.status}>
					<span aria-hidden="true" className={styles.spinner} />
					{t("waitingSignIn")}
				</output>
			) : (
				<output className={styles.status} data-done="">
					<CheckIcon />
					{models === undefined ? t("signedIn") : t("signedInModels", models)}
				</output>
			);
		return (
			// Not a fieldset: its content box, not the card, would be the grid, drawn at the card's top instead of centred.
			// biome-ignore lint/a11y/useSemanticElements: as above; the group names the card for assistive tech.
			<div aria-label={name} className={styles.card} data-provider={provider} data-state={press.kind} role="group">
				{markBox}
				<span className={styles.text}>
					{line === undefined ? null : title}
					{line === undefined ? <span className={styles.only}>{status}</span> : status}
				</span>
				<span className={styles.end}>
					{press.kind === "waiting" ? <CancelButton onCancel={press.cancel} ref={cancel} via={via} /> : null}
				</span>
			</div>
		);
	}
	return (
		<button
			aria-description={description}
			aria-label={action}
			className={styles.card}
			data-provider={provider}
			disabled={press.kind !== "rest" || press.pending}
			onClick={
				press.kind === "rest"
					? (event) => {
							via.current = viaOf(event);
							press.start();
						}
					: undefined
			}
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

/** Escape in a card or row choosing a way folds the ways (`cancel`), not the act around it. */
function foldOnEscape(event: KeyboardEvent, cancel: () => void): void {
	if (event.key !== "Escape") return;
	event.preventDefault();
	cancel();
}

/** How the person last pressed in a card or row: with the keyboard (or a screen reader) or a pointer. */
type Via = "keyboard" | "pointer";

/** How click `event` was made: a click with no pointer behind it (Enter, Space, a screen reader) has `detail` 0. */
function viaOf(event: MouseEvent): Via {
	return event.detail === 0 ? "keyboard" : "pointer";
}

/**
 * Focus follows the sign-in: to Cancel as it starts waiting unless a step under the card took it (a key's field), back
 * to the press when it is at rest again (cancelled, the ways folded); while choosing a way, Auth's first way has it.
 * Only on a change of state: a card drawn at rest takes no focus. The element pressed is gone, so the browser can't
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
		else if (kind === "rest" && (before === "waiting" || before === "choosing"))
			button.current?.focus({ focusVisible });
	}, [kind, button, cancel, via]);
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

/** A common provider's row in each state of its sign-in (see `CommonRow`). */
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
	const letter = (
		<span aria-hidden="true" className={styles.letter}>
			<span className={styles.rowMark} ref={markRef}>
				<Mark kind={kind} name={name} />
			</span>
		</span>
	);
	if (press.kind === "choosing")
		return (
			<li
				aria-label={name}
				className={styles.row}
				data-state={press.kind}
				onKeyDown={(event) => foldOnEscape(event, press.cancel)}
			>
				{letter}
				<span className={styles.name}>{name}</span>
				<CancelButton onCancel={press.cancel} ref={cancel} via={via} />
			</li>
		);
	if (press.kind === "waiting" || press.kind === "done")
		return (
			<li aria-label={name} className={styles.row} data-state={press.kind}>
				{letter}
				<span className={styles.name}>{name}</span>
				{press.kind === "waiting" ? (
					<>
						<output className={styles.how}>{t("waitingSignIn")}</output>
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
			</li>
		);
	return (
		<li>
			<button
				className={styles.row}
				disabled={press.kind !== "rest" || press.pending}
				onClick={
					press.kind === "rest"
						? (event) => {
								via.current = viaOf(event);
								press.start();
							}
						: undefined
				}
				ref={button}
				type="button"
			>
				{letter}
				<span className={styles.name}>{name}</span>
				<ChevronRightIcon />
			</button>
		</li>
	);
}
