// The tour's frame, the reference's layout in Home's look: the head (on the first screen the Pi Roam logo building
// itself, then "This is your Pi." and the step's control rising under it; elsewhere Home's lockup with its tagline, at
// Home's size), then the body: Global's map (`stage`, its title above it) and, under it, the step's card (`panel`), in
// one centred column; while the session talks (a talking step, the session live) there is no head, and the session
// (`TourChat`, the card and Back and Next in it above its composer) and the map (a third wide, at its right) sit side by
// side, the window's height and no more (the map above on a narrow screen); before the first ask on the make step (`ask`),
// the session alone, its intro and composer in the middle of the screen, no map. The card: the step's sentence, its caption,
// the hero's slot on a thing step (the thing big, its name under it, until it is placed, then the step's control in its
// place; with none, the slot goes), the control. Back and Next (`nav`), Back left and Next right: on a screen wide
// enough last, under the card, room above them; on a narrower one at the top; in the session under the card. The lockup, the map and the card carry view transition
// names: a step change (`morph`) glides them. In the title bar: Close (to Home).

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { HomeApp } from "@earendil-works/p4/v1/home";
import { CloseIcon, ErrorLine, homePath, useLinkHref, useMessages } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { BuildingLogo, Hero } from "@earendil-works/p4/v1/web/home";
import type { ComponentType, ReactNode } from "react";
import styles from "./frame.module.css";
import { messages } from "./messages.ts";
import { FIRST_STEP, type TourStep } from "./steps.ts";

/** What the frame takes (see the file's head): the step shown, its layout, the head's control, the box, the card, Back and Next. */
export type TourFrameProps = {
	readonly step: TourStep;
	readonly layout: TourLayout;
	/** The first screen's logo (see `FirstLogo`). */
	readonly logo: FirstLogo;
	/** Under "This is your Pi." on the first screen (the step's control); none elsewhere. */
	readonly start: ReactNode;
	readonly box: ReactNode;
	/** The card (`undefined`: none, the first screen). */
	readonly card: ReactNode;
	/** Back and Next (`TourNav`; none on the first screen). */
	readonly nav: ReactNode;
};

/** How the frame lays a step out: the head over the box and card, the session beside the box, or the session alone. */
export type TourLayout = "page" | "talk" | "ask";

/**
 * The first screen's logo: whether it has built (the box draws in then, "This is your Pi." and the control after it),
 * whether it shows built from the start (the first screen reached again: Back after it played), and what
 * runs once it has built.
 */
export type FirstLogo = { readonly built: boolean; readonly shownBuilt: boolean; readonly onBuilt: () => void };

/** The frame (see the file's head). */
export function TourFrame({ step, layout, logo, start, box, card, nav }: TourFrameProps) {
	const first = step === "logo";
	const talking = layout !== "page";
	return (
		<div
			className={styles.tour}
			data-asking={layout === "ask" ? "" : undefined}
			data-built={first && logo.built ? "" : undefined}
			data-first={first ? "" : undefined}
			data-talking={talking ? "" : undefined}
			data-tour-frame={step}
		>
			{talking ? null : <TourHead first={first} logo={logo} start={start} />}
			<div className={styles.body}>
				{layout === "ask" ? null : (
					<div className={styles.stage} data-tour-box="">
						{box}
					</div>
				)}
				{card === undefined ? null : <div className={styles.panel}>{card}</div>}
				{nav}
			</div>
		</div>
	);
}

/** What the head takes: whether it is the first screen, its logo and its control there. */
type TourHeadProps = { readonly first: boolean; readonly logo: FirstLogo; readonly start: ReactNode };

/**
 * The head (see the file's head). On the first screen the logo builds itself (Home's `BuildingLogo`, 1.3 times as slow
 * as Home's intro); once built, it shrinks a little, "This is your Pi." rises, then the control (`frame.module.css`).
 * Elsewhere Home's lockup with its tagline, at Home's size.
 */
function TourHead({ first, logo, start }: TourHeadProps) {
	const { t } = useMessages(messages);
	if (!first)
		return (
			<header className={styles.head}>
				<div className={styles.logo}>
					<Hero />
				</div>
			</header>
		);
	return (
		<header className={styles.head}>
			<div className={`${styles.logo} ${styles.building}`}>
				<BuildingLogo built={logo.shownBuilt} onBuilt={logo.onBuilt} pace={BUILD_PACE} />
			</div>
			<h1 className={styles.yours} data-tour-heading="">
				{t("thisIsYourPi")}
			</h1>
			<div className={styles.start}>{start}</div>
		</header>
	);
}

/** How many times as slow as Home's intro the first screen's logo builds (the reference's pace). */
const BUILD_PACE = 1.3;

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

/** Back and Next, Next last (see the file's head for where they sit). */
export function TourNav({ next, waits, back }: TourNavProps) {
	const { t } = useMessages(messages);
	if (back === undefined && next === undefined) return null;
	return (
		<div className={styles.actions}>
			{back === undefined ? null : (
				<Button data-tour-back="" hierarchy="tertiary" onClick={back}>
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

/** The title bar's item: Close, to Home. */
export function TourBar({
	restart,
	error,
}: {
	/** For now, while the tour is built: the walked track again from a step (`undefined`: none walked). */
	readonly restart: ((step: TourStep) => void) | undefined;
	readonly error: string | undefined;
}) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<TitleBarItem>
			<ButtonLink
				data-tour-close=""
				hierarchy="tertiary"
				href={href(homePath([], HomeApp))}
				iconStart={<CloseIcon />}
			>
				{t("close")}
			</ButtonLink>
			{restart === undefined ? null : (
				<>
					<Button data-tour-start-over="" hierarchy="tertiary" onClick={() => restart(FIRST_STEP)}>
						{t("startOver")}
					</Button>
					<Button data-tour-restart-craft="" hierarchy="tertiary" onClick={() => restart("make")}>
						{t("restartAtCraft")}
					</Button>
					<ErrorLine text={error} />
				</>
			)}
		</TitleBarItem>
	);
}
