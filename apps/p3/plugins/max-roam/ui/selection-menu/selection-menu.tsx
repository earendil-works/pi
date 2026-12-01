import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import {
	createContext,
	type ReactElement,
	type ReactNode,
	type RefObject,
	use,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	ContextMenu,
	type ContextMenuPositionerProps,
	type ContextMenuRootActions,
	type ContextMenuRootChangeEventDetails,
	type ContextMenuRootProps,
	type MenuItemProps,
	type MenuPopupProps,
} from "../context-menu/index.ts";
import { changeEventDetails } from "../utils/change-details.ts";
import { mergeClassName } from "../utils/class-names.ts";
import { type AreaSelection, isOnSelection, lastLine, reselect, selectionIn, selectionInAny } from "./selection.ts";
import styles from "./selection-menu.module.css";

/** A place on the page for the popup to open at, as Base UI's positioner takes one. */
type Anchor = { readonly getBoundingClientRect: () => DOMRect };

/**
 * The text the menu or the bar is about: as the reader sees it, in pieces of prose and code (`parts`) and as one
 * (`text`), and as markup (`html`).
 */
export type SelectionMenuSelection = Pick<AreaSelection, "parts" | "text" | "html">;

/**
 * An area's items: for the text selected in it, or (`undefined`) for the area itself, where the menu opened on it
 * without a selection there.
 */
export type SelectionMenuItems = (selection: SelectionMenuSelection | undefined) => ReactNode;

/** What the open menu is about. */
type Opened = {
	/** The area's items, and the selection in it they are for (none: for the area itself). */
	readonly items: SelectionMenuItems;
	readonly selection: SelectionMenuSelection | undefined;
	/** Where the menu key opened it (below the selection); a trigger's opening places it itself. */
	readonly anchor: Anchor | undefined;
	/** What had the focus when it opened. */
	readonly focused: Element | null;
	/** The reader's selection when it opened (wherever it was), kept while the menu is there (`reselect`). */
	readonly kept: Range | null;
};

/** The press of a mouse's secondary button, read before the browser acts on it, with the selection then, and when. */
type Press = { readonly kept: Range | null; readonly onSelection: boolean; readonly at: number };

/**
 * How long (ms) after a press of the secondary button its menu event comes, at most: on a Mac with the press, on
 * Windows with its release.
 */
const PRESS_TO_MENU = 2000;

/**
 * Whether a menu event comes from the keyboard's menu key or assistive technology (VoiceOver's VO+Shift+M), not from
 * a pointer: where the browser makes it a pointer event, by its pointer type (none); in Safari, which does not, by
 * no secondary press just before it.
 */
const fromKeyboard = (event: MouseEvent, press: Press | undefined): boolean =>
	event instanceof PointerEvent ? event.pointerType === "" : !press || event.timeStamp - press.at > PRESS_TO_MENU;

/** Whether the focus is in a field (an input, a text area, an editable element): its own menu is the one there. */
const focusInField = (): boolean => {
	const active = document.activeElement;
	return active instanceof HTMLElement && (active.isContentEditable || active.matches("input, textarea, select"));
};

type RootContextValue = {
	/** The areas (`SelectionMenu.Trigger`), each with its items, while it is on the page. */
	readonly areas: Map<Element, RefObject<SelectionMenuItems>>;
	/** The menu is off: its areas are plain (a touch screen's). */
	readonly disabled: boolean;
	/** An area's trigger is about to open the menu on it, for `event`. */
	readonly opening: (area: Element, event: MouseEvent) => void;
	/** What an item does once the menu has gone (`Item`'s `afterClose`). */
	readonly afterClose: RefObject<(() => void) | null>;
	/** Closes the menu (an item whose action took a moment, done). */
	readonly close: () => void;
};

const RootContext = /* @__PURE__ */ createContext<RootContextValue | undefined>(undefined);
/** What the menu opened about last (`null`: not yet); it stays while the popup closes. */
const Shown = /* @__PURE__ */ createContext<Opened | null | undefined>(undefined);

function required<T>(value: T | undefined, part: string): T {
	if (value === undefined) throw new Error(`SelectionMenu.${part} must be inside SelectionMenu.Root.`);
	return value;
}

const point = (x: number, y: number): Anchor => ({
	getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }),
});

/** The selected text an area's selection gives (`selectionIn`). */
const selected = ({ parts, text, html }: AreaSelection): SelectionMenuSelection => ({ parts, text, html });

/** A copy of the selection's range, where there is one. */
const selectedRange = (selection: Selection | null): Range | null =>
	selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null;

/** Whether the focus is where the menu leaves it (in it, or nowhere), not where one of its items gave it. */
const focusIsTheMenus = (): boolean => {
	const active = document.activeElement;
	return active === null || active === document.body || active.closest('[role="menu"]') !== null;
};

export interface SelectionMenuRootProps extends Omit<ContextMenuRootProps, "children" | "defaultOpen"> {
	/**
	 * Confirms or declines the openings `onOpenChange` reports (and the closings): the menu opens only on something,
	 * a right click or the menu key on an area, so `open` alone, with nothing to show, opens nothing.
	 */
	readonly open?: boolean | undefined;
	/**
	 * The areas (`SelectionMenu.Trigger`, anywhere inside), the menu (`SelectionMenu.Portal`) and, for a touch screen
	 * (`disabled`), `SelectionMenu.Bar`.
	 */
	readonly children?: ReactNode;
}

/**
 * A context menu for the areas inside it (`SelectionMenu.Trigger`), each with its own items: for the text selected in
 * it, where a right click is on that selection, and for the area itself otherwise. Base UI's context menu: it opens
 * at the pointer and takes every right click in an area, in place of the browser's menu. The keyboard's menu key
 * (Shift+F10) opens it too where the focus is outside the areas (a scroll area around them) and the selection is in
 * one, below the selection's last line. `disabled` for a touch screen: the areas are plain, and the system's menu is
 * the one at a long press (`SelectionMenu.Bar` offers the actions there). Renders no element. Its open state is Base
 * UI's, controlled (`open`, `onOpenChange`) or not; `onOpenChange` hears Base UI's openings and closings, and the
 * menu key's (`trigger-press`, as a trigger's), with their event details.
 */
export function Root({
	children,
	disabled = false,
	open: openProp,
	onOpenChange,
	actionsRef,
	onOpenChangeComplete,
	...props
}: SelectionMenuRootProps) {
	const [ownOpen, setOwnOpen] = useState(false);
	const [shown, setShown] = useState<Opened | null>(null);
	// Open only on something to show.
	const open = (openProp ?? ownOpen) && shown !== null;
	const [areas] = useState(() => new Map<Element, RefObject<SelectionMenuItems>>());
	const afterClose = useRef<(() => void) | null>(null);
	// Base UI's actions, the app's too (`actionsRef`), and an item's (`close`).
	const actions = useRef<ContextMenuRootActions>(null);
	useImperativeHandle(
		actionsRef,
		() => ({ close: () => actions.current?.close(), unmount: () => actions.current?.unmount() }),
		[],
	);
	// The menu is on the page, open or closing, and what had the focus when it came; the last right press.
	const there = useRef(false);
	const focusedBefore = useRef<Element | null>(null);
	const lastPress = useRef<Press | undefined>(undefined);
	const kept = useRef<Range | null>(null);
	const show = useCallback((opened: Omit<Opened, "focused">) => {
		// Opened again while it was there, the focus it gives back is still what had it before.
		if (!there.current) focusedBefore.current = document.activeElement;
		kept.current = opened.kept;
		setShown({ ...opened, focused: focusedBefore.current });
	}, []);
	// Every change of the open state, Base UI's and the menu key's: the app hears it first, and may cancel it.
	const onOpenChangeRef = useRef(onOpenChange);
	useLayoutEffect(() => {
		onOpenChangeRef.current = onOpenChange;
	});
	const changeOpen = useCallback((next: boolean, details: ContextMenuRootChangeEventDetails) => {
		onOpenChangeRef.current?.(next, details);
		if (!details.isCanceled) setOwnOpen(next);
	}, []);
	// There from the moment it opens, as drawn (an opening the owner of `open` declined is none), until it has gone.
	useLayoutEffect(() => {
		if (open) there.current = true;
	}, [open]);
	const opening = useCallback(
		(area: Element, event: MouseEvent) => {
			const items = areas.get(area)?.current;
			const selection = document.getSelection();
			if (!items || !selection) return;
			// A right click: the selection as it was at its press, put back. On a Mac the browser selects the word under
			// the pointer before the menu opens, where the press was beside the selection (or where the selection was
			// dropped meanwhile: WebKit's, as the menu took the focus). The menu key, a long press: the selection as it
			// is.
			const last = lastPress.current;
			const press = fromKeyboard(event, last) ? undefined : last;
			lastPress.current = undefined;
			if (press?.kept) reselect(press.kept);
			else if (press && !selection.isCollapsed) selection.removeAllRanges();
			const onSelection = press ? press.onSelection : !selection.isCollapsed;
			const found = onSelection ? selectionIn(area, selection) : undefined;
			show({
				items,
				selection: found && selected(found),
				anchor: undefined,
				kept: found ? selectedRange(selection) : (press?.kept ?? selectedRange(selection)),
			});
		},
		[areas, show],
	);
	useEffect(() => {
		if (disabled) return;
		const press = (event: PointerEvent): void => {
			if (event.pointerType !== "mouse" || !(event.button === 2 || event.ctrlKey)) {
				lastPress.current = undefined;
				return;
			}
			const selection = document.getSelection();
			lastPress.current = {
				kept: selectedRange(selection),
				onSelection: selection !== null && isOnSelection(selection, event.clientX, event.clientY),
				at: event.timeStamp,
			};
		};
		// The menu key where the focus is outside the areas: an area's trigger takes the event where it is in one. Not
		// in a field, whose own menu (Paste) is the one there.
		const menuKey = (event: MouseEvent): void => {
			const selection = document.getSelection();
			if (event.defaultPrevented || !selection || !fromKeyboard(event, lastPress.current) || focusInField()) return;
			const found = selectionInAny(areas.keys(), selection);
			const items = found && areas.get(found.area)?.current;
			const end = found && lastLine(found.range);
			if (!found || !items || !end) return;
			event.preventDefault();
			show({
				items,
				selection: selected(found),
				anchor: point(end.left, end.bottom),
				kept: selectedRange(selection),
			});
			// As a trigger's opening, so an owner of the open state hears it as one. Base UI's own details have this
			// method for a closing; an opening has nothing to keep mounted.
			changeOpen(true, changeEventDetails("trigger-press", event, found.area, { preventUnmountOnClose: () => {} }));
		};
		// While the menu is there the reader's selection stays, as with the browser's own menu: WebKit drops it when
		// the menu takes the focus, and again as the focus moves through its items (taken back as the focus arrives,
		// before anything is drawn), or at a press on the backdrop. Not once an item gave the focus elsewhere (Quote,
		// to the composer).
		const keep = (): void => {
			if (there.current && kept.current && focusIsTheMenus()) reselect(kept.current);
		};
		window.addEventListener("pointerdown", press, true);
		document.addEventListener("contextmenu", menuKey);
		document.addEventListener("selectionchange", keep);
		document.addEventListener("focusin", keep, true);
		return () => {
			window.removeEventListener("pointerdown", press, true);
			document.removeEventListener("contextmenu", menuKey);
			document.removeEventListener("selectionchange", keep);
			document.removeEventListener("focusin", keep, true);
		};
	}, [areas, changeOpen, disabled, show]);
	const context = useMemo<RootContextValue>(
		() => ({ areas, disabled, opening, afterClose, close: () => actions.current?.close() }),
		[areas, disabled, opening],
	);
	return (
		<RootContext value={context}>
			<Shown value={shown}>
				<ContextMenu.Root
					{...props}
					disabled={disabled}
					open={open}
					onOpenChange={changeOpen}
					actionsRef={actions}
					onOpenChangeComplete={(next) => {
						if (!next) {
							there.current = false;
							// Gone, it has nothing to show until something opens it again.
							setShown(null);
							const after = afterClose.current;
							afterClose.current = null;
							after?.();
						}
						onOpenChangeComplete?.(next);
					}}
				>
					{children}
				</ContextMenu.Root>
			</Shown>
		</RootContext>
	);
}

export interface SelectionMenuTriggerProps extends Omit<BaseContextMenu.Trigger.Props, "children" | "render"> {
	/** The area's items: for the text selected in it, or (`undefined`) for the area itself. */
	readonly items: SelectionMenuItems;
	/** The element to be the area, in place of a `<div>`. */
	readonly render?: ReactElement<Record<string, unknown>> | undefined;
	readonly children?: ReactNode;
}

/**
 * An area the menu is for, such as a message, with its items (`items`). Base UI's `ContextMenu.Trigger` (not
 * Elanor's, which makes its text unselectable on a touch screen): it takes the right clicks in it. Not its long
 * press: on a device with a touch screen and a pointer, a long press goes on selecting text, with the system's own
 * menu. Renders a `<div>`; use `render` to make an existing element the area. Plain where the menu is `disabled`.
 */
export function Trigger({
	ref,
	render,
	items,
	onContextMenu,
	onTouchStart,
	style,
	...props
}: SelectionMenuTriggerProps) {
	const root = required(use(RootContext), "Trigger");
	const itemsRef = useRef(items);
	useLayoutEffect(() => {
		itemsRef.current = items;
	});
	// The area's element, registered while it is the one: a caller's ref given anew at each render (an inline
	// function) only sets the same element again, which registers nothing again.
	const [area, setArea] = useState<HTMLDivElement | null>(null);
	useLayoutEffect(() => {
		if (!area) return;
		root.areas.set(area, itemsRef);
		return () => {
			root.areas.delete(area);
		};
	}, [area, root.areas]);
	// The area's element with the caller's props and refs (Base UI's `useRender` merges them, cleanups included); the
	// menu's trigger renders it, with what it adds.
	const element = useRender<Record<string, unknown>, HTMLDivElement>({
		defaultTagName: "div",
		render,
		ref: ref === undefined ? setArea : [ref, setArea],
		props: root.disabled ? { ...props, style } : props,
	});
	if (root.disabled) return element;
	return (
		<BaseContextMenu.Trigger
			render={element}
			onContextMenu={(event) => {
				root.opening(event.currentTarget, event.nativeEvent);
				onContextMenu?.(event);
			}}
			onTouchStart={(event) => {
				event.preventBaseUIHandler();
				onTouchStart?.(event);
			}}
			// Base UI's, for the long press it opens on: it is not this one's.
			style={{ WebkitTouchCallout: "default", ...style }}
		/>
	);
}

export type SelectionMenuPositionerProps = Omit<ContextMenuPositionerProps, "anchor">;

/** Elanor's `ContextMenu.Positioner`: at the pointer, or below the selection where the menu key opened the menu. */
export function Positioner(props: SelectionMenuPositionerProps) {
	const shown = required(use(Shown), "Positioner");
	return <ContextMenu.Positioner {...props} anchor={shown?.anchor} />;
}

export interface SelectionMenuPopupProps extends Omit<MenuPopupProps, "children"> {}

/** Elanor's `ContextMenu.Popup`, on the surface of p2 Elanor's popups, with the items of the area it opened on. */
export function Popup({ className, finalFocus, ...props }: SelectionMenuPopupProps) {
	const shown = required(use(Shown), "Popup");
	return (
		<ContextMenu.Popup
			{...props}
			// Closed, the focus goes back to what had it, and the reader's selection with it (which WebKit drops as the
			// focus moves), unless an item gave the focus elsewhere. Base UI's would go to the first control inside what
			// had it where that is no stop of the Tab key (a scroll area's viewport that does not scroll): a code
			// block's copy button.
			finalFocus={
				finalFocus ??
				(() => {
					if (!shown || !focusIsTheMenus()) return false;
					if (shown.focused instanceof HTMLElement && shown.focused.isConnected)
						shown.focused.focus({ preventScroll: true });
					if (shown.kept) reselect(shown.kept);
					return false;
				})
			}
			className={mergeClassName(styles.popup, className)}
		>
			{shown?.items(shown.selection)}
		</ContextMenu.Popup>
	);
}

type ItemClickEvent = Parameters<NonNullable<MenuItemProps["onClick"]>>[0];

export interface SelectionMenuItemProps extends Omit<MenuItemProps, "onClick"> {
	/**
	 * What the item does. Where it returns a promise (an action that takes a moment: copying), the menu stays open
	 * until the promise settles: it closes once it resolves, and stays where it rejects, for the item to say so and be
	 * tried again (the promise's rejection is the caller's to show). Otherwise the menu closes at the click, as Base
	 * UI's.
	 */
	readonly onClick?: ((event: ItemClickEvent) => unknown) | undefined;
	/**
	 * What the item does once the menu has gone, where it gives the focus elsewhere (the composer): the open menu
	 * keeps the focus in itself, and takes it back.
	 */
	readonly afterClose?: (() => void) | undefined;
}

/** Elanor's `ContextMenu.Item`, with the highlights of an item on the popup's surface. */
export function Item({ className, afterClose, onClick, ...props }: SelectionMenuItemProps) {
	const root = required(use(RootContext), "Item");
	const closing = (): void => {
		if (afterClose) root.afterClose.current = afterClose;
	};
	return (
		<ContextMenu.Item
			{...props}
			onClick={(event) => {
				const done = onClick?.(event);
				if (!(done instanceof Promise)) {
					closing();
					return;
				}
				// Base UI's click handler would close the menu now (its `closeOnClick`).
				event.preventBaseUIHandler();
				done.then(
					() => {
						closing();
						root.close();
					},
					// Failed: the menu stays, and the item says so (the caller's).
					() => {},
				);
			}}
			className={mergeClassName(styles.item, className)}
		/>
	);
}

/**
 * How long (ms) a selection holds still before the bar shows. Not an animation: the time a selection takes to be
 * finished. While it is made or its handles are dragged it changes many times a second, and a bar that came and went
 * at each change would be in the way; the system's own menu waits too.
 */
const SETTLED = 400;

/** How long (ms) after a press on the bar ends its click comes, if it comes: a tap's click follows its end at once. */
const CLICK_AFTER = 300;

export interface SelectionMenuBarProps extends Omit<useRender.ComponentProps<"div">, "children"> {
	/** Its actions (buttons), given the selected text. */
	readonly children: (selection: SelectionMenuSelection) => ReactNode;
}

/**
 * Actions for the selected text in a small bar, for a touch screen, where a long press selects and the system shows
 * its own menu by the selection, which a page cannot add to. Show it only where there is no pointer to right-click
 * with (a `SelectionMenu.Root` that is `disabled`, whose areas are plain), and place it where it does not move: docked
 * over the lower edge of what shows the areas. Not by the selection: the system decides on which side of the
 * selection its menu goes, and a page cannot tell. It shows once the selection has held still for a moment, only for
 * one inside a `SelectionMenu.Trigger`, and goes when the selection changes or goes, and when one of its actions is
 * pressed. Its actions are buttons, each a finger's target (48px) at least, past the bar's edge. A press on it leaves
 * the selection and the focus as they are: its action runs on the click. Always rendered; renders `data-shown` while
 * it shows (hidden, it takes neither presses nor focus).
 */
export function Bar({ ref, render, children, ...props }: SelectionMenuBarProps) {
	const { areas } = required(use(RootContext), "Bar");
	const [shown, setShown] = useState(false);
	// What the bar showed last: it stays while the bar fades out.
	const [selection, setSelection] = useState<SelectionMenuSelection | null>(null);
	// A finger is on the bar: the selection may change under the press (iOS takes a tap elsewhere for the end of it),
	// and the bar stays for the click.
	const pressing = useRef(false);
	// Shows the bar for the selection as it is now, or hides it.
	const check = useRef(() => {});
	// After a press that ended without its click (the finger slid off): the check, once no click can come any more.
	const unclicked = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => {
		let settling: ReturnType<typeof setTimeout> | undefined;
		check.current = () => {
			const current = document.getSelection();
			const found = current && selectionInAny(areas.keys(), current);
			if (found) setSelection(selected(found));
			setShown(Boolean(found));
		};
		const changed = (): void => {
			if (pressing.current) return;
			clearTimeout(settling);
			setShown(false);
			settling = setTimeout(() => check.current(), SETTLED);
		};
		// Any press ends the one on the bar; one on the bar starts it again (its own handler comes after this one).
		const pressed = (): void => {
			pressing.current = false;
		};
		document.addEventListener("selectionchange", changed);
		window.addEventListener("pointerdown", pressed, true);
		return () => {
			clearTimeout(settling);
			clearTimeout(unclicked.current);
			document.removeEventListener("selectionchange", changed);
			window.removeEventListener("pointerdown", pressed, true);
		};
	}, [areas]);
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		state: { shown },
		props: mergeProps<"div">(
			{
				className: styles.bar,
				children: selection && children(selection),
				onPointerDown: (event) => {
					// As the composer's buttons do (`keepFocus`): the click still comes, with the selection and the
					// focus as they were.
					event.preventDefault();
					pressing.current = true;
				},
				onMouseDown: (event) => event.preventDefault(),
				// A press that did not become a click (scrolled away, slid off): the bar offers what is selected now, if
				// anything, not what was selected when it began.
				onPointerCancel: () => {
					pressing.current = false;
					check.current();
				},
				onPointerUp: () => {
					clearTimeout(unclicked.current);
					unclicked.current = setTimeout(() => {
						if (!pressing.current) return;
						pressing.current = false;
						check.current();
					}, CLICK_AFTER);
				},
				onClick: () => {
					// After the action's own handler: what it did is done.
					clearTimeout(unclicked.current);
					pressing.current = false;
					setShown(false);
				},
			},
			props,
		),
	});
}

/**
 * Copies text as the browser's Copy does: as plain text and, given `html`, as markup, which a rich text editor keeps
 * (lists, headings, code). Plain text alone where the browser has no `ClipboardItem`, or would not take the markup.
 * Rejects where the clipboard took nothing (it needs a secure page, and the reader's permission in some browsers).
 */
export async function copy({
	text,
	html,
}: {
	readonly text: string;
	readonly html?: string | undefined;
}): Promise<void> {
	if (html !== undefined && typeof ClipboardItem !== "undefined") {
		try {
			await navigator.clipboard.write([
				new ClipboardItem({
					"text/plain": new Blob([text], { type: "text/plain" }),
					"text/html": new Blob([html], { type: "text/html" }),
				}),
			]);
			return;
		} catch {
			// Plain text alone, below.
		}
	}
	try {
		await navigator.clipboard.writeText(text);
	} catch (error) {
		throw new Error("The clipboard did not take the text", { cause: error });
	}
}
