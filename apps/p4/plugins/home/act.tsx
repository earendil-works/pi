// The act (`Act`): the one panel beside the map where the person acts on the thing it is about, its head that thing's
// mini square, its name and where it lives. On a desktop a column beside the map; it comes in from the side (16 px, a
// blur that clears, after the map made room) and its content rises when it changes. On a phone a sheet docked at the
// bottom over the page (the map stays in view and in reach above it, so no scrim but for a modal act): it slides up,
// goes down faster, follows its height as its content changes, and the provider choice opens at the size that keeps
// the floor in view (`featured`: Radius and OpenRouter whole and the top of what follows; `all`: the whole list), its
// handle switching between them. An act that can close closes on Escape too, on either.

import { CloseIcon, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./act.module.css";
import { messages } from "./messages.ts";
import { EASE_IN, EASE_OUT, M, reducedMotion, rise } from "./motion.ts";

/** The act's head: its mini square (the thing's look), its title and where the thing lives. */
export type ActHead = { readonly mini: ReactNode; readonly title: string; readonly meta: string | undefined };

/**
 * How the act sits on a phone: a sheet the size of its content (`fit`), the provider choice with its two sizes and a
 * close button (`sizes`), a modal one over a scrim with a close button (`modal`), or no sheet: in the page's column as
 * on a desktop, rising in on each change, not as it first shows (`inline`, the returning Home's).
 */
export type SheetKind = "fit" | "sizes" | "modal" | "inline";

/** What the act takes (see `Act`). */
export type ActProps = {
	/** Which act it is: a new one rises in (and on a phone, a new sheet comes up). */
	readonly name: string;
	readonly head: ActHead;
	readonly sheet: SheetKind;
	/** The act's close: Escape, and on a phone the sheet's × (a modal one's scrim too). */
	readonly onClose?: () => void;
	readonly children: ReactNode;
};

/** The act (see the file's head). */
export function Act(props: ActProps) {
	// A new act on a phone is a new sheet: it comes up afresh.
	return useNarrowViewport() && props.sheet !== "inline" ? (
		<ActSheet key={props.name} {...props} />
	) : (
		<ActPanel {...props} />
	);
}

/** The act beside the map. */
function ActPanel({ name, head, sheet, onClose, children }: ActProps) {
	const panel = useRef<HTMLElement>(null);
	useEscape(onClose);
	const shown = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		const element = panel.current;
		if (element === null) return;
		const before = shown.current;
		shown.current = name;
		if (before === name) return;
		// A new act takes the panel back from the last one's exit (it sank, its end filling forwards).
		for (const animation of element.getAnimations()) animation.cancel();
		// An inline act is there from the start (the returning Home's, drawn as the page opens); it rises as it changes.
		if (before === undefined && sheet === "inline") return;
		if (before === undefined) enterFromSide(element);
		else void rise(element, { y: 6, duration: sheet === "inline" ? 350 : M.actIn });
	}, [name, sheet]);
	return (
		<section aria-labelledby="home-act-title" className={styles.act} data-act={name} data-act-panel="" ref={panel}>
			<Head head={head} />
			{children}
		</section>
	);
}

/**
 * Escape calls `onClose` (none: nothing), unless a dialog opened over the act takes it (the add dialog of All model
 * providers closes itself on Escape).
 */
function useEscape(onClose: (() => void) | undefined): void {
	const close = useRef(onClose);
	close.current = onClose;
	const closes = onClose !== undefined;
	useEffect(() => {
		if (!closes) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented || document.querySelector("dialog[open]") !== null)
				return;
			close.current?.();
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, [closes]);
}

/**
 * The act's first arrival: from the side, after `delay` (by default the map's making room; none with reduced motion,
 * a fade in place).
 */
export function enterFromSide(element: HTMLElement, delay: number = M.actInDelay): void {
	const reduced = reducedMotion();
	element.animate(
		reduced
			? [{ opacity: 0 }, { opacity: 1 }]
			: [
					{ opacity: 0, transform: "translateX(16px)", filter: "blur(4px)" },
					{ opacity: 1, transform: "none", filter: "blur(0px)" },
				],
		{ duration: reduced ? M.fade : M.actIn, delay: reduced ? 0 : delay, easing: EASE_OUT, fill: "backwards" },
	);
}

/** The act's head row (the panel's; a sheet draws its own). */
function Head({ head }: { readonly head: ActHead }) {
	return (
		<div className={styles.head} data-act-head="">
			<span aria-hidden="true" className={styles.miniBox} data-act-mini="">
				{head.mini}
			</span>
			<h2 className={styles.title} id="home-act-title">
				{head.title}
			</h2>
			{head.meta === undefined ? null : <span className={styles.meta}>{head.meta}</span>}
		</div>
	);
}

/** The provider choice's sheet sizes (see the file's head). */
type SheetSize = "featured" | "all";

/** The act as a sheet docked at the bottom. */
function ActSheet({ name, head, sheet, onClose, children }: ActProps) {
	const { t } = useMessages(messages);
	const panel = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<SheetSize>("all");
	useEscape(onClose);
	useSlideUp(panel);
	useFollowSize(panel);
	useLayoutEffect(() => {
		const element = panel.current;
		if (element === null || sheet !== "sizes") return;
		setSize(openingSize(element));
	}, [sheet]);
	return (
		<>
			{sheet === "modal" ? (
				// The scrim is a pointer's way out; the sheet's close button is the keyboard's.
				<div aria-hidden="true" className={styles.scrim} data-on="" onClick={onClose} />
			) : null}
			<div
				aria-labelledby="home-act-title"
				className={styles.sheet}
				data-act={name}
				data-act-sheet=""
				data-size={sheet === "sizes" ? size : undefined}
				ref={panel}
				role="dialog"
			>
				{sheet === "sizes" ? (
					<button
						aria-label={size === "all" ? t("showFewerProviders") : t("showAllProviders")}
						className={styles.grab}
						onClick={() => setSize(size === "all" ? "featured" : "all")}
						type="button"
					/>
				) : (
					<span aria-hidden="true" className={styles.grab} />
				)}
				<div className={styles.sheetHead}>
					<span aria-hidden="true" className={styles.miniBox} data-act-mini="">
						{head.mini}
					</span>
					<h2 className={styles.title} id="home-act-title">
						{head.title}
					</h2>
					{sheet !== "fit" && onClose !== undefined ? (
						<button aria-label={t("close")} className={styles.close} onClick={onClose} type="button">
							<CloseIcon />
						</button>
					) : null}
				</div>
				<div className={styles.sheetBody}>
					<section className={styles.act} data-act={name}>
						{children}
					</section>
				</div>
			</div>
		</>
	);
}

/** The sheet comes up from the bottom as it mounts (a fade with reduced motion). */
function useSlideUp(panel: { readonly current: HTMLElement | null }): void {
	useLayoutEffect(() => {
		const element = panel.current;
		if (element === null) return;
		const reduced = reducedMotion();
		element.dataset.moving = "";
		const slide = element.animate(
			reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: "translateY(100%)" }, { transform: "none" }],
			{ duration: reduced ? M.fade : M.sheetIn, easing: EASE_OUT },
		);
		void slide.finished.then(
			() => delete element.dataset.moving,
			() => undefined,
		);
	}, [panel]);
}

/**
 * The sheet's top edge follows its height: a change starts it offset by the change and settles (additive, so one
 * during another settles smoothly); not while it slides up, nor with reduced motion.
 */
function useFollowSize(panel: { readonly current: HTMLElement | null }): void {
	useLayoutEffect(() => {
		const element = panel.current;
		if (element === null) return;
		let last = element.offsetHeight;
		const observer = new ResizeObserver(() => {
			const now = element.offsetHeight;
			const change = now - last;
			last = now;
			if (Math.abs(change) < 2 || element.dataset.moving !== undefined || reducedMotion()) return;
			element.animate([{ transform: `translateY(${change}px)` }, { transform: "translateY(0px)" }], {
				duration: M.sheetSize,
				easing: EASE_OUT,
				composite: "add",
			});
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [panel]);
}

/**
 * The size the provider choice opens at: the whole list where it leaves the screen's upper part free for the floor
 * and its lines (about 23rem: a 390 x 844 phone), else featured (a 375 x 667 one).
 */
function openingSize(sheet: HTMLElement): SheetSize {
	const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
	return innerHeight - sheet.scrollHeight >= 21 * rem ? "all" : "featured";
}

/** Goes down faster than it came up; resolves once out (at once with nothing to move). */
export function slideDown(sheet: Element | null): Promise<void> {
	if (sheet === null) return Promise.resolve();
	const reduced = reducedMotion();
	return sheet
		.animate(
			reduced ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: "none" }, { transform: "translateY(100%)" }],
			{
				duration: reduced ? M.fade : M.sheetOut,
				easing: EASE_IN,
				fill: "forwards",
			},
		)
		.finished.then(
			() => undefined,
			() => undefined,
		);
}
