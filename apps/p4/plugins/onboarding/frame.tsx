// The tour's frame, the reference's layout in Home's look: the head (on the first screen the Pi Roam logo building
// itself, then "This is your Pi." and the step's control rising under it; elsewhere Home's lockup, small), then the
// body: Global's box (`stage`) and the step's card (`panel`). Off the first screen the lockup is small, the card above
// the box in one centred column; while the session talks (a talking step, the session live) there is no head, and the
// card holding the session and the box sit side by side, the window's height and no more (the box above the card on a
// narrow screen). The card: the step's sentence, its caption, the hero's slot on a thing step (the thing big until it
// is placed, then the step's control in its place; with none, the slot keeps the hero's height, so Next stays put), the
// control, the session, Next and Back. The lockup, the box and the card carry view transition names: a step change
// (`morph`) glides them. In the title bar: Close (to Home) and Start over.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { HomeApp } from "@earendil-works/p4/v1/home";
import { CloseIcon, homePath, useLinkHref, useMessages } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { BuildingLogo, Hero } from "@earendil-works/p4/v1/web/home";
import type { ComponentType, ReactNode } from "react";
import styles from "./frame.module.css";
import { messages } from "./messages.ts";
import type { TourStep } from "./steps.ts";

/** What the frame takes (see the file's head): the step shown, whether it talks, the head's control, the box, the card. */
export type TourFrameProps = {
	readonly step: TourStep;
	readonly talking: boolean;
	/** The first screen's logo (see `FirstLogo`). */
	readonly logo: FirstLogo;
	/** Under "This is your Pi." on the first screen (the step's control); none elsewhere. */
	readonly start: ReactNode;
	readonly box: ReactNode;
	/** The card (`undefined`: none, the first screen). */
	readonly card: ReactNode;
};

/**
 * The first screen's logo: whether it has built (the box draws in then, "This is your Pi." and the control after it),
 * whether it shows built from the start (the first screen reached again: Back, a Start over after it played), and what
 * runs once it has built.
 */
export type FirstLogo = { readonly built: boolean; readonly shownBuilt: boolean; readonly onBuilt: () => void };

/** The frame (see the file's head). */
export function TourFrame({ step, talking, logo, start, box, card }: TourFrameProps) {
	const first = step === "logo";
	return (
		<div
			className={styles.tour}
			data-built={first && logo.built ? "" : undefined}
			data-first={first ? "" : undefined}
			data-talking={talking ? "" : undefined}
			data-tour-frame={step}
		>
			{talking ? null : <TourHead first={first} logo={logo} start={start} />}
			<div className={styles.body}>
				<div className={styles.stage} data-tour-box="">
					{box}
				</div>
				{card === undefined ? null : <div className={styles.panel}>{card}</div>}
			</div>
		</div>
	);
}

/** What the head takes: whether it is the first screen, its logo and its control there. */
type TourHeadProps = { readonly first: boolean; readonly logo: FirstLogo; readonly start: ReactNode };

/**
 * The head (see the file's head). On the first screen the logo builds itself (Home's `BuildingLogo`, 1.3 times as slow
 * as Home's intro); once built, it shrinks a little, "This is your Pi." rises, then the control (`frame.module.css`).
 * Elsewhere Home's lockup, small.
 */
function TourHead({ first, logo, start }: TourHeadProps) {
	const { t } = useMessages(messages);
	if (!first)
		return (
			<header className={styles.head}>
				<div className={styles.logo}>
					<Hero unit={SMALL_UNIT} />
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

/** The lockup's unit off the first screen: about 300 px wide, as the reference's small logo; narrower on a phone. */
const SMALL_UNIT = "min(0.85rem, calc((100vw - 2rem) / 22.4))";

/** What the card takes (see the file's head). */
export type TourCardProps = {
	readonly step: TourStep;
	readonly sentence: string;
	readonly caption: string | undefined;
	/** The step's control, drawn under the caption (in the hero's slot on a thing step, once placed). */
	readonly control: ReactNode;
	/** The hero's slot on a thing step (`undefined`: none). */
	readonly hero: HeroSlot | undefined;
	/** The session, on a talking step once it is live (`undefined`: none). */
	readonly chat: ReactNode;
	readonly foot: ReactNode;
};

/** A thing step's hero: the thing's icon, and whether it is placed (gone into the box). */
export type HeroSlot = { readonly Icon: ComponentType; readonly placed: boolean };

/** The card (see the file's head); keyed by its step where it is drawn, so each step's card rises in. */
export function TourCard({ step, sentence, caption, control, hero, chat, foot }: TourCardProps) {
	return (
		<div className={styles.card} data-tour-card={step}>
			<h2 className={styles.line} data-tour-sentence="">
				{sentence}
			</h2>
			{caption === undefined ? null : (
				<p className={styles.caption} data-tour-caption="">
					{caption}
				</p>
			)}
			{hero === undefined ? (
				control
			) : (
				<div className={styles.slot} data-tour-slot={hero.placed ? "placed" : "hero"}>
					{hero.placed ? control : <HeroTile Icon={hero.Icon} step={step} />}
				</div>
			)}
			{chat === undefined ? null : <div className={styles.embedded}>{chat}</div>}
			{foot}
		</div>
	);
}

/** The thing big in the card, named for the view transition that carries it into its square in the box. */
function HeroTile({ Icon, step }: { readonly Icon: ComponentType; readonly step: TourStep }) {
	return (
		<span className={styles.hero} data-tour-hero={step} style={{ viewTransitionName: `thing-${step}` }}>
			<Icon />
		</span>
	);
}

/** What the card's foot takes: Next (none: not shown; `waits`: shown, not pressable yet) and Back (none: not shown). */
export type CardFootProps = {
	readonly next: (() => void) | undefined;
	readonly waits: boolean;
	readonly back: (() => void) | undefined;
};

/** Next and Back, Next first, as the reference. */
export function CardFoot({ next, waits, back }: CardFootProps) {
	const { t } = useMessages(messages);
	if (back === undefined && next === undefined) return null;
	return (
		<div className={styles.actions}>
			{next === undefined ? null : (
				<Button data-tour-next="" disabled={waits} hierarchy="primary" onClick={next}>
					{t("next")}
				</Button>
			)}
			{back === undefined ? null : (
				<Button data-tour-back="" hierarchy="tertiary" onClick={back}>
					{t("back")}
				</Button>
			)}
		</div>
	);
}

/** The title bar's items: Close, to Home, and Start over. */
export function TourBar({ onStartOver }: { readonly onStartOver: () => void }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<>
			<TitleBarItem>
				<ButtonLink
					data-tour-close=""
					hierarchy="tertiary"
					href={href(homePath([], HomeApp))}
					iconStart={<CloseIcon />}
				>
					{t("close")}
				</ButtonLink>
			</TitleBarItem>
			<TitleBarItem>
				<Button data-tour-start-over="" hierarchy="tertiary" onClick={onStartOver}>
					{t("startOver")}
				</Button>
			</TitleBarItem>
		</>
	);
}
