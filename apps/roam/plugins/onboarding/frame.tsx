// The tour's frame, the reference's layout in Home's look: the head (Home's lockup with its tagline, at Home's size),
// then the body: Global's map (`stage`, its title above it) and, under it, the step's card (`panel`), in
// one centred column; while the session talks (a talking step, the session live) there is no head, and the session
// (`TourChat`, the card and Back and Next in it above its composer) and the map (a third wide, at its right) sit side by
// side, the window's height and no more (the map above on a narrow screen); before the first ask on the make step (`ask`),
// the session alone, its intro and composer in the middle of the screen, no map; on the anywhere step (`phone`) the
// session shrunk into a phone in the middle of the screen, no map, the card filling it. The card: the step's sentence, its caption,
// the hero's slot on a thing step (the thing big, its name under it, until it is placed, then the step's control in its
// place; with none, the slot goes), the control. Back and Next (`TourNav`), Back left and Next right: out of a talk in
// the tour's bar, around its presses; in the session under the card. The lockup, the map and the card carry view
// transition names: a step change (`morph`) glides them. The tour's bar (`TourBar`), End the tour in it: out of a talk
// right under the card's room; before the first ask on the make step and on the anywhere step the frame keeps the same
// room, unseen, the session or the phone in its middle, so the bar stands where it stands on every other step; else
// at the window's bottom.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import {
	type Command,
	ConfirmSheet,
	homePath,
	navigate,
	useCommand,
	useLinkHref,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Hero } from "@earendil-works/pi-roam/v1/web/home";
import { type ComponentType, type ReactNode, useRef, useState } from "react";
import styles from "./frame.module.css";
import { messages } from "./messages.ts";
import { onboardingPlugin } from "./plugin.ts";
import type { TourStep } from "./steps.ts";

/** What the frame takes (see the file's head): the step shown, its layout, the box, the card, the tour's bar. */
export type TourFrameProps = {
	readonly step: TourStep;
	readonly layout: TourLayout;
	readonly box: ReactNode;
	readonly card: ReactNode;
	/** The tour's bar (`TourBar`) under the card's room (`null`: the page draws it at the window's bottom). */
	readonly bar: ReactNode;
};

/**
 * How the frame lays a step out: the head over the box and card, the session beside the box, the session alone, or the
 * session in a phone.
 */
export type TourLayout = "page" | "talk" | "ask" | "phone";

/** The frame (see the file's head). */
export function TourFrame({ step, layout, box, card, bar }: TourFrameProps) {
	const talking = layout !== "page";
	const alone = layout === "ask" || layout === "phone";
	const body = (
		<div className={styles.body}>
			{alone ? null : (
				<div className={styles.stage} data-tour-box="">
					{box}
				</div>
			)}
			<div className={styles.panel}>{card}</div>
		</div>
	);
	return (
		<div
			className={styles.tour}
			data-asking={alone ? "" : undefined}
			data-phone={layout === "phone" ? "" : undefined}
			data-talking={talking ? "" : undefined}
			data-tour-frame={step}
		>
			{talking ? null : <Head />}
			{alone ? (
				// The page's room (its head and the box's and card's room, unseen), the session or the phone in its middle:
				// the tour's bar under it stands where Back and Next stand on every other step.
				<div className={styles.room}>
					<div aria-hidden="true" className={styles.roomHead} data-tour-room-head="" inert>
						<Head />
					</div>
					<div className={styles.roomRest} />
					{body}
				</div>
			) : (
				body
			)}
			{bar}
		</div>
	);
}

/** The head: Home's lockup with its tagline. */
function Head() {
	return (
		<header className={styles.head}>
			<div className={styles.logo}>
				<Hero />
			</div>
		</header>
	);
}

/** What the card takes (see the file's head). */
export type TourCardProps = {
	readonly step: TourStep;
	readonly sentence: string;
	/** A line under the sentence (`undefined`: none yet). */
	readonly caption: string | undefined;
	/** The step's control, drawn under the sentence (in the hero's slot on a thing step, once placed). */
	readonly control: ReactNode;
	/** The hero's slot on a thing step (`undefined`: none). */
	readonly hero: HeroSlot | undefined;
};

/** A thing step's hero: the thing's icon and name, and whether it is placed (gone into the box). */
export type HeroSlot = { readonly Icon: ComponentType; readonly name: string; readonly placed: boolean };

/** The card (see the file's head); keyed by its step where it is drawn, so each step's card rises in. */
export function TourCard({ step, sentence, caption, control, hero }: TourCardProps) {
	return (
		<div className={styles.card} data-tour-card={step}>
			<header className={styles.words}>
				<h2 className={styles.line} data-tour-sentence="">
					{sentence}
				</h2>
				{caption === undefined ? null : (
					// Keyed by its text, so a caption that comes once the step is done rises in.
					<p className={styles.caption} data-tour-caption="" key={caption}>
						{caption}
					</p>
				)}
			</header>
			{hero === undefined ? (
				control
			) : (
				<div className={styles.slot} data-tour-slot={hero.placed ? "placed" : "hero"}>
					{hero.placed ? control : <HeroTile hero={hero} step={step} />}
				</div>
			)}
		</div>
	);
}

/**
 * The thing big in the card, its name under it as Home labels its squares; the square alone is named for the view
 * transition that carries it into its square in the box, the name fading with the card's content.
 */
function HeroTile({ hero, step }: { readonly hero: HeroSlot; readonly step: TourStep }) {
	return (
		<figure className={styles.heroTile}>
			<span className={styles.hero} data-tour-hero={step} style={{ viewTransitionName: `thing-${step}` }}>
				<hero.Icon />
			</span>
			<figcaption className={styles.heroName}>{hero.name}</figcaption>
		</figure>
	);
}

/** What Back and Next take: Next (none: not shown; `waits`: shown, not pressable yet) and Back (none: not shown). */
export type TourNavProps = {
	readonly next: (() => void) | undefined;
	readonly waits: boolean;
	readonly back: (() => void) | undefined;
};

/** Next step, as a command: the right arrow presses Next while it is pressable (`TourNav`). */
export const NextStep: Command = {
	id: onboardingPlugin.id("next-step"),
	title: messages.message("nextStep"),
	keys: ["right"],
};

/** Previous step, as a command: the left arrow presses Back while it is shown (`TourNav`). */
export const PreviousStep: Command = {
	id: onboardingPlugin.id("previous-step"),
	title: messages.message("previousStep"),
	keys: ["left"],
};

/**
 * Back and Next, Next last (see the file's head for where they sit), and their commands (`PreviousStep`, `NextStep`:
 * the arrows), handled only while their press is: the page's dispatcher leaves a plain key in a text field (the
 * session's composer) alone, and an open sheet, dialog or menu is a scope of its own, so its arrows stay its own.
 */
export function TourNav({ next, waits, back }: TourNavProps) {
	const { t } = useMessages(messages);
	useCommand(NextStep, next === undefined || waits ? undefined : next);
	useCommand(PreviousStep, back);
	if (back === undefined && next === undefined) return null;
	return (
		<div className={styles.actions}>
			{back === undefined ? null : (
				<Button data-tour-back="" hierarchy="secondary" onClick={back}>
					{t("back")}
				</Button>
			)}
			{next === undefined ? null : (
				<Button data-tour-next="" disabled={waits} hierarchy="primary" onClick={next}>
					{t("next")}
				</Button>
			)}
		</div>
	);
}

/** What the tour's bar takes. */
export type TourBarProps = {
	/**
	 * Where End the tour goes instead of Home, what its press does too, and its command's leaving once asked (`undefined`:
	 * Home).
	 */
	readonly end: { readonly href: string; readonly onClick: () => void; readonly leave: () => void } | undefined;
	/** Back and Next, drawn around the bar's presses, Back first and Next last (`null`: not in the bar). */
	readonly nav: ReactNode;
};

/** End the tour, as a command: Escape asks first, then goes where End the tour does (`TourBar`). */
export const EndTour: Command = {
	id: onboardingPlugin.id("end-tour"),
	title: messages.message("endTour"),
	keys: ["escape"],
};

/**
 * The tour's bar on its own ground, in the middle (the app hides the chrome's title bar), at the window's bottom or under
 * the card (see the file's head):
 * End the tour, always there: to Home, or where `end` says; Back and Next around them on a screen wider than a phone.
 * A press on End the tour leaves at once; its command (`EndTour`, Escape) asks first, a key pressed by mistake losing
 * the place, and goes the same way. A sheet or popup open over the tour is a scope of its own, so its Escape stays
 * its own.
 */
export function TourBar({ end, nav }: TourBarProps) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const [asking, setAsking] = useState(false);
	// Leave once the question ended: it is a history entry of its own, which its closing goes back over.
	const leaving = useRef(false);
	const home = homePath([], HomeApp);
	useCommand(EndTour, () => setAsking(true));
	return (
		<div className={styles.bar}>
			{nav}
			<ButtonLink data-tour-end="" hierarchy="tertiary" href={end?.href ?? href(home)} onClick={end?.onClick}>
				{t("endTour")}
			</ButtonLink>
			{asking ? (
				<ConfirmSheet
					act={t("leave")}
					danger={false}
					onClose={() => {
						setAsking(false);
						if (leaving.current) {
							if (end === undefined) navigate(home);
							else end.leave();
						}
					}}
					onConfirm={async () => {
						leaving.current = true;
					}}
					text={t("leaveText")}
					title={t("leaveTitle")}
				/>
			) : null}
		</div>
	);
}
