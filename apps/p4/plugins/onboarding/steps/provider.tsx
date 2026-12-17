// The provider step's control. While no provider is placed in the box: Home's provider choice (our look for the
// reference's Claude / ChatGPT / Copilot / Other…), each signing in in place and making the provider in Global as the
// reference's choices did. Once one is signed in, its card's mark flies into the box's slot as on Home (`GlobalStage`;
// a phone, reduced motion or a sign-in with no card make it appear in place), the choice staying until it landed; then
// this step places it (`stage.place`), at once when one was there on arrival. Placed: who is connected, as information
// (each provider's mark, name and models' count, its Settings part on a press); in the craft track also the model new
// sessions start with, as Session defaults' model rows (craft walks no defaults step).

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import {
	ErrorLine,
	NotAvailable,
	RowList,
	ThingPart,
	useComponent,
	useMessages,
	useNarrowViewport,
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
import { markTypeOf } from "../mark-type.ts";
import { messages } from "../messages.ts";
import { FADE_MS, reducedMotion, SIGNED_HOLD_MS } from "../motion.ts";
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
	const [arrivedWith] = useState(providers.length > 0);
	useLanding(stage, providers[0]);
	usePlacing(stage, providers[0], placed, arrivedWith);
	const { setLanding } = stage;
	// Leaving the step ends what it had under way: the box shows the providers as they are.
	useEffect(() => () => setLanding(NO_LANDING), [setLanding]);
	if (state.kind === "loading") return null;
	if (placed || arrivedWith) return <Connected models={models} pi={pi} providers={providers} track={track} />;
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
 * after a beat for the card's "Signed in" to be read, its mark flies into the slot (the slot turning to take it about
 * half way), or appears in place on a phone, with reduced motion and for a sign-in with no card. Each change is made
 * only while the landing is still this one's: leaving the step ends it.
 */
function useLanding(stage: Stage, first: GlobalThing | undefined): void {
	const narrow = useNarrowViewport();
	const { landing, setLanding, slot } = stage;
	useEffect(() => {
		if (landing.kind !== "signed" || first === undefined) return;
		const { source } = landing;
		setLanding(FLYING);
		void land(first, source !== null && !narrow && !reducedMotion() ? source : null, slot.current, setLanding);
	}, [landing, first, narrow, slot, setLanding]);
}

const FLYING: Landing = { kind: "flying", receiving: false, flight: null };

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

/** When the slot turns to take the mark, from the flight's start. */
const RECEIVING_AT = 300;

/**
 * The landing of `provider` (see `useLanding`): after the beat, its flight from `source` into `target` (`MarkLanding`
 * flies it), else it appears in place.
 */
async function land(
	provider: GlobalThing,
	source: HTMLElement | null,
	target: HTMLLIElement | null,
	setLanding: Stage["setLanding"],
): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, source === null ? FADE_MS : SIGNED_HOLD_MS));
	setLanding((was) => {
		if (was.kind !== "flying") return was;
		if (source === null || target === null) return { kind: "landed", thing: provider.thing, arrival: "appear" };
		return { kind: "flying", receiving: false, flight: { source, slot: target } };
	});
}

/**
 * A flight under way (Home's `MarkFlight`): the slot turns to take the mark at `RECEIVING_AT`, the provider lands once
 * it is in; without Home's flight it appears in place. Each change is made only while the landing is still this one's.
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
		if (Fly === undefined) {
			still(() => ({ kind: "landed", thing: provider.thing, arrival: "appear" }));
			return;
		}
		const receiving = setTimeout(() => still((was) => ({ ...was, receiving: true })), RECEIVING_AT);
		return () => clearTimeout(receiving);
	}, [Fly, still, provider.thing]);
	if (Fly === undefined) return null;
	return (
		<Fly
			mark={markTypeOf(provider.kind)}
			onLanded={() => still(() => ({ kind: "landed", thing: provider.thing, arrival: "flight" }))}
			size={BOX_SQUARE}
			slot={flight.slot}
			source={flight.source}
		/>
	);
}

/**
 * Who is connected, as information under the shell's lines (nothing to act on; Next doesn't wait on it): each
 * provider's quiet row (its mark, name and models' count), a press showing its Settings part under the rows. The craft
 * track, which walks no defaults step, draws Session defaults' model rows under them, the model new sessions start with
 * said above those.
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
	const [open, setOpen] = useState<ThingId>();
	const shown = providers.find((provider) => provider.thing === open);
	return (
		<div className={styles.stack} data-tour-connected={track}>
			<RowList data={{ "data-tour-provider-rows": "" }}>
				{providers.map((provider) => (
					<ValueRow
						data={{ "data-tour-provider": provider.thing }}
						key={provider.thing}
						label={
							<span className={styles.provider}>
								<ProviderMark name={provider.name} providerType={markTypeOf(provider.kind)} />
								{provider.name}
							</span>
						}
						onChoose={() => setOpen(open === provider.thing ? undefined : provider.thing)}
						value={t("modelsCount", modelsOf(models, provider.thing))}
					/>
				))}
			</RowList>
			{shown === undefined ? null : (
				<section aria-label={t("providerSettings")} data-tour-provider-settings={shown.thing}>
					<ThingPart part="Settings" thing={shown.thing} workspace={pi} />
				</section>
			)}
			{track === "craft" ? (
				<DefaultsModelRows
					lead={(model) => (
						<p className={styles.line}>
							<Bolded text={t("providerCraftDoneLine", model)} />
						</p>
					)}
					pi={pi}
				/>
			) : null}
		</div>
	);
}

/** How many models `provider` offers new sessions. */
function modelsOf(rows: readonly ProviderRows[] | undefined, provider: ThingId): number {
	return rows?.find((row) => row.provider === provider)?.models.length ?? 0;
}
