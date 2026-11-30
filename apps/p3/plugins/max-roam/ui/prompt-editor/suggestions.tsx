// Suggestions at the caret of a prompt editor, worked from its text: `Root` (the logic: what shows, the keys, the
// picks), `Positioner` (at the trigger, above its line), `Popup` (Elanor's popover surface), `List`, `Item`, `Empty`.

import { mergeProps } from "@base-ui/react/merge-props";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { useRender } from "@base-ui/react/use-render";
import { Popover } from "@earendil-works/elanor-react";
import {
	type ComponentProps,
	createContext,
	type ReactNode,
	use,
	useEffectEvent,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

// elanor-react 0.1.1 does not export `PopoverPopupProps`; the part's props, from the part.
type PopoverPopupProps = ComponentProps<typeof Popover.Popup>;

import { mergeClassName } from "../utils/class-names.ts";
import { PortalHome } from "../utils/portal-home.ts";
import type { SuggestionMatch } from "./match.ts";
import { usePromptEditor } from "./prompt-editor.tsx";
import styles from "./suggestions.module.css";

/** What was found for a match: the items, and the match they answer (a query typed on since is answered later). */
export type SuggestionResults<I> = { readonly match: SuggestionMatch; readonly items: readonly I[] };

type SuggestionsContextValue = {
	readonly count: number;
	readonly activeIndex: number;
	/** The items answer an earlier query: they show until the answer comes, and cannot be picked. */
	readonly stale: boolean;
	readonly listId: string;
	readonly optionId: (index: number) => string;
	readonly pick: (index: number) => void;
	readonly highlight: (index: number) => void;
	readonly anchor: BasePopover.Positioner.Props["anchor"];
};

/** How long (ms) Enter or Tab pressed on the answer to an earlier query waits for the answer to the query typed now. */
const PICK_WAIT = 1000;

const SuggestionsContext = createContext<SuggestionsContextValue | null>(null);

function useSuggestions(part: string): SuggestionsContextValue {
	const context = use(SuggestionsContext);
	if (!context) throw new Error(`${part} must be inside PromptEditor.Suggestions.Root.`);
	return context;
}

/**
 * Scrolls the list just enough that `option` is in view: the nearest box around it that scrolls (the popup), and
 * nothing beyond. `scrollIntoView` scrolls every box around it as well, the page and whatever a view is in, also for a
 * list held open far down a scrolled view.
 */
function showInList(option: HTMLElement | null): void {
	for (let box = option?.parentElement; option && box && box !== document.body; box = box.parentElement) {
		const overflow = getComputedStyle(box).overflowY;
		if (box.scrollHeight <= box.clientHeight || (overflow !== "auto" && overflow !== "scroll")) continue;
		const top = option.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
		const bottom = top + option.offsetHeight;
		if (top < box.scrollTop) box.scrollTop = top;
		else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
		return;
	}
}

export interface SuggestionsRootProps<I> {
	/** The trigger being typed now (`PromptEditor.useSuggestionMatch`). */
	readonly match: SuggestionMatch | null;
	/** What the app found, and for which match. Results of the same trigger show while a newer query is answered. */
	readonly results: SuggestionResults<I> | undefined;
	/** An item was chosen: the app puts it in place of the match's range (a chip, or text), by the editor's `actionsRef`. */
	readonly onItemPick: (item: I, match: SuggestionMatch) => void;
	/** `PromptEditor.Suggestions.Positioner`, with the popup and its list in it. */
	readonly children: ReactNode;
	/**
	 * Whether Escape and a press outside close the list (default). Not for a picture of an open list (a spec's
	 * example), which stays open whatever is pressed, without being drawn anew for it.
	 */
	readonly dismissible?: boolean | undefined;
}

/**
 * Suggestions while a trigger is typed (`@` for files, `/` for commands), in the editor's `PromptEditor.Root`: open
 * while the trigger is typed and something was found for it, closed by Escape (or a press outside the editor and the
 * list) until another trigger is typed. The focus stays in the text: arrows move through the list, Enter or Tab picks.
 * Meanwhile the editor says which list it controls and which option is active.
 */
export function Root<I>({ match, results, onItemPick, children, dismissible = true }: SuggestionsRootProps<I>) {
	const { editor, setPopup } = usePromptEditor("PromptEditor.Suggestions.Root");
	// A match is the trigger at its place: one closed with Escape stays closed while it is typed on.
	const at = match ? `${match.character}@${match.range.start}` : null;
	const [dismissed, setDismissed] = useState<string | null>(null);
	const shown =
		match && results?.match.character === match.character && results.match.range.start === match.range.start
			? results
			: undefined;
	const items = shown?.items ?? [];
	const stale = shown !== undefined && match !== null && shown.match.query !== match.query;
	// The list stands at the trigger in the editor's text: without the editor in the page, no list.
	const element = editor.element();
	const open = shown !== undefined && at !== dismissed && element !== null && (items.length > 0 || !stale);
	// The query typed now, at its trigger's place.
	const typed = match ? `${at}:${match.query}` : null;

	// The highlighted item, of the items it was highlighted in; other items start at the first.
	const [highlighted, setHighlighted] = useState<{ readonly items: readonly I[]; readonly index: number }>();
	const activeIndex = items.length === 0 ? -1 : highlighted?.items === items ? highlighted.index : 0;

	const listId = useId();
	const optionId = (index: number) => `${listId}-${index}`;

	const pick = (index: number) => {
		const item = items[index];
		if (match && item !== undefined && !stale) onItemPick(item, match);
	};

	// Enter or Tab pressed while the items answer an earlier query: the active item of this query's answer is picked
	// when it comes, soon enough (`PICK_WAIT`). A press after that goes through, as if the list were not there: an
	// answer that does not come (no connection) does not hold up the key.
	const [waiting, setWaiting] = useState<{ readonly typed: string; readonly since: number }>();
	const pickWaited = useEffectEvent(() => pick(activeIndex));
	useLayoutEffect(() => {
		if (!waiting || (stale && waiting.typed === typed)) return;
		setWaiting(undefined);
		if (waiting.typed !== typed) return;
		if (performance.now() - waiting.since <= PICK_WAIT) pickWaited();
	}, [waiting, stale, typed]);

	const handleKey = useEffectEvent((event: KeyboardEvent): boolean => {
		if (event.altKey || event.ctrlKey || event.metaKey) return false;
		const move = (by: number) => {
			if (items.length > 0) setHighlighted({ items, index: (activeIndex + by + items.length) % items.length });
			return true;
		};
		if (event.key === "ArrowDown") return move(1);
		if (event.key === "ArrowUp") return move(-1);
		if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
			if (stale && typed !== null) {
				if (waiting?.typed === typed) return performance.now() - waiting.since <= PICK_WAIT;
				setWaiting({ typed, since: performance.now() });
				return true;
			}
			pick(activeIndex);
			return activeIndex >= 0;
		}
		if (event.key === "Escape" && dismissible) {
			setDismissed(at);
			return true;
		}
		return false;
	});

	useLayoutEffect(() => {
		if (!open) return;
		editor.setKeyHandler(handleKey);
		return () => editor.setKeyHandler(undefined);
	}, [editor, open]);

	// While the list is open, the editor says which list it controls and which option is active, for screen readers.
	const active = open && activeIndex >= 0 ? optionId(activeIndex) : undefined;
	useLayoutEffect(() => {
		setPopup(open ? { list: listId, active } : null);
		if (active) showInList(document.getElementById(active));
	}, [setPopup, open, listId, active]);
	useLayoutEffect(() => () => setPopup(null), [setPopup]);

	// The list stands at the trigger, and follows it as the composer scrolls; measured last where it cannot be now, and
	// at the editor before it ever could be: never at the page's corner.
	const start = match?.range.start;
	const anchor = useMemo(() => {
		if (start === undefined || !element) return null;
		let last: DOMRect | undefined;
		return {
			getBoundingClientRect: () => {
				const rect = editor.caretRect(start);
				if (rect) last = new DOMRect(rect.x, rect.y, rect.width, rect.height);
				return last ?? element.getBoundingClientRect();
			},
			contextElement: element,
		};
	}, [editor, start, element]);

	const context: SuggestionsContextValue = {
		count: items.length,
		activeIndex,
		stale,
		listId,
		optionId,
		pick,
		highlight: (index) => setHighlighted({ items, index }),
		anchor,
	};
	return (
		<SuggestionsContext value={context}>
			<BasePopover.Root
				open={open}
				onOpenChange={(next, details) => {
					// A press in the editor moves the caret within the word, or out of it: the match says which.
					const target = details.event.target;
					if (next || !dismissible || (target instanceof Node && editor.element()?.contains(target))) return;
					setDismissed(at);
				}}
			>
				{children}
			</BasePopover.Root>
		</SuggestionsContext>
	);
}

export interface SuggestionsPositionerProps extends Omit<BasePopover.Positioner.Props, "anchor"> {}

/**
 * Places the list at the trigger, above its line, in a portal. Takes Base UI's `Popover.Positioner` props. Fixed, not
 * absolute in the page: a list held open at a trigger far down a scrolled view (a picture of the composer in a plugin's
 * view) made the page as long as the way down to it, and the whole page scrolled; a fixed one adds nothing to it.
 */
export function Positioner({
	className,
	side = "top",
	align = "start",
	sideOffset = 4,
	collisionPadding = 8,
	positionMethod = "fixed",
	...props
}: SuggestionsPositionerProps) {
	const { anchor } = useSuggestions("PromptEditor.Suggestions.Positioner");
	// In the view the editor is in, if it is in one: hidden with it (`PortalHome`).
	const home = use(PortalHome);
	return (
		<BasePopover.Portal container={home}>
			<BasePopover.Positioner
				{...props}
				anchor={anchor}
				positionMethod={positionMethod}
				side={side}
				align={align}
				sideOffset={sideOffset}
				collisionPadding={collisionPadding}
				className={mergeClassName(styles.positioner, className)}
			/>
		</BasePopover.Portal>
	);
}

export interface SuggestionsPopupProps extends PopoverPopupProps {}

/**
 * The list's surface, Elanor's popover's. It takes no focus and gives none back, and a press on it (its padding, its
 * scrollbar) leaves the focus in the text. Renders `data-stale` while its items answer an earlier query.
 */
export function Popup({ className, onPointerDown, onMouseDown, ...props }: SuggestionsPopupProps) {
	const { stale } = useSuggestions("PromptEditor.Suggestions.Popup");
	return (
		<Popover.Popup
			{...props}
			onPointerDown={(event) => {
				event.preventDefault();
				onPointerDown?.(event);
			}}
			onMouseDown={(event) => {
				event.preventDefault();
				onMouseDown?.(event);
			}}
			initialFocus={false}
			finalFocus={false}
			role="presentation"
			data-stale={stale ? "" : undefined}
			className={mergeClassName(styles.popup, className)}
		/>
	);
}

export interface SuggestionsListProps extends useRender.ComponentProps<"div"> {}

/** The list of `PromptEditor.Suggestions.Item`s. Needs an accessible name (`aria-label`). */
export function List({ ref, render, ...props }: SuggestionsListProps) {
	const { listId } = useSuggestions("PromptEditor.Suggestions.List");
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ id: listId, role: "listbox", className: styles.list }, props),
	});
}

export type SuggestionsItemState = {
	readonly highlighted: boolean;
	readonly stale: boolean;
};

export interface SuggestionsItemProps extends useRender.ComponentProps<"div", SuggestionsItemState> {
	/** Which of the results' items it is. */
	readonly index: number;
}

/**
 * One item of the results, by its `index`: an option, highlighted while it is the active one (`data-highlighted`).
 * A press leaves the focus and the caret in the text, and a phone's keyboard up; the item is picked when the press
 * ends on it. Only a mouse highlights what it is over: a change under a finger can keep iOS from taking the tap.
 */
export function Item({ ref, render, index, ...props }: SuggestionsItemProps) {
	const { activeIndex, stale, optionId, pick, highlight } = useSuggestions("PromptEditor.Suggestions.Item");
	// A touch press does not end in a click once its start was cancelled (which keeps the focus in the text), and one
	// that scrolls the list is cancelled.
	const pressed = useRef(false);
	const highlighted = index === activeIndex;
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		state: { highlighted, stale },
		props: mergeProps<"div">(
			{
				id: optionId(index),
				role: "option",
				"aria-selected": highlighted,
				"aria-disabled": stale || undefined,
				className: styles.item,
				onPointerDown: (event) => {
					event.preventDefault();
					pressed.current = true;
				},
				onPointerUp: () => {
					if (pressed.current) pick(index);
					pressed.current = false;
				},
				onPointerCancel: () => {
					pressed.current = false;
				},
				onPointerMove: (event) => {
					if (event.pointerType === "mouse" && !highlighted) highlight(index);
				},
				// A click without a press first: assistive technology's.
				onClick: (event) => {
					if (event.detail === 0) pick(index);
				},
			},
			props,
		),
	});
}

export interface SuggestionsEmptyProps extends useRender.ComponentProps<"div"> {}

/** What the list says when nothing was found for the query (its children); nothing while there are items. */
export function Empty({ ref, render, ...props }: SuggestionsEmptyProps) {
	const { count } = useSuggestions("PromptEditor.Suggestions.Empty");
	const element = useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ role: "presentation", className: styles.empty }, props),
	});
	return count === 0 ? element : null;
}
