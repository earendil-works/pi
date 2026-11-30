import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { Drawer } from "@earendil-works/elanor-react";
import { type ComponentProps, createContext, useContext, useEffect, useRef, useState } from "react";

// elanor-react 0.1.1 does not export the Drawer `*Props` types; each part's props, from the part.
type DrawerCloseProps = ComponentProps<typeof Drawer.Close>;
type DrawerContentProps = ComponentProps<typeof Drawer.Content>;
type DrawerPopupProps = ComponentProps<typeof Drawer.Popup>;
type DrawerRootProps = ComponentProps<typeof Drawer.Root>;
type DrawerTitleProps = ComponentProps<typeof Drawer.Title>;

import { mergeClassName } from "../utils/class-names.ts";
import styles from "./sheet.module.css";
import { touchScroll } from "./touch-scroll.ts";

/** A height a sheet rests at: `medium` is half the screen, `large` all of it but a strip at the top. */
export type SheetDetent = "medium" | "large";

const SNAP: Record<SheetDetent, number> = { medium: 0.5, large: 1 };

/** Whether the sheet rests at its lowest height: from there, a way down is its way out. */
const LowestContext = createContext(true);

export interface SheetRootProps
	extends Omit<
		DrawerRootProps,
		| "swipeDirection"
		| "snapPoints"
		| "defaultSnapPoint"
		| "snapPoint"
		| "onSnapPointChange"
		| "snapToSequentialPoints"
	> {
	/**
	 * The heights the sheet rests at, smallest first; it opens at the first. Dragged up it goes to the next, dragged
	 * down to the one before, and below the first it closes. `["large"]` by default.
	 */
	readonly detents?: readonly SheetDetent[] | undefined;
}

/**
 * A sheet that comes up from the bottom of the screen over the page, as on a phone: for more about what the person
 * pressed, without leaving where they are. It follows the finger: dragged down it goes to the height below, and from
 * the lowest it closes (from its header anywhere, from its body once that is scrolled to its start); dragged up past
 * its height it gives a little and comes back; let go, it settles by how far and how fast it was moved, one height
 * at a time, however far or fast. Elanor's `Drawer` (Base UI's), from the bottom, with the look and the parts of a
 * sheet. Contains a `Sheet.Popup`; `open` and `onOpenChange` control it.
 */
export function Root({ detents = ["large"], onOpenChange, ...props }: SheetRootProps) {
	const points = detents.map((detent) => SNAP[detent]);
	const lowest = points[0] ?? 1;
	const [point, setPoint] = useState(lowest);
	/** The height a swipe that would have closed the sheet goes to instead, while Base UI settles the swipe. */
	const instead = useRef<number>(undefined);
	return (
		<LowestContext value={point === lowest}>
			<Drawer.Root
				{...props}
				swipeDirection="down"
				snapPoints={points}
				snapPoint={point}
				snapToSequentialPoints
				onSnapPointChange={(next, details) => {
					if (typeof next !== "number") return;
					// A swipe that was kept from closing the sheet: Base UI puts the sheet back where it was; it goes
					// to the height below instead.
					if (instead.current !== undefined) {
						setPoint(instead.current);
						return;
					}
					// One height at a time: a long or fast swipe does not pass one over.
					const from = points.indexOf(point);
					const to = points.indexOf(next);
					setPoint(
						details.reason === "swipe" && Math.abs(to - from) > 1
							? (points[from + Math.sign(to - from)] ?? next)
							: next,
					);
				}}
				onOpenChange={(open, details) => {
					// Swiped down from a height that is not the lowest: to the height below, not away. Closing takes a
					// swipe from the lowest.
					const below = points[points.indexOf(point) - 1];
					if (!open && details.reason === "swipe" && below !== undefined) {
						details.cancel();
						instead.current = below;
						setPoint(below);
						setTimeout(() => {
							instead.current = undefined;
						});
						return;
					}
					// It opens at its lowest height.
					if (open) setPoint(lowest);
					onOpenChange?.(open, details);
				}}
			/>
		</LowestContext>
	);
}

export interface SheetPopupProps extends DrawerPopupProps {}

/**
 * The sheet itself, with what dims the page behind it: put a `Sheet.Header` and a `Sheet.Body` in it. Needs an
 * accessible name: a `Sheet.Title`, or `aria-label`.
 */
export function Popup({ className, children, ...props }: SheetPopupProps) {
	const lowest = useContext(LowestContext);
	// The two are only there while the sheet is open.
	const [dim, setDim] = useState<HTMLDivElement | null>(null);
	const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
	// The page behind is dimmed the same at every height, and less only as the sheet is dragged out: below its
	// lowest height, by the share of the way out it has gone (`--sheet-leave` on the backdrop). Base UI's own
	// measure of a swipe counts the lowest height as gone already, and would leave the page undimmed there.
	useEffect(() => {
		if (!sheet || !dim) return;
		const follow = (): void => {
			const moved = Number.parseFloat(sheet.style.getPropertyValue("--drawer-swipe-movement-y")) || 0;
			const rest = Number.parseFloat(sheet.style.getPropertyValue("--drawer-snap-point-offset")) || 0;
			const left = sheet.offsetHeight - rest;
			const leave = lowest && left > 0 ? Math.min(Math.max(moved / left, 0), 1) : 0;
			dim.style.setProperty("--sheet-leave", String(leave));
		};
		follow();
		const observer = new MutationObserver(follow);
		observer.observe(sheet, { attributes: true, attributeFilter: ["style"] });
		return () => observer.disconnect();
	}, [sheet, dim, lowest]);
	return (
		<Drawer.Portal>
			<Drawer.Backdrop ref={setDim} className={styles.backdrop} />
			<Drawer.Viewport className={styles.viewport}>
				<Drawer.Popup {...props} ref={setSheet} className={mergeClassName(styles.popup, className)}>
					{children}
				</Drawer.Popup>
			</Drawer.Viewport>
		</Drawer.Portal>
	);
}

export interface SheetHeaderProps extends useRender.ComponentProps<"div"> {}

/**
 * The top of the sheet, which it is dragged by: the grabber, and below it what the header contains, such as a
 * `Sheet.Title` and a `Sheet.Close` at the end.
 */
export function Header({ ref, render, children, ...props }: SheetHeaderProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">(
			{
				className: styles.header,
				children: (
					<>
						<span className={styles.grabber} aria-hidden="true" />
						<div className={styles.bar}>{children}</div>
					</>
				),
			},
			props,
		),
	});
}

export interface SheetTitleProps extends DrawerTitleProps {}

/** The sheet's title, which names it for assistive technology. Renders an `h2`. */
export function Title({ className, ...props }: SheetTitleProps) {
	return <Drawer.Title {...props} className={mergeClassName(styles.title, className)} />;
}

export type SheetCloseProps = DrawerCloseProps;

/** Closes the sheet: a button, or with `render` the element given (an `IconButton`). */
export const Close = Drawer.Close;

export type SheetBodyProps = DrawerContentProps;

/**
 * The sheet's content, which scrolls when it is longer than the sheet, once the sheet is at its full height (below
 * that, a drag on it raises the sheet). A finger scrolls it as a phone's own lists scroll, and at its start a drag
 * down goes on to move the sheet, in the same gesture (`touchScroll`). Text in it can be selected with a mouse.
 */
export function Body({ className, children, ...props }: SheetBodyProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const element = scroller.current;
		if (!element || !content.current) return;
		// The sheet has the gesture while it is dragged, and the content does not scroll below the full height.
		return touchScroll(
			element,
			content.current,
			() => element.closest("[data-swiping]") !== null || element.closest("[data-expanded]") === null,
		);
	}, []);
	return (
		<Drawer.Content {...props} ref={scroller} className={mergeClassName(styles.body, className)}>
			<div ref={content} className={styles.content}>
				{children}
			</div>
		</Drawer.Content>
	);
}
