// The first run's hero (`Hero`): the Pi ROAM lockup (the symbol's cells in the logo colours, the "ROAM" wordmark), where
// the intro lands (`intro.tsx` reveals its symbol and letters), with its tagline under both, fitted by measurement so
// its ink spans the lockup from the symbol's left edge to the M's right at any width and in any language; below a floor
// size it keeps the floor and wraps instead.

import { useMessages } from "@earendil-works/p4/v1/web";
import { type CSSProperties, Fragment, type Ref, type RefObject, useLayoutEffect, useRef } from "react";
import styles from "./hero.module.css";
import { ROAM_LETTERS, SYMBOL } from "./intro-blocks.ts";
import { messages } from "./messages.ts";
import { slot, slotted } from "./slots.ts";

/** The wordmark's box in the lettering's units (its paths' baseline at 0). */
const WORDMARK_VIEW = "0 -579.1 2393.2 591.4";

/**
 * What the hero takes: its `unit`, one cell of the symbol as a CSS length (the lockup is 22.4 units wide; left out:
 * the container's `--lock` where it sets one, else 1.25rem, narrower where the view is), and `heroRef`, which reaches
 * its phrases for an entrance (`[data-phrase]`).
 */
export type HeroProps = { readonly unit?: string; readonly heroRef?: Ref<HTMLElement> };

/** The hero (see the file's head). */
export function Hero({ unit, heroRef }: HeroProps) {
	const { t } = useMessages(messages);
	const lockup = useRef<HTMLSpanElement>(null);
	const phrases = [t("taglineCraft"), t("taglineWith"), t("taglineWhere")];
	const line = t("tagline", phrases);
	const label = t("heroLabel", line);
	// The phrases' places in the line, as the language joins (or orders) them: each is drawn in a box of its own.
	const marks = phrases.map((_, index) => slot(index));
	const parts = slotted(t("tagline", marks));
	useTaglineFit(lockup, line);
	return (
		<header
			className={styles.hero}
			data-home-hero=""
			ref={heroRef}
			style={unit === undefined ? undefined : lockStyle(unit)}
		>
			<h1 aria-label={label} className={styles.line}>
				<span aria-hidden="true" className={styles.lockup} ref={lockup}>
					<span className={styles.symbol} data-symbol="">
						{SYMBOL.map(([row, column, color]) => (
							<i
								data-color={color}
								key={`${row}:${column}`}
								style={{ gridArea: `${row + 1} / ${column + 1}` }}
							/>
						))}
					</span>
					<svg aria-hidden="true" className={styles.wordmark} data-wordmark="" viewBox={WORDMARK_VIEW}>
						{ROAM_LETTERS.map((d) => (
							<path d={d} key={d.slice(0, 16)} />
						))}
					</svg>
					<span className={styles.tagline} data-tagline="">
						{parts.map((part, at) =>
							// The words between two phrases sit between their boxes: inside an inline block a space would
							// collapse. The parts are fixed for one text: their place is their identity.
							part.kind === "text" ? (
								// biome-ignore lint/suspicious/noArrayIndexKey: a text's parts never move.
								<Fragment key={at}>{part.text}</Fragment>
							) : (
								// biome-ignore lint/suspicious/noArrayIndexKey: a text's parts never move.
								<span className={styles.phrase} data-phrase="" key={at}>
									{phrases[part.index]}
								</span>
							),
						)}
					</span>
				</span>
			</h1>
		</header>
	);
}

/** The hero's unit as its `--lock`. */
function lockStyle(unit: string): CSSProperties & { readonly "--lock": string } {
	return { "--lock": unit };
}

/** The smallest the tagline is set, in CSS pixels: below it, it keeps this size and wraps within the lockup's width. */
const TAGLINE_FLOOR = 15;

/** The size the tagline's text is measured at, in CSS pixels. */
const MEASURE_SIZE = 100;

/**
 * Fits the tagline in `lockup` to the lockup's ink width (symbol's left to the wordmark's drawn right edge), from the
 * canvas's measure of its text (`text`) in the same font, so it holds for any font or translation; its start moves by the
 * first glyph's side bearing so the ink edges meet. Again on every resize of the lockup, once the fonts are in and when
 * its words change (another language).
 */
function useTaglineFit(lockup: RefObject<HTMLSpanElement | null>, text: string): void {
	useLayoutEffect(() => {
		const box = lockup.current;
		if (box === null) return;
		const context = document.createElement("canvas").getContext("2d");
		if (context === null) return;
		const fit = () => {
			const symbol = box.querySelector("[data-symbol]");
			const wordmark = box.querySelector<SVGSVGElement>("[data-wordmark]");
			const tagline = box.querySelector<HTMLElement>("[data-tagline]");
			if (symbol === null || wordmark === null || tagline === null) return;
			const view = wordmark.viewBox.baseVal;
			const ink = wordmark.getBBox();
			const drawn = wordmark.getBoundingClientRect();
			const scale = drawn.height / view.height;
			const origin = box.getBoundingClientRect().left;
			const inkLeft = symbol.getBoundingClientRect().left - origin;
			const inkRight = drawn.left - origin + (ink.x - view.x + ink.width) * scale;
			const width = inkRight - inkLeft;
			const style = getComputedStyle(tagline);
			context.font = `${style.fontWeight} ${MEASURE_SIZE}px ${style.fontFamily}`;
			const measured = context.measureText(text);
			const size = (MEASURE_SIZE * width) / (measured.actualBoundingBoxLeft + measured.actualBoundingBoxRight);
			const wraps = size < TAGLINE_FLOOR;
			const set = wraps ? TAGLINE_FLOOR : size;
			tagline.style.fontSize = `${set}px`;
			tagline.style.inlineSize = wraps ? `${width}px` : "";
			tagline.style.marginInlineStart = `${inkLeft + (measured.actualBoundingBoxLeft * set) / MEASURE_SIZE}px`;
			tagline.dataset.wrap = String(wraps);
		};
		fit();
		let live = true;
		// Older WebViews and jsdom lack the CSS Font Loading API. The initial fit and resizes still work without it.
		void document.fonts?.ready.then(() => live && fit());
		const observer = new ResizeObserver(fit);
		observer.observe(box);
		return () => {
			live = false;
			observer.disconnect();
		};
	}, [lockup, text]);
}
