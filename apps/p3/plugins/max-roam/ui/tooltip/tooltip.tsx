import { Tooltip } from "@base-ui/react/tooltip";
import { createContext, useContext, useRef, useState } from "react";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./tooltip.module.css";

/** Opens the tooltip for the trigger (by its ID) that a finger pressed. */
const Press = /* @__PURE__ */ createContext<((triggerId: string) => void) | undefined>(undefined);

export type TooltipRootProps = Tooltip.Root.Props;

/**
 * A short explanation of an element, shown beside it while the pointer is on it or the keyboard's focus is. A touch
 * screen has neither a pointer resting nor a focus: there a tap on the element opens the tooltip and a tap elsewhere
 * closes it. Contains a `Tooltip.Trigger` and, in a `Tooltip.Portal`, a `Tooltip.Positioner` with a `Tooltip.Popup`.
 * For what a control does or a figure means; never for something a person needs in order to go on.
 */
export function Root({ open, defaultOpen = false, onOpenChange, triggerId, ...props }: TooltipRootProps) {
	// The open state is held here, so a tap can open the tooltip; Base UI opens and closes it for the pointer and the
	// focus. It needs to know which trigger a tap opened it for, or it takes a tap on that trigger for one outside.
	const [ownOpen, setOwnOpen] = useState(defaultOpen);
	const [pressed, setPressed] = useState<string | null>(null);
	/** Opened by a tap: it stays until a tap elsewhere, whatever mouse events the browser makes of the tap. */
	const tapped = useRef(false);
	return (
		<Press
			value={(id) => {
				setPressed(id);
				tapped.current = true;
				// After the tap is over: opened during it, the tooltip would take the same tap for one outside itself
				// and close again.
				setTimeout(() => setOwnOpen(true));
			}}
		>
			<Tooltip.Root
				{...props}
				open={open ?? ownOpen}
				triggerId={triggerId ?? pressed}
				onOpenChange={(next, details) => {
					// A tap ends with a pointer "leaving" in some browsers, which is no reason to close what it opened.
					if (!next && tapped.current && details.reason === "trigger-hover") return;
					if (!next) tapped.current = false;
					setOwnOpen(next);
					// Opened by the pointer or the focus: Base UI names the trigger.
					if (next && details.trigger?.id) setPressed(details.trigger.id);
					onOpenChange?.(next, details);
				}}
			/>
		</Press>
	);
}

export type TooltipTriggerProps = Tooltip.Trigger.Props;

/**
 * The element the tooltip explains. A `button` by default; `render` makes it the element itself (a figure, an icon),
 * which then needs `tabIndex={0}` to be reached with the keyboard. A click does not close the tooltip; a tap opens
 * it.
 */
export function Trigger({ closeOnClick = false, onPointerDown, onClick, ...props }: TooltipTriggerProps) {
	const press = useContext(Press);
	/** What pressed last: a click itself does not say so in every browser. */
	const pointer = useRef<string>(undefined);
	return (
		<Tooltip.Trigger
			{...props}
			closeOnClick={closeOnClick}
			onPointerDown={(event) => {
				pointer.current = event.pointerType;
				onPointerDown?.(event);
			}}
			onClick={(event) => {
				onClick?.(event);
				// A mouse has opened the tooltip by being there.
				if (pointer.current !== "mouse" && event.currentTarget.id) press?.(event.currentTarget.id);
			}}
		/>
	);
}

export const Portal = Tooltip.Portal;

/** The space between a trigger and its tooltip, in pixels: `semantic.dimension.space.gap.x-small`. */
const OFFSET = 4;

export type TooltipPositionerProps = Tooltip.Positioner.Props;

/** Places the popup: above the trigger unless there is no room, a little away from it. */
export function Positioner({ sideOffset = OFFSET, ...props }: TooltipPositionerProps) {
	return <Tooltip.Positioner {...props} sideOffset={sideOffset} />;
}

export type TooltipPopupProps = Tooltip.Popup.Props;

/** The tooltip's text, on a surface with a border, as p2 Elanor's other popups. */
export function Popup({ className, ...props }: TooltipPopupProps) {
	return <Tooltip.Popup {...props} className={mergeClassName(styles.popup, className)} />;
}
