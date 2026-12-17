// The provider step's control. While no provider is placed in the box: Home's provider choice (our look for the
// reference's Claude / ChatGPT / Copilot / Other…), each signing in in place and making the provider in Global as the
// reference's choices did. Once one is signed in, its card's mark flies into the box's slot as on Home (`GlobalStage`;
// a phone, reduced motion or a sign-in with no card make it appear in place), the choice staying until it landed; then
// this step places it (`stage.place`), at once when one was there on arrival. Placed: Home's Models card (each provider
// with its models' count and Disconnect, Add another provider) with Session defaults' model rows: Next waits for a model
// picked. The last provider disconnected, the step starts over at the choice.

import { Button } from "@earendil-works/elanor-react";
import { type ThingId, ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV5, type ProviderRows } from "@earendil-works/p4/v1/providers";
import {
	AddThing,
	ConfirmSheet,
	ErrorLine,
	NotAvailable,
	RowList,
	useComponent,
	useHeld,
	useMessages,
	useNarrowViewport,
	useWatch,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import {
	type GlobalThing,
	MarkFlight,
	ProviderChoice,
	type ProviderChoiceProps,
	type SignedIn,
} from "@earendil-works/p4/v1/web/home";
import { ProviderMark, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useCallback, useEffect, useState } from "react";
import { Bolded } from "../bolded.tsx";
import { type Flight, type Landing, NO_LANDING, type Stage, useGlobalStage } from "../global-stage.tsx";
import { messages } from "../messages.ts";
import { fadeMs, reducedMotion } from "../motion.ts";
import type { StepProps } from "../step-props.ts";
import type { Track } from "../steps.ts";
import { BOX_SQUARE } from "../strip.tsx";
import { DefaultsModelRows } from "./defaults.tsx";
import styles from "./global-steps.module.css";

/** The provider step's control (see the file's head): Global's things' hold, then the choice or who is connected. */
export function ProviderStep(props: StepProps) {
	const things = useGlobalStage().global;
	switch (things.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={things.error} />;
		case "ready":
			return <Provider {...props} providers={things.providers} radius={things.radius} />;
	}
}

/** What the step draws once Global's things are read: its props, the providers and the Radius thing. */
type ProviderProps = StepProps & {
	readonly providers: readonly GlobalThing[];
	readonly radius: ProviderChoiceProps["radius"];
};

/**
 * The choice until a provider is placed in the box (at once when one was there on arrival), then the connected
 * providers.
 */
function Provider({ pi, track, state, placed, providers, radius }: ProviderProps) {
	const stage = useGlobalStage();
	const offered = useSessionModels(providers.length > 0 ? pi : undefined, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const [arrivedWith, setArrivedWith] = useState(providers.length > 0);
	useLanding(stage, providers[0]);
	usePlacing(stage, providers[0], placed, arrivedWith);
	const { setLanding, place } = stage;
	// Leaving the step ends what it had under way: the box shows the providers as they are.
	useEffect(() => () => setLanding(NO_LANDING), [setLanding]);
	// The last provider disconnected (here or anywhere else): the step starts over at the choice.
	const gone = providers.length === 0 && (placed || arrivedWith);
	useEffect(() => {
		if (!gone) return;
		setArrivedWith(false);
		setLanding(NO_LANDING);
		place(undefined);
	}, [gone, setLanding, place]);
	if (state.kind === "loading") return null;
	if (providers.length > 0 && (placed || arrivedWith))
		return <Connected models={models} pi={pi} providers={providers} track={track} />;
	return (
		<div className={styles.stack} data-tour-providers="">
			{stage.landing.kind === "flying" && stage.landing.flight !== null && providers[0] !== undefined ? (
				<MarkLanding flight={stage.landing.flight} provider={providers[0]} setLanding={setLanding} />
			) : null}
			<ProviderChoice
				models={models === undefined ? undefined : countOf(models)}
				onSignedIn={(signedIn: SignedIn) => setLanding((was) => (was.kind === "none" ? signedOf(signedIn) : was))}
				pi={pi}
				radius={radius}
			/>
		</div>
	);
}

/** A sign-in finished, its card's mark the flight's source. */
function signedOf({ source }: SignedIn): Landing {
	return { kind: "signed", source };
}

/** How many models the providers bring in all. */
function countOf(rows: readonly ProviderRows[]): number {
	return rows.reduce((sum, row) => sum + row.models.length, 0);
}

/**
 * Once a sign-in finished and its provider is listed (`first`: the step's choice shows only while none is), it lands:
 * its mark flies into the slot (`MarkLanding`: Home's flight, after the beat for the card's "Signed in" to be read,
 * the slot turning to take it about half way), or after a fade appears in place on a phone, with reduced motion and
 * for a sign-in with no card. Each change is made only while the landing is still this one's: leaving the step ends it.
 */
function useLanding(stage: Stage, first: GlobalThing | undefined): void {
	const narrow = useNarrowViewport();
	const { landing, setLanding, slot } = stage;
	useEffect(() => {
		if (landing.kind !== "signed" || first === undefined) return;
		const source = landing.source !== null && !narrow && !reducedMotion() ? landing.source : null;
		const target = slot.current;
		if (source !== null && target !== null) {
			setLanding({ kind: "flying", receiving: false, flight: { source, slot: target } });
			return;
		}
		setLanding(APPEARING);
		void appear(first, setLanding);
	}, [landing, first, narrow, slot, setLanding]);
}

const APPEARING: Landing = { kind: "flying", receiving: false, flight: null };

/**
 * Places the provider step's thing (`stage.place`): at once when a provider was there on arrival, else once the one
 * connected here landed. One listed without a sign-in of the choice's (All model providers' sheet, another page) gets a
 * moment's grace for the choice's own sign-in to hand its card's mark first (Home's), then appears in place.
 */
function usePlacing(stage: Stage, first: GlobalThing | undefined, placed: boolean, arrivedWith: boolean): void {
	const { landing, setLanding, place } = stage;
	useEffect(() => {
		if (placed || first === undefined || landing.kind === "signed" || landing.kind === "flying") return;
		if (arrivedWith || landing.kind === "landed") {
			place("provider");
			return;
		}
		const timer = setTimeout(() => setLanding({ kind: "landed", thing: first.thing, arrival: "appear" }), GRACE);
		return () => clearTimeout(timer);
	}, [placed, first, landing, arrivedWith, place, setLanding]);
}

/** How long a provider listed without the choice's sign-in waits for one (Home's first run's grace). */
const GRACE = 1500;

/** `provider` appearing in place (see `useLanding`): after Elanor's fade. */
async function appear(provider: GlobalThing, setLanding: Stage["setLanding"]): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, fadeMs()));
	setLanding((was) =>
		was.kind === "flying" && was.flight === null ? { kind: "landed", thing: provider.thing, arrival: "appear" } : was,
	);
}

/**
 * A flight under way (Home's `MarkFlight`): the slot turns to take the mark when the flight says, the provider lands
 * once it is in; without Home's flight it appears in place. Each change is made only while the landing is still this
 * one's.
 */
function MarkLanding({
	provider,
	flight,
	setLanding,
}: {
	readonly provider: GlobalThing;
	readonly flight: Flight;
	readonly setLanding: Stage["setLanding"];
}) {
	const Fly = useComponent(MarkFlight);
	const still = useCallback(
		(next: (was: Extract<Landing, { kind: "flying" }>) => Landing) =>
			setLanding((was) => (was.kind === "flying" && was.flight === flight ? next(was) : was)),
		[setLanding, flight],
	);
	useEffect(() => {
		if (Fly === undefined) still(() => ({ kind: "landed", thing: provider.thing, arrival: "appear" }));
	}, [Fly, still, provider.thing]);
	if (Fly === undefined) return null;
	return (
		<Fly
			kind={provider.kind}
			onLanded={() => still(() => ({ kind: "landed", thing: provider.thing, arrival: "flight" }))}
			onReceiving={() => still((was) => ({ ...was, receiving: true }))}
			size={BOX_SQUARE}
			slot={flight.slot}
			source={flight.source}
		/>
	);
}

/**
 * Who is connected, as Home's Models card: each provider's row (its mark, name, models' count and Disconnect, asked
 * first as Home's: the provider deleted), Session defaults' model rows (Next waits for a pick: what to do said above
 * them while none is; in the craft track, once one is, the model new sessions start with), and Add another
 * provider (Home's Sign in, for who may make one). Switching is picking another provider's model: nothing to disconnect first.
 */
function Connected({
	pi,
	providers,
	models,
	track,
}: {
	readonly pi: WorkspaceId;
	readonly providers: readonly GlobalThing[];
	readonly models: readonly ProviderRows[] | undefined;
	readonly track: Track;
}) {
	const { t } = useMessages(messages);
	const held = useWorkspace(pi, NO_READ);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	// Who may make a model provider in Pi (Present's makes, as Home's Models reads it).
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
	const [leaving, setLeaving] = useState<GlobalThing>();
	const [adding, setAdding] = useState(false);
	return (
		<div className={styles.stack} data-tour-connected={track}>
			<RowList data={{ "data-tour-provider-rows": "" }}>
				{providers.map((provider) => (
					<ValueRow
						control={
							<span className={styles.end}>
								<span className={styles.count}>{t("modelsCount", modelsOf(models, provider.thing))}</span>
								{move === undefined ? null : (
									<Button
										data-tour-disconnect={provider.thing}
										density="compact"
										hierarchy="tertiary"
										onClick={() => setLeaving(provider)}
									>
										{t("disconnect")}
									</Button>
								)}
							</span>
						}
						data={{ "data-tour-provider": provider.thing }}
						key={provider.thing}
						label={
							<span className={styles.provider}>
								<ProviderMark kind={provider.kind} name={provider.name} />
								{provider.name}
							</span>
						}
					/>
				))}
			</RowList>
			<DefaultsModelRows
				lead={(model) =>
					model === undefined ? (
						<p className={styles.line}>{t("providerPickModel")}</p>
					) : track === "craft" ? (
						<p className={styles.line}>
							<Bolded text={t("providerCraftDoneLine", model)} />
						</p>
					) : null
				}
				pi={pi}
			/>
			{maker ? (
				<div className={styles.acts}>
					<Button data-tour-sign-in="" hierarchy="secondary" onClick={() => setAdding(true)}>
						{t("addProvider")}
					</Button>
				</div>
			) : null}
			{adding ? (
				<AddThing
					kind={ModelProviderV5}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
			{leaving === undefined || move === undefined ? null : (
				<ConfirmSheet
					act={t("disconnect")}
					onClose={() => setLeaving(undefined)}
					onConfirm={(ctx) => move.removeThing({ thing: leaving.thing }, ctx)}
					text={t("disconnectNote")}
					title={t("disconnectTitle", leaving.name)}
				/>
			)}
		</div>
	);
}

/** What Connected reads of Pi: nothing, its move methods only. */
const NO_READ = [] as const;

/** What Connected reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

/** How many models `provider` offers new sessions. */
function modelsOf(rows: readonly ProviderRows[] | undefined, provider: ThingId): number {
	return rows?.find((row) => row.provider === provider)?.models.length ?? 0;
}
