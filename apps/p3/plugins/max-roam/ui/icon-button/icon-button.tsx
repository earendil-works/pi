// Elanor 0.1.1's IconButton is a bare Base UI button without `hierarchy`, `size` or `density`: this renders Base
// UI's Button itself (as Elanor's does), sets the data attributes, and the module CSS carries the newer Elanor's
// icon-button styling, vendored, with p2 Elanor's additions over it.
import { Button as BaseButton } from "@base-ui/react/button";
import { useLayoutEffect, useRef, useState } from "react";

type ElanorIconButtonProps = BaseButton.Props;

import { mergeClassName } from "../utils/class-names.ts";
import { tokenTime } from "../utils/motion.ts";
import { pressScale } from "../utils/press.ts";
import styles from "./icon-button.module.css";

/** A tap shows as pressed for this long (ms) at least: as long as its feedback takes (Elanor's `transition.feedback`). */
export const pressedAtLeast = (): number => tokenTime("--semantic-transition-feedback-duration", undefined, 150);

export type IconButtonSize = "small" | "medium";
export type IconButtonHierarchy = "primary" | "secondary" | "tertiary" | "quiet";

export interface IconButtonProps extends Omit<ElanorIconButtonProps, "hierarchy" | "density"> {
	/**
	 * `small` is Elanor's icon button: no larger than its icon needs. `medium` has padding around the icon (32px,
	 * Elanor's medium size), for buttons that stand on their own, such as those of a `Composer`.
	 */
	readonly size?: IconButtonSize | undefined;
	/**
	 * `tertiary` is Elanor's icon button: no fill until it is hovered or pressed. `primary` has a fill that stands
	 * out (p2 Elanor's emphasis fill), for the one main action of a view (a composer's send button). `secondary` has a
	 * secondary fill and an edge around it, for a button that lies over content and must cover it (a button
	 * that floats over a scroll area). Use both with size `medium`, which leaves the icon room in the fill. `quiet` is
	 * `tertiary` a step back: its icon as small as a line of text's (16px; the fill keeps its size) and in the
	 * secondary icon colour until the pointer is on it, for actions that go with content without competing with it
	 * (those below a message).
	 */
	readonly hierarchy?: IconButtonHierarchy | undefined;
}

/**
 * Elanor's `IconButton` with a `size` and a `hierarchy`: the padded size and the primary and secondary fills are p2
 * Elanor's, to move into Elanor. Needs an accessible name (`aria-label`). Renders `data-size` and `data-hierarchy`, and
 * `data-pressed` while a finger is on it (a phone's browser does not always show `:active`).
 */
/**
 * A button taken away while a finger had just pressed it, and where it was: one put in its place at once (a send
 * button that turns into a stop button) takes up the press, so the press is seen through to its end.
 */
let handedOver: { at: number; x: number; y: number; scale: number | undefined } | undefined;
/** A button put in the place of a pressed one this soon (ms) after it went takes up the press. */
const HANDOVER = 250;

const centre = (element: Element): { x: number; y: number } => {
	const rect = element.getBoundingClientRect();
	return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};

export function IconButton({
	ref,
	size = "small",
	hierarchy = "tertiary",
	disabled = false,
	type = "button",
	className,
	onPointerDown,
	...props
}: IconButtonProps) {
	const [pressed, setPressed] = useState(false);
	/** How much it grows while pressed (`pressScale`), measured when the press began. */
	const [scale, setScale] = useState<number>();
	const element = useRef<HTMLButtonElement | null>(null);
	const pressing = useRef(false);
	const scaleNow = useRef<number | undefined>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	/** Shows the press for `left` ms more, then lets it settle back. */
	const hold = (left: number): void => {
		setPressed(true);
		pressing.current = true;
		clearTimeout(timer.current);
		// Held until let go (a timer cannot wait forever: an endless one fires at once).
		if (left === Number.POSITIVE_INFINITY) return;
		timer.current = setTimeout(() => {
			setPressed(false);
			pressing.current = false;
		}, left);
	};
	useLayoutEffect(() => {
		const button = element.current;
		// In the place of a button that went while pressed: the press goes on here.
		if (button && handedOver && performance.now() - handedOver.at < HANDOVER) {
			const here = centre(button);
			if (Math.abs(here.x - handedOver.x) < 8 && Math.abs(here.y - handedOver.y) < 8) {
				const grown = handedOver.scale;
				handedOver = undefined;
				// As large as the pressed one was, from its first frame, and settling back from there.
				button.style.transition = "none";
				button.style.transform = grown === undefined ? "" : `scale(${grown})`;
				button.getBoundingClientRect();
				button.style.transition = "";
				button.style.transform = "";
			}
		}
		return () => {
			clearTimeout(timer.current);
			if (button && pressing.current)
				handedOver = { at: performance.now(), scale: scaleNow.current, ...centre(button) };
		};
	}, []);
	return (
		<BaseButton
			{...props}
			type={type}
			disabled={disabled}
			ref={(node: HTMLButtonElement | null) => {
				element.current = node;
				if (typeof ref === "function") ref(node);
				else if (ref) ref.current = node;
			}}
			data-size={size}
			// Elanor's hierarchies; `quiet` is p2 Elanor's, a tertiary one (`data-quiet`).
			data-hierarchy={hierarchy === "quiet" ? "tertiary" : hierarchy}
			data-quiet={hierarchy === "quiet" || undefined}
			data-pressed={pressed || undefined}
			style={pressed && scale !== undefined ? { ...props.style, transform: `scale(${scale})` } : props.style}
			className={mergeClassName(styles.root, className)}
			onPointerDown={(event) => {
				onPointerDown?.(event);
				if (event.pointerType !== "touch") return;
				const down = performance.now();
				// It grows by the press travel at each side: the scale for its fill's width (its `::before`), not its
				// touch target's.
				const button = event.currentTarget;
				const next = button.hasAttribute("data-disabled")
					? undefined
					: pressScale(
							button,
							Number.parseFloat(getComputedStyle(button, "::before").width) || button.offsetWidth,
						);
				scaleNow.current = next;
				setScale(next);
				hold(Number.POSITIVE_INFINITY);
				// Let go anywhere, or taken by the page (a scroll): no longer pressed. A tap is pressed for a moment at
				// least, so what answers a press shows for one too.
				const release = (): void => {
					hold(Math.max(0, pressedAtLeast() - (performance.now() - down)));
					window.removeEventListener("pointerup", release);
					window.removeEventListener("pointercancel", release);
				};
				window.addEventListener("pointerup", release);
				window.addEventListener("pointercancel", release);
			}}
		/>
	);
}
