import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { ChevronRightIcon, CloseSmallIcon } from "@earendil-works/p3/v1/web";
import {
	type CSSProperties,
	createContext,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	use,
	useEffect,
	useEffectEvent,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
	type ChipDeletion,
	Editor,
	type EditorBinding,
	type EditorOptions,
	type PastedFilesDetails,
	type PromptChangeDetails,
	type PromptEditorActions,
	type SubmitShortcut,
} from "./editor.ts";
import { findMatch, type SuggestionMatch, type SuggestionTrigger } from "./match.ts";
import { type PromptChip, type PromptValue, valueLength } from "./model.ts";
import styles from "./prompt-editor.module.css";

/** The list of suggestions the editor controls while it is open, for the editor's attributes. */
export type SuggestionsPopup = {
	readonly list: string;
	/** The active option's id. */
	readonly active: string | undefined;
};

type PromptEditorContextValue = {
	readonly editor: EditorBinding;
	readonly empty: boolean;
	readonly disabled: boolean;
	readonly readOnly: boolean;
	readonly required: boolean;
	/** The suggestions' list while it is open; `null` while it is not. */
	readonly popup: SuggestionsPopup | null;
	readonly setPopup: (popup: SuggestionsPopup | null) => void;
};

const PromptEditorContext = createContext<PromptEditorContextValue | null>(null);
/** The chip whose content is being drawn (inside `renderChip`). */
const ChipContext = createContext<string | null>(null);

/** The editor of the `PromptEditor.Root` around `part`. */
export function usePromptEditor(part: string): PromptEditorContextValue {
	const context = use(PromptEditorContext);
	if (!context) throw new Error(`${part} must be inside PromptEditor.Root.`);
	return context;
}

function useChipId(part: string): string {
	const id = use(ChipContext);
	if (id === null) throw new Error(`${part} must be inside PromptEditor.Root's renderChip.`);
	return id;
}

/**
 * The trigger being typed before the caret and what was typed after it (`@wo` for `@`), or `null`: for the app to
 * find suggestions for, and to give to `PromptEditor.Suggestions.Root`. Inside `PromptEditor.Root`.
 */
export function useSuggestionMatch(triggers: readonly SuggestionTrigger[]): SuggestionMatch | null {
	const { editor } = usePromptEditor("PromptEditor.useSuggestionMatch");
	const before = useSyncExternalStore(editor.subscribe, () => editor.textBeforeCaret());
	return useMemo(() => (before === null ? null : findMatch(before, triggers)), [before, triggers]);
}

const NO_VALUE: PromptValue<never> = [];
const noDescription = (): string => "";
const DEFAULT_HISTORY = "";

export interface PromptEditorRootProps<T extends PromptChip> {
	/** The value: text and chips in order. Give it to hold the value; else the editor holds it from `defaultValue`. */
	readonly value?: PromptValue<T> | undefined;
	/** The value at first, and after the form it is in is reset. */
	readonly defaultValue?: PromptValue<T> | undefined;
	/** A change of the value: by typing, a paste, undo, a chip's remove button. `details.cancel()` keeps it as it was. */
	readonly onValueChange?: ((value: PromptValue<T>, details: PromptChangeDetails<T>) => void) | undefined;
	/**
	 * The value, or a part of it, as text: what is copied, what a form submits, and what a chip turns back into
	 * (`revert`). An app sends it too, so what it sends is what a reader copies.
	 */
	readonly toText: (value: PromptValue<T>) => string;
	/** What Backspace or Delete does to a chip: for all, or by chip. Default `whole`. */
	readonly chipDeletion?: ChipDeletion | ((chip: T) => ChipDeletion) | undefined;
	/** What a chip is, read by screen readers after its label: "quote", "file". */
	readonly getChipDescription?: ((chip: T) => string) | undefined;
	/** Draws a chip, usually a `PromptEditor.Chip`. Without it, a chip is its label in a `PromptEditor.Chip`. */
	readonly renderChip?: ((chip: T) => ReactNode) | undefined;
	/**
	 * Which document the value is, where one editor shows several in turn (a chat's conversations): each has an undo
	 * history of its own, taken up again when it shows again.
	 */
	readonly historyKey?: string | undefined;
	/**
	 * The submit shortcut was pressed (not while an input method composes or the suggestions are open). Without it the
	 * shortcut adds a line.
	 */
	readonly onSubmit?: ((value: PromptValue<T>, details: { readonly event: KeyboardEvent }) => void) | undefined;
	/** `enter`: Enter submits, Shift+Enter adds a line. `mod-enter`: Cmd/Ctrl+Enter submits, Enter adds a line. */
	readonly submitShortcut?: SubmitShortcut | undefined;
	readonly disabled?: boolean | undefined;
	/** Focusable and copyable, not editable. */
	readonly readOnly?: boolean | undefined;
	/** The name under which a form submits the value as text (`toText`). */
	readonly name?: string | undefined;
	readonly required?: boolean | undefined;
	/** The id of the form the editor is in, when it is not inside it. */
	readonly form?: string | undefined;
	/** What the app can do to the editor: focus it, insert at the caret, undo. */
	readonly actionsRef?: RefObject<PromptEditorActions<T> | null> | undefined;
	/**
	 * Files were pasted or dropped into the editor, to go in at `details.at` (as chips, say). Without it, pasting a file
	 * pastes its name, if any.
	 */
	readonly onPasteFiles?: ((files: File[], details: PastedFilesDetails) => void) | undefined;
	/**
	 * A chip to put in for a pasted text instead of the text (a long one, so the text stays readable), or `undefined`
	 * to paste the text. Undo right after such a paste, or a paste with Shift (Cmd/Ctrl+Shift+V), gives the text.
	 */
	readonly getPastedChip?: ((text: string) => T | undefined) | undefined;
	/** The editor's parts: `PromptEditor.Content`, and `PromptEditor.Suggestions`. */
	readonly children: ReactNode;
}

/**
 * A multi-line text field with chips in its text, such as a chat's message: quoted answers, files, commands. It holds
 * the value (or takes it from `value`), draws the chips (`renderChip`) in `PromptEditor.Content`, and says what
 * happens to them in a polite live region (an `<output>`). It takes part in a form as a field does: by a hidden input
 * holding the value as text, which a form submits and validates (`required`), set back to `defaultValue` when the form
 * is reset. PORT: p2 Elanor also took part in a Base UI `Field` (its label, validity and states); that needs Base UI's
 * internals, which are no host package, and no view here puts the editor in a `Field`.
 */
export function Root<T extends PromptChip>({
	value: held,
	defaultValue = NO_VALUE,
	onValueChange,
	toText,
	chipDeletion = "whole",
	getChipDescription = noDescription,
	renderChip,
	historyKey = DEFAULT_HISTORY,
	onSubmit,
	submitShortcut = "enter",
	disabled = false,
	readOnly = false,
	name,
	required = false,
	form,
	actionsRef,
	onPasteFiles,
	getPastedChip,
	children,
}: PromptEditorRootProps<T>) {
	const [own, setOwn] = useState(defaultValue);
	const value = held ?? own;
	// Each change renders the editor, also where the owner does not take it: the editor then shows the owner's value.
	const [, setChanges] = useState(0);
	const options: EditorOptions<T> = {
		onChange: (next, details) => {
			onValueChange?.(next, details);
			if (!details.isCanceled && held === undefined) setOwn(next);
			setChanges((count) => count + 1);
		},
		toText,
		chipDeletion,
		describe: getChipDescription,
		onSubmit: onSubmit && ((submitted, event) => onSubmit(submitted, { event })),
		submitShortcut,
		editable: !disabled && !readOnly,
		onPasteFiles,
		pastedChip: getPastedChip,
	};
	const [editor] = useState(() => new Editor(options, value, historyKey));
	// The DOM's events read the props of the last render; the editor shows the value of every render.
	useLayoutEffect(() => {
		editor.options = options;
		editor.show(value, historyKey);
	});
	useImperativeHandle(actionsRef, () => editor.actions, [editor]);
	const hosts = useSyncExternalStore(editor.subscribeHosts, editor.hosts);
	const [popup, setPopup] = useState<SuggestionsPopup | null>(null);

	// The value as text in the hidden input a form submits; the form's reset sets the editor back.
	const text = toText(value);
	const formValue = useRef<HTMLInputElement>(null);
	const reset = useEffectEvent((event: Event) => editor.reset(defaultValue, event));
	useEffect(() => {
		const owner = formValue.current?.form;
		if (!owner) return;
		owner.addEventListener("reset", reset);
		return () => owner.removeEventListener("reset", reset);
	}, []);

	const empty = valueLength(value) === 0;
	const context = useMemo(
		(): PromptEditorContextValue => ({
			editor,
			empty,
			disabled,
			readOnly,
			required,
			popup,
			setPopup,
		}),
		[editor, empty, disabled, readOnly, required, popup],
	);
	return (
		<PromptEditorContext value={context}>
			{children}
			{hosts.map(({ chip, content }) =>
				createPortal(
					<ChipContext value={chip.id}>{renderChip ? renderChip(chip) : <Chip>{chip.label}</Chip>}</ChipContext>,
					content,
					chip.id,
				),
			)}
			<output ref={editor.bindAnnouncer} className={styles.announcer} />
			{/* What a form submits and validates; a form that wants it filled in focuses the editor. */}
			<input
				ref={formValue}
				onFocus={() => editor.focus()}
				className={styles.formValue}
				name={name}
				form={form}
				required={required}
				disabled={disabled}
				value={text}
				onChange={() => {}}
				tabIndex={-1}
				aria-hidden
			/>
		</PromptEditorContext>
	);
}

export type PromptEditorContentState = {
	/** Nothing is written: the placeholder shows. */
	readonly empty: boolean;
	readonly disabled: boolean;
	readonly readOnly: boolean;
};

export interface PromptEditorContentProps
	extends Omit<useRender.ComponentProps<"div", PromptEditorContentState>, "children"> {
	/** Shown while nothing is written. */
	readonly placeholder?: string | undefined;
}

/**
 * The editable text: as tall as its text, its line breaks kept. The editor owns what is in it; style the element, and
 * its chips through `renderChip`. Needs an accessible name (`aria-label`). A multi-line text box, which while its
 * suggestions are open points at their list and its active option. Renders `data-empty`, `data-disabled` and
 * `data-readonly`.
 */
export function Content({ ref, render, placeholder, ...props }: PromptEditorContentProps) {
	const { editor, empty, disabled, readOnly, required, popup } = usePromptEditor("PromptEditor.Content");
	const editable = !disabled && !readOnly;
	return useRender({
		defaultTagName: "div",
		render,
		ref: ref ? [ref, editor.bind] : editor.bind,
		state: { empty, disabled, readOnly },
		props: mergeProps<"div">(
			{
				className: styles.content,
				"aria-placeholder": placeholder,
				"aria-disabled": disabled || undefined,
				"aria-readonly": readOnly || undefined,
				"aria-required": required || undefined,
				// A text box always; while its suggestions are open it says which list it completes from, and which of its
				// options is active.
				role: "textbox",
				"aria-multiline": true,
				"aria-autocomplete": popup ? "list" : undefined,
				"aria-controls": popup?.list,
				"aria-activedescendant": popup?.active,
				// Read-only, it is not editable, so a phone raises no keyboard for it; it can still be focused and copied.
				contentEditable: editable,
				tabIndex: readOnly && !disabled ? 0 : undefined,
				suppressContentEditableWarning: true,
				spellCheck: true,
			},
			props,
		),
	});
}

export type PromptEditorChipState = {
	/** What it stands for is under way (an upload): `progress` is set. */
	readonly progressing: boolean;
	readonly failed: boolean;
};

export interface PromptEditorChipProps extends useRender.ComponentProps<"span", PromptEditorChipState> {
	/**
	 * While what it stands for is under way (an upload): how far, from 0 to 1. Its name is quieter and a bar along its
	 * foot fills.
	 */
	readonly progress?: number | undefined;
	/** What it stands for failed (an upload that did not go): the negative hue. Say why nearby, and in its `title`. */
	readonly failed?: boolean | undefined;
}

/**
 * A chip in the text, inside `renderChip`: a pill with its content, at most three quarters of the text's width,
 * tinted while it is selected. Its content: an icon, and its label; or for a thing somewhere (a file), the icon of its
 * place, `PromptEditor.ChipPlace`, `PromptEditor.ChipSeparator` and `PromptEditor.ChipName`, which is cut short when
 * the chip is too wide. A `PromptEditor.ChipRemove` at its end if it can be removed by a press. Renders
 * `data-progressing` (with `progress`) and `data-failed`.
 */
export function Chip({ ref, render, progress, failed = false, ...props }: PromptEditorChipProps) {
	useChipId("PromptEditor.Chip");
	const progressing = progress !== undefined && !failed;
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		state: { progressing, failed },
		props: mergeProps<"span">(
			{
				className: styles.chip,
				style: progressing
					? ({
							"--prompt-chip-progress": `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`,
						} as CSSProperties)
					: undefined,
			},
			props,
		),
	});
}

export interface PromptEditorChipPlaceProps extends useRender.ComponentProps<"span"> {}

/** Where the chip's thing is, after its icon and quieter than its name: a machine's name, "Upload". Never cut short. */
export function ChipPlace({ ref, render, ...props }: PromptEditorChipPlaceProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.place }, props),
	});
}

export interface PromptEditorChipSeparatorProps extends useRender.ComponentProps<"span"> {}

/** The small arrow from a chip's place to its name, hidden from assistive technology. A chevron unless it has children. */
export function ChipSeparator({ ref, render, children, ...props }: PromptEditorChipSeparatorProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">(
			{ className: styles.separator, "aria-hidden": true, children: children ?? <ChevronRightIcon /> },
			props,
		),
	});
}

export interface PromptEditorChipNameProps extends useRender.ComponentProps<"span"> {}

/** The chip's thing by its name (a file's), cut short with an ellipsis when the chip is too wide. */
export function ChipName({ ref, render, ...props }: PromptEditorChipNameProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.name }, props),
	});
}

export interface PromptEditorChipRemoveProps extends useRender.ComponentProps<"span"> {}

/**
 * Removes its chip when pressed, keeping the focus in the editor. For pointers: the keyboard removes a chip with
 * Backspace or Delete, so it is hidden from assistive technology and not a stop of the Tab key. Its icon is a cross
 * unless it has children.
 */
export function ChipRemove({ ref, render, children, ...props }: PromptEditorChipRemoveProps) {
	const id = useChipId("PromptEditor.ChipRemove");
	const { editor } = usePromptEditor("PromptEditor.ChipRemove");
	const own = {
		className: styles.remove,
		"aria-hidden": true,
		// The editor leaves a press here to the button (a press elsewhere on a chip selects it).
		"data-chip-remove": "",
		children: children ?? <CloseSmallIcon />,
		onPointerDown: (event: PointerEvent<HTMLSpanElement>) => event.preventDefault(),
		onClick: (event: MouseEvent<HTMLSpanElement>) => editor.removeChip(id, event.nativeEvent),
	};
	return useRender({ defaultTagName: "span", render, ref, props: mergeProps<"span">(own, props) });
}
