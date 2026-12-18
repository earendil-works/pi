// The tour's frame, the reference's layout in Home's look: the head (Home's lockup with its tagline, at Home's size),
// then the body: Global's map (`stage`, its title above it) and, under it, the step's card (`panel`), in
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
import { Hero } from "@earendil-works/p4/v1/web/home";
import type { ComponentType, ReactNode } from "react";
import styles from "./frame.module.css";
import { messages } from "./messages.ts";
import { FIRST_STEP, type TourStep } from "./steps.ts";

/** What the frame takes (see the file's head): the step shown, its layout, the box, the card, Back and Next. */
export type TourFrameProps = {
	readonly step: TourStep;
	readonly layout: TourLayout;
	readonly box: ReactNode;
	readonly card: ReactNode;
	/** Back and Next (`TourNav`; none while the session talks: they stand in it). */
	readonly nav: ReactNode;
};

/** How the frame lays a step out: the head over the box and card, the session beside the box, or the session alone. */
export type TourLayout = "page" | "talk" | "ask";

/** The frame (see the file's head). */
export function TourFrame({ step, layout, box, card, nav }: TourFrameProps) {
	const talking = layout !== "page";
	return (
		<div
			className={styles.tour}
			data-asking={layout === "ask" ? "" : undefined}
			data-talking={talking ? "" : undefined}
			data-tour-frame={step}
		>
			{talking ? null : (
				<header className={styles.head}>
					<div className={styles.logo}>
						<Hero />
					</div>
				</header>
			)}
			<div className={styles.body}>
				{layout === "ask" ? null : (
					<div className={styles.stage} data-tour-box="">
						{box}
					</div>
				)}
				<div className={styles.panel}>{card}</div>
				{nav}
			</div>
		</div>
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
	/** For now, while the tour is built: the track again from a step. */
	readonly restart: (step: TourStep) => void;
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
			<Button data-tour-start-over="" hierarchy="tertiary" onClick={() => restart(FIRST_STEP)}>
				{t("startOver")}
			</Button>
			<Button data-tour-restart-craft="" hierarchy="tertiary" onClick={() => restart("make")}>
				{t("restartAtCraft")}
			</Button>
			<ErrorLine text={error} />
		</TitleBarItem>
	);
}
