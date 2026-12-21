// A square of Global's things (`ThingSquare`, `SlotSquare`, `ProviderSquare`), the cell the first run's floor and the
// returning Home's strip are made of: a thing's icon on its tone, its name a tooltip; muted while it is not in effect
// (the reason in its name, nothing to press); dim while the first run has not shown it yet. The slot is the place of
// the thing being added (a model provider); the provider square is the one that landed there, its own mark on the
// canvas. A square the act is about wears a ring (`active`). A place below Global shows Global's things as copies
// (`tone`): lighter, inside a dashed edge, and struck through once the place disabled the thing (its name says so).
// A square's face may carry a `view-transition-name` (`morph`), so a view transition morphs it from or into another
// element (the onboarding's hero into a square between its steps). A square may be sized (`size`: small, medium,
// large; left out it fills its grid's cell) and captioned (`caption`: its title and a line under the tile, one line
// each, as wide as its column; no tooltip then), the `<li>` then holding the tile and the caption.

import { AddIcon, CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type KeyboardEvent, type LiHTMLAttributes, type ReactNode, type Ref, useId } from "react";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { M } from "./motion.ts";
import { Mark, markShapeOf } from "./provider-mark.tsx";
import styles from "./thing-square.module.css";

/**
 * How a square shows: dim (not shown yet), arriving (lighting up after `delay` for `duration`, by default its ring's
 * own settle, the first run's light), or lit (shown as it is, the returning Home's).
 */
export type SquareLight =
	| { readonly kind: "dim" }
	| { readonly kind: "arriving"; readonly delay: number; readonly duration?: number }
	| { readonly kind: "lit" };

/**
 * Whose square it is: the place's own thing (`own`, Global's on Home), a copy of a thing inherited from above, shown in
 * a place below (`copy`), or such a copy the place disabled (`disabled`: struck through).
 */
export type SquareTone = "own" | "copy" | "disabled";

/**
 * A square's size: small (a 1.75rem tile, a 1rem icon or mark), medium (2.75rem, the group's), large (3.75rem, a
 * 1.75rem icon, a 2rem mark).
 */
export type SquareSize = "small" | "medium" | "large";

/** A square's caption under its tile: its title, and a line under that (none: the title alone). */
export type SquareCaption = { readonly title: string; readonly line?: string };

/** What a thing's square takes (see `ThingSquare`). */
export type ThingSquareProps = {
	readonly thing: GlobalThing;
	/** Whose square it is (`own` when left out). */
	readonly tone?: SquareTone;
	readonly light: SquareLight;
	readonly active: boolean;
	/** Marked in blue with the sentence's name for it (the first run's named things). */
	readonly hot: boolean;
	/** Pointing at it marks it (`onHot(true)`), leaving clears (`onHot(false)`); none: it marks nothing. */
	readonly onHot?: (hot: boolean) => void;
	/** Pressing it opens it (the returning Home's); none: nothing to press. */
	readonly onOpen?: () => void;
	/** The face's `view-transition-name`, morphing it from or into another element across a view transition. */
	readonly morph?: string;
	/** Its title and line under the tile (no tooltip then); none: the tile alone. */
	readonly caption?: SquareCaption;
	/** Its tile's size; none: as large as its grid's cell (the group's medium, wider on a phone). */
	readonly size?: SquareSize;
};

/** A thing's square (see the file's head). */
export function ThingSquare({
	thing,
	tone = "own",
	light,
	active,
	hot,
	onHot,
	onOpen,
	morph,
	caption,
	size,
}: ThingSquareProps) {
	const { t } = useMessages(messages);
	const named =
		tone === "copy"
			? t("squareInherited", thing.name)
			: tone === "disabled"
				? t("squareDisabledHere", thing.name)
				: thing.name;
	const label = thing.effect.kind === "on" ? named : `${named}: ${thing.effect.why}`;
	const shown = light.kind !== "dim";
	const muted = shown && thing.effect.kind === "off";
	const reachable = shown && (onOpen !== undefined || onHot !== undefined || muted);
	return (
		<Cell
			caption={caption}
			className={styles.square}
			marks={{
				"data-active": active ? "" : undefined,
				"data-defaults": thing.defaults ? "" : undefined,
				"data-hot": hot ? "" : undefined,
				"data-light": light.kind,
				"data-muted": muted ? "" : undefined,
				"data-named": onHot === undefined ? undefined : "",
				"data-tone": tone,
			}}
			press={{
				"aria-disabled": muted ? true : undefined,
				"aria-label": label,
				"data-thing-id": thing.thing,
				onBlur: onHot === undefined ? undefined : () => onHot(false),
				onClick: muted ? undefined : onOpen,
				onFocus: onHot === undefined ? undefined : () => onHot(true),
				onKeyDown: onOpen === undefined || muted ? undefined : (event) => pressOnKey(event, onOpen),
				onPointerEnter: onHot === undefined ? undefined : () => onHot(true),
				onPointerLeave: onHot === undefined ? undefined : (event) => event.pointerType === "touch" || onHot(false),
				role: onOpen === undefined || muted ? undefined : "button",
				tabIndex: reachable ? 0 : undefined,
			}}
			size={size}
			tileStyle={light.kind === "arriving" ? { transitionDelay: `${light.delay}ms` } : undefined}
			tip={label}
		>
			<span className={styles.face} data-face="" style={faceStyle(light, morph)}>
				<thing.Icon />
			</span>
			{thing.badge === "tick" ? (
				<span aria-hidden="true" className={styles.tick}>
					<CheckIcon />
				</span>
			) : null}
		</Cell>
	);
}

/** A square's own `data-` attributes, which its look reads. */
type Marks = { readonly [name: `data-${string}`]: string | undefined };

/**
 * A square's `<li>` with `press` (its name, role and handlers): the tile itself (`className`, `marks`, `tileStyle`, its
 * tooltip `tip`), or given a caption the tile inside it and the caption under it; `size` the tile's.
 */
function Cell({
	className,
	marks,
	press,
	tileStyle,
	tip,
	caption,
	size,
	children,
}: {
	readonly className: string;
	readonly marks: Marks;
	readonly press: LiHTMLAttributes<HTMLLIElement> & Marks;
	readonly tileStyle?: CSSProperties;
	readonly tip: string;
	readonly caption: SquareCaption | undefined;
	readonly size: SquareSize | undefined;
	readonly children: ReactNode;
}) {
	const described = useId();
	if (caption === undefined)
		return (
			<li {...press} {...marks} className={className} data-size={size} style={tileStyle}>
				{children}
				<span aria-hidden="true" className={styles.tip}>
					{tip}
				</span>
			</li>
		);
	// A caption needs a tile of its own size: medium unless sized. The `<li>` keeps the marks too (for readers of them).
	const sized = size ?? "medium";
	return (
		<li
			{...press}
			{...marks}
			aria-describedby={caption.line === undefined ? undefined : described}
			className={styles.cell}
			data-size={sized}
		>
			<span {...marks} className={className} data-size={sized} style={tileStyle}>
				{children}
			</span>
			<span aria-hidden="true" className={styles.caption}>
				<span className={styles.title}>{caption.title}</span>
				{caption.line === undefined ? null : (
					<span className={styles.line} id={described}>
						{caption.line}
					</span>
				)}
			</span>
		</li>
	);
}

/** A thing's face's style: an arriving face's animation timing, and its morph's name. */
function faceStyle(light: SquareLight, morph: string | undefined): CSSProperties | undefined {
	const timing =
		light.kind === "arriving"
			? { animationDelay: `${light.delay}ms`, animationDuration: `${light.duration ?? M.ringSettle}ms` }
			: undefined;
	return morph === undefined ? timing : { ...timing, viewTransitionName: morph };
}

/** Enter or Space presses a square that opens. */
function pressOnKey(event: KeyboardEvent, onOpen: () => void): void {
	if (event.key !== "Enter" && event.key !== " ") return;
	event.preventDefault();
	onOpen();
}

/**
 * What the slot takes: its label, whether a provider's mark flies in, its element for the flight's target, and its
 * size (as a square's: none, as large as its grid's cell).
 */
export type SlotSquareProps = {
	readonly label: string;
	readonly receiving: boolean;
	readonly slotRef?: Ref<HTMLLIElement>;
	readonly size?: SquareSize;
};

/** The slot: where the thing being added goes, its label saying so; `receiving` once a provider's mark flies in. */
export function SlotSquare({ label, receiving, slotRef, size }: SlotSquareProps) {
	return (
		<li className={styles.slotCell} data-size={size} data-slot="" ref={slotRef}>
			<span
				aria-label={label}
				className={styles.slot}
				data-receiving={receiving ? "" : undefined}
				data-size={size}
				role="img"
			>
				<AddIcon />
			</span>
		</li>
	);
}

/**
 * How a provider's square comes in: as it is (`none`), locking in with one soft flash once its mark flew in
 * (`flight`), or appearing in place first (`appear`: a phone's, or without a card to fly from).
 */
export type ProviderArrival = "none" | "flight" | "appear";

/**
 * What a provider's square takes: the provider (its kind gives its mark), its ring, arrival and press, and as
 * `ThingSquare`'s its face's `view-transition-name` (`morph`), its caption and its size.
 */
export type ProviderSquareProps = {
	readonly thing: GlobalThing;
	readonly active: boolean;
	readonly arrival: ProviderArrival;
	readonly onOpen?: () => void;
	readonly morph?: string;
	readonly caption?: SquareCaption;
	readonly size?: SquareSize;
};

/** A model provider's square: its own mark on the canvas, arriving as `arrival` says. */
export function ProviderSquare({ thing, active, arrival, onOpen, morph, caption, size }: ProviderSquareProps) {
	return (
		<Cell
			caption={caption}
			className={`${styles.square} ${styles.provider}`}
			marks={{
				"data-active": active ? "" : undefined,
				"data-arrival": arrival,
				"data-light": "lit",
				"data-mark": markShapeOf(thing.kind),
			}}
			press={{
				"aria-label": thing.name,
				"data-provider-square": "",
				"data-thing-id": thing.thing,
				onClick: onOpen,
				onKeyDown: onOpen === undefined ? undefined : (event) => pressOnKey(event, onOpen),
				role: onOpen === undefined ? undefined : "button",
				tabIndex: 0,
			}}
			size={size}
			tip={thing.name}
		>
			<span
				className={styles.face}
				data-face=""
				style={morph === undefined ? undefined : { viewTransitionName: morph }}
			>
				<Mark kind={thing.kind} name={thing.name} />
			</span>
		</Cell>
	);
}
