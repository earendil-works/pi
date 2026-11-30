import { createContext, type RefObject, use, useMemo, useRef } from "react";
import {
	ContextMenu,
	type ContextMenuRootProps,
	type ContextMenuTriggerProps,
	type MenuItemProps,
	type MenuPopupProps,
} from "../context-menu/index.ts";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./send-menu.module.css";

type SendMenuContextValue = {
	/** The trigger's element (the send button), while it is on the page. */
	readonly trigger: RefObject<HTMLElement | null>;
	/** The menu is open. */
	readonly open: RefObject<boolean>;
	/** What had the focus when the menu opened: it gets it back when the menu closes. */
	readonly focused: RefObject<Element | null>;
};

const SendMenuContext = /* @__PURE__ */ createContext<SendMenuContextValue | undefined>(undefined);

function useSendMenu(part: string): SendMenuContextValue {
	const context = use(SendMenuContext);
	if (!context) throw new Error(`Composer.${part} must be inside Composer.SendMenu.`);
	return context;
}

/** The gap (px) between the trigger's fill and the menu: as between a button and the menu it opens. */
const OFFSET = 4;

/**
 * Where the trigger is drawn: its fill, where it draws one on its `::before` (an `IconButton`, whose box reaches past
 * its fill on a touch screen), else its box. From the box's centre, which a press's growth (a scale) leaves in place.
 */
function fillOf(element: HTMLElement | null): DOMRect {
	if (!element) return new DOMRect();
	const box = element.getBoundingClientRect();
	const fill = getComputedStyle(element, "::before");
	const width = Number.parseFloat(fill.width);
	const height = Number.parseFloat(fill.height);
	if (fill.content === "none" || !(width > 0) || !(height > 0)) return box;
	return DOMRect.fromRect({
		x: box.left + (box.width - width) / 2,
		y: box.top + (box.height - height) / 2,
		width,
		height,
	});
}

export interface ComposerSendMenuProps extends ContextMenuRootProps {}

/**
 * A menu of the ways to send, for the send button: Elanor's `ContextMenu`, opened by a right click on the button (a
 * long press on a touch screen), not at the pointer but just above the button. Holds the button
 * (`Composer.SendMenuTrigger`) and the menu (`Composer.SendMenuPopup`); while the button is something else (Stop), it
 * may hold that button instead of the trigger, and the menu closing stays. `disabled` while there is nothing to send:
 * no menu. Renders no element; its open state is Base UI's, controlled (`open`, `onOpenChange`) or not.
 */
export function SendMenu({ onOpenChange, ...props }: ComposerSendMenuProps) {
	const trigger = useRef<HTMLElement | null>(null);
	const open = useRef(false);
	const focused = useRef<Element | null>(null);
	const context = useMemo(() => ({ trigger, open, focused }), []);
	return (
		<SendMenuContext value={context}>
			<ContextMenu.Root
				{...props}
				onOpenChange={(next, details) => {
					onOpenChange?.(next, details);
					if (details.isCanceled) return;
					if (next && !open.current) focused.current = document.activeElement;
					open.current = next;
				}}
			/>
		</SendMenuContext>
	);
}

export interface ComposerSendMenuTriggerProps extends ContextMenuTriggerProps {}

/**
 * The send button with the menu: Elanor's `ContextMenu.Trigger`, given the button as `render` (an `IconButton` of
 * type `submit`). Its click sends, except the click that ends a long press which opened the menu: the menu is open
 * then, and the click does nothing.
 */
export function SendMenuTrigger({ ref, onClick, ...props }: ComposerSendMenuTriggerProps) {
	const { trigger, open } = useSendMenu("SendMenuTrigger");
	return (
		<ContextMenu.Trigger
			{...props}
			ref={(node: HTMLDivElement | null) => {
				trigger.current = node;
				if (typeof ref === "function") return ref(node);
				if (ref) ref.current = node;
			}}
			onClick={(event) => {
				if (open.current) {
					event.preventDefault();
					return;
				}
				onClick?.(event);
			}}
		/>
	);
}

export interface ComposerSendMenuPopupProps extends MenuPopupProps {}

/**
 * The menu (Elanor's `ContextMenu.Popup`, in its portal): just above the send button's fill, its end on the fill's end,
 * following the button (not its growth under a finger), as wide as its items, in secondary text, on the surface of p2
 * Elanor's popups. Closed, it gives the focus back to what had it when it opened (the text), unless an item gave it
 * elsewhere or `finalFocus` says otherwise. Holds `Composer.SendMenuItem`s.
 */
export function SendMenuPopup({ className, finalFocus, ...props }: ComposerSendMenuPopupProps) {
	const { trigger, focused } = useSendMenu("SendMenuPopup");
	// Where the button was last: a menu closing as the button goes (Stop comes in its place) stays where it was.
	const last = useRef<DOMRect>(new DOMRect());
	const anchor = useMemo(
		() => ({
			getBoundingClientRect: () => {
				if (trigger.current?.isConnected) last.current = fillOf(trigger.current);
				return last.current;
			},
			// The button itself, so the menu follows it when the page moves (a phone's keyboard going as the menu takes
			// the focus from the text).
			get contextElement() {
				return trigger.current?.isConnected ? trigger.current : undefined;
			},
		}),
		[trigger],
	);
	return (
		<ContextMenu.Portal>
			<ContextMenu.Positioner anchor={anchor} side="top" align="end" sideOffset={OFFSET}>
				<ContextMenu.Popup
					{...props}
					finalFocus={
						finalFocus ??
						(() => {
							const active = document.activeElement;
							const before = focused.current;
							focused.current = null;
							// Where an item gave the focus, it stays.
							if (active && active !== document.body && !active.closest('[role="menu"]')) return false;
							if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
							return false;
						})
					}
					className={mergeClassName(styles.popup, className)}
				/>
			</ContextMenu.Positioner>
		</ContextMenu.Portal>
	);
}

export interface ComposerSendMenuItemProps extends MenuItemProps {}

/**
 * One way to send: Elanor's `ContextMenu.Item`, its name (the children) at the start and its keys at the end
 * (`endAdornment`: a `KeyboardShortcut`, none on a touch screen). Its click sends that way.
 */
export function SendMenuItem({ className, ...props }: ComposerSendMenuItemProps) {
	return <ContextMenu.Item {...props} className={mergeClassName(styles.item, className)} />;
}
