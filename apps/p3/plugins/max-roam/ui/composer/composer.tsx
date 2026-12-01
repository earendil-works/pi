import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { Meter, ScrollArea } from "@earendil-works/elanor-react";
import {
	type ChangeEvent,
	type ComponentProps,
	type CSSProperties,
	type MouseEvent,
	type PointerEvent,
	type ReactElement,
	type ReactNode,
	useRef,
} from "react";

// elanor-react 0.1.1 does not export `MeterRootProps`; its props, from the component.
type MeterRootProps = ComponentProps<typeof Meter.Root>;

import { AddIcon, CloseSmallIcon, DescriptionIcon, RefreshIcon } from "@earendil-works/p3/v1/web";
import { IconButton, type IconButtonProps, pressedAtLeast } from "../icon-button/icon-button.tsx";
import * as PromptEditor from "../prompt-editor/index.ts";
import * as Tooltip from "../tooltip/index.ts";
import { classes, mergeClassName } from "../utils/class-names.ts";
import { pressScale } from "../utils/press.ts";
import styles from "./composer.module.css";

export type ComposerAlign = "frame" | "text";

export type ComposerRootState = { readonly align: ComposerAlign };

export interface ComposerRootProps extends useRender.ComponentProps<"form", ComposerRootState> {
	/**
	 * What lines up with the sides of the composer's container, and with the text of `Composer.Actions`. `frame`:
	 * the field's frame. `text`: the field's text, with the frame hanging out at the sides, so the text lines up
	 * with text above it in the same column (a conversation's messages). The container then needs padding at its
	 * sides for the frame to hang into: 1.25rem is enough.
	 */
	readonly align?: ComposerAlign | undefined;
}

/**
 * The message input of a conversation: a form with a `Composer.Field` (the text with its buttons) and, below it,
 * optional `Composer.Actions`. Submitting it (the send button) calls `onSubmit`; the application reads and clears the
 * value. Renders `data-align`.
 */
export function Root({ ref, render, align = "frame", ...props }: ComposerRootProps) {
	return useRender({
		defaultTagName: "form",
		render,
		ref,
		state: { align },
		props: mergeProps<"form">({ className: styles.root }, props),
	});
}

export interface ComposerFieldProps extends useRender.ComponentProps<"div"> {}

/**
 * A press on anything in the field but its text (a button, the space around one) leaves the focus where it is. In the
 * text, a phone's keyboard then stays up: without this, the press takes the focus from the input, the keyboard goes
 * and the page moves under the finger before the press has become a click, so a tap on Send only closes the keyboard.
 * The click still happens. Both the pointer's press and the mouse's: iOS Safari moves the focus with the mouse
 * events it makes up after a tap, whatever was done with the pointer's.
 */
function keepFocus(event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>): void {
	// Pointer events target elements, never text nodes.
	const target = event.target as Element;
	// A press in a popup one of the field's controls opened (a portal) bubbles here in React; it is not in the field.
	if (!event.currentTarget.contains(target) || target.closest("textarea, input, select, [contenteditable]")) return;
	event.preventDefault();
}

/**
 * A finger on the field, not on one of its buttons (which answer for themselves) nor on text that scrolls:
 * `data-pressed` on the field until it is let go, and for a moment at least, so a tap is seen too.
 */
function showPress(event: PointerEvent<HTMLDivElement>): void {
	const target = event.target as Element;
	if (event.pointerType !== "touch" || target.closest("button")) return;
	const field = event.currentTarget;
	// While the text is being written (it has the focus, the keyboard is up), a finger on the field is for the text:
	// the caret, a selection, the menu with Paste. iOS lets go of a long press on something that changes its size
	// under the finger, so the menu did not come, or came only after several tries.
	const active = document.activeElement;
	if (active && field.contains(active) && active.matches("[contenteditable]:not([contenteditable='false'])")) return;
	// On text long enough to scroll, the finger may be about to scroll it: the field does not change its size under
	// it (a scroll that begins on something being transformed is taken from it on iOS).
	for (let at: Element | null = target; at && at !== field; at = at.parentElement)
		if (at.scrollHeight > at.clientHeight + 1 && getComputedStyle(at).overflowY !== "visible") return;
	const down = performance.now();
	field.setAttribute("data-pressed", "");
	// It grows by the press travel at each side, as every control does, however wide it is; not while disabled.
	const scale = field.querySelector(`.${styles.input}[data-disabled]`)
		? undefined
		: pressScale(field, field.offsetWidth);
	if (scale !== undefined) field.style.transform = `scale(${scale})`;
	const release = (): void => {
		window.removeEventListener("pointerup", release);
		window.removeEventListener("pointercancel", release);
		setTimeout(
			() => {
				field.removeAttribute("data-pressed");
				field.style.transform = "";
			},
			Math.max(0, pressedAtLeast() - (performance.now() - down)),
		);
	};
	window.addEventListener("pointerup", release);
	window.addEventListener("pointercancel", release);
}

/**
 * The field: looks like one text field and holds, from the top, `Composer.Prompt` across its whole width (files are
 * chips in its text), and `Composer.Controls` (the row of buttons). Pressing a button in it does not take the focus
 * from the text. Renders `data-pressed` while a finger is on it (not on a button).
 */
export function Field({ ref, render, ...props }: ComposerFieldProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">(
			{
				className: styles.field,
				onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
					keepFocus(event);
					showPress(event);
				},
				onMouseDown: keepFocus,
			},
			props,
		),
	});
}

export interface ComposerPromptProps extends PromptEditor.PromptEditorContentProps {}

/**
 * The text of the message, with chips in it (quoted answers, files, commands): a `PromptEditor.Content`, inside a
 * `PromptEditor.Root`, without a frame of its own (the field's is its frame). It grows with its text, from one line to
 * ten, then scrolls in a `ScrollArea`. Its props and `ref` are the content's; it needs an accessible name
 * (`aria-label`).
 */
export function Prompt({ className, ...props }: ComposerPromptProps) {
	return (
		<ScrollArea.Root className={styles.scroll}>
			{/* Not a stop of its own for the keyboard: the caret scrolls the text. The content may be narrower than its
			    longest word, which wraps. */}
			<ScrollArea.Viewport tabIndex={-1}>
				<ScrollArea.Content className={styles.content} style={{ minWidth: 0 }}>
					<PromptEditor.Content {...props} className={classes(styles.input, className)} />
				</ScrollArea.Content>
			</ScrollArea.Viewport>
			{/* Shown whenever the text overflows, not only while it scrolls (Elanor's default visibility, `always`), and
			    none without overflow (Base UI's). Dragging it keeps the focus in the text. */}
			<ScrollArea.Scrollbar onMouseDown={(event) => event.preventDefault()}>
				<ScrollArea.Thumb />
			</ScrollArea.Scrollbar>
		</ScrollArea.Root>
	);
}

export interface ComposerQuoteChipProps extends PromptEditor.PromptEditorChipProps {
	/** What is quoted, before the quotation: "Quoted response:", "Quote:". */
	readonly label: ReactNode;
}

/**
 * A quoted text as a chip of a `Composer.Prompt`, inside its `renderChip`: a document's icon, the `label` and the
 * quotation (the children) in quotation marks, cut short with an ellipsis inside them, no wider than three quarters of
 * the text. It is removed as any chip, with Backspace. Pass a preview of a long text, not all of it: the whole of the
 * children is read out.
 */
export function QuoteChip({ label, children, className, ...props }: ComposerQuoteChipProps) {
	return (
		<PromptEditor.Chip {...props} className={classes(styles.quoteChip, className)}>
			<DescriptionIcon />
			<span className={styles.quoteLabel}>{label}</span>
			<q className={styles.quoted}>
				<span className={styles.quotedText}>{children}</span>
			</q>
		</PromptEditor.Chip>
	);
}

export interface ComposerControlsProps extends useRender.ComponentProps<"div"> {}

/**
 * The row of buttons at the bottom of the field: `Composer.Attach` and other controls from the start, and the last
 * one at the end: the send button (an `IconButton` of type `submit`), or a `Composer.ControlGroup` of it and the
 * buttons beside it. Use `IconButton`s of size `medium`: the text of the input lines up with their icons.
 */
export function Controls({ ref, render, ...props }: ComposerControlsProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.controls }, props),
	});
}

export interface ComposerControlGroupProps extends useRender.ComponentProps<"div"> {}

/** Controls of `Composer.Controls` that stay side by side, such as a dictation button and the send button. */
export function ControlGroup({ ref, render, ...props }: ComposerControlGroupProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.controlGroup }, props),
	});
}

export interface ComposerAttachProps extends IconButtonProps {
	/** Called with the files the person picked. */
	readonly onFilesChange?: ((files: File[]) => void) | undefined;
	/** Whether several files can be picked at once. */
	readonly multiple?: boolean | undefined;
	/** The file types offered, as the `accept` attribute of a file input. */
	readonly accept?: string | undefined;
}

/**
 * The button that opens the browser's file picker, an `IconButton` of size `medium` by default. The application keeps
 * the picked files and shows them, as chips in the text of `Composer.Prompt`. Needs an accessible name (`aria-label`);
 * its icon is a plus unless it has children.
 */
export function Attach({
	onFilesChange,
	multiple = true,
	accept,
	size = "medium",
	onClick,
	children,
	...props
}: ComposerAttachProps) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<input
				ref={input}
				type="file"
				hidden
				tabIndex={-1}
				multiple={multiple}
				accept={accept}
				onChange={(event: ChangeEvent<HTMLInputElement>) => {
					onFilesChange?.([...(event.target.files ?? [])]);
					// Picking the same file again is a change again.
					event.target.value = "";
				}}
			/>
			<IconButton
				{...props}
				size={size}
				onClick={(event) => {
					onClick?.(event);
					if (!event.defaultPrevented) input.current?.click();
				}}
			>
				{children ?? <AddIcon />}
			</IconButton>
		</>
	);
}

/**
 * Calls `onRemove` for a remove button of the field. One that had the focus (reached with the keyboard: a press does
 * not take the focus in the field) hands it to the field's text as it goes, where the writing is.
 */
function removeWith(onRemove: () => void) {
	return (event: MouseEvent<HTMLButtonElement>) => {
		const button = event.currentTarget;
		const text =
			document.activeElement === button
				? button.closest(`.${styles.field}`)?.querySelector<HTMLElement>(`.${styles.input}`)
				: undefined;
		onRemove();
		text?.focus();
	};
}

export interface ComposerAttachmentsProps extends useRender.ComponentProps<"ul"> {}

/**
 * Attached files in a row above the input, the earlier design (an app places files as chips in the text): a list of
 * `Composer.Attachment`. Needs an accessible name (`aria-label`).
 */
export function Attachments({ ref, render, ...props }: ComposerAttachmentsProps) {
	return useRender({
		defaultTagName: "ul",
		render,
		ref,
		props: mergeProps<"ul">({ className: styles.attachments }, props),
	});
}

export interface ComposerAttachmentProps extends useRender.ComponentProps<"li"> {
	/** Called when the person removes the file. Without it the attachment has no remove button. */
	readonly onRemove?: (() => void) | undefined;
	/** The remove button's accessible name; name the file in it ("Remove notes.txt"). */
	readonly removeLabel?: string | undefined;
	/** While the file uploads: how far it is, from 0 to 1. */
	readonly progress?: number | undefined;
	/** The file did not upload: why, in a few words ("Upload failed: connection lost"), its tooltip. */
	readonly failed?: string | undefined;
	/** Called when the person tries a failed upload again: a retry button before the remove button. */
	readonly onRetry?: (() => void) | undefined;
	/** The retry button's accessible name; name the file in it ("Retry notes.txt"). */
	readonly retryLabel?: string | undefined;
}

/** A device worked by touch alone, where a tooltip would come at the tap and stay after it. */
const touchOnly = (): boolean =>
	typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;

/** What an icon button in the composer does, in a tooltip over it (not on a touch screen). */
function ButtonTip({ label, children }: { label: string; children: ReactElement }) {
	if (touchOnly()) return children;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger delay={300} render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * One attached file: its name (the children), shortened when long, and a button that removes it (with a tooltip).
 * While it uploads (`progress`), a thin bar along its foot fills and the name is quieter; when it did not upload
 * (`failed`), it is tinted negative, says why in its tooltip, and has a retry button before the remove button.
 * Renders `data-upload` (`uploading`, `failed`).
 */
export function Attachment({
	ref,
	render,
	onRemove,
	removeLabel = "Remove",
	progress,
	failed,
	onRetry,
	retryLabel = "Retry",
	children,
	...props
}: ComposerAttachmentProps) {
	return useRender({
		defaultTagName: "li",
		render,
		ref,
		props: mergeProps<"li">(
			{
				className: styles.attachment,
				...(failed !== undefined
					? { "data-upload": "failed", title: failed }
					: progress !== undefined
						? {
								"data-upload": "uploading",
								style: { "--upload-progress": `${Math.round(progress * 100)}%` } as CSSProperties,
							}
						: {}),
				children: (
					<>
						<span className={styles.attachmentName}>{children}</span>
						{failed !== undefined && <span className={styles.hidden}>{failed}</span>}
						{failed !== undefined && onRetry && (
							<ButtonTip label="Retry upload">
								<IconButton className={styles.retry} aria-label={retryLabel} onClick={onRetry}>
									<RefreshIcon />
								</IconButton>
							</ButtonTip>
						)}
						{onRemove && (
							<ButtonTip label="Remove">
								<IconButton className={styles.remove} aria-label={removeLabel} onClick={removeWith(onRemove)}>
									<CloseSmallIcon />
								</IconButton>
							</ButtonTip>
						)}
					</>
				),
			},
			props,
		),
	});
}

export interface ComposerActionsProps extends useRender.ComponentProps<"div"> {}

/** A row of controls below the field, such as the model's pickers, set in secondary text. */
export function Actions({ ref, render, ...props }: ComposerActionsProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.actions }, props),
	});
}

export interface ComposerStatusProps extends useRender.ComponentProps<"div"> {}

/**
 * Figures about the conversation at the end of `Composer.Actions`, quieter than the controls: `Composer.StatusItem`s,
 * such as a cost. A `Composer.StatusMeter` goes before it. In a narrow composer the figures keep their room and the
 * controls before them give way.
 */
export function Status({ ref, render, ...props }: ComposerStatusProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.status }, props),
	});
}

export interface ComposerStatusMeterProps extends Omit<MeterRootProps, "children"> {
	/** The measurement as text, beside the bar: "84K / 200K". Hidden from assistive technology: say it in `getAriaValueText`. */
	readonly children?: ReactNode;
}

/**
 * A `Meter` among the figures at the end of `Composer.Actions`, such as the share of the model's context in use: put
 * it right before `Composer.Status`. A short bar with the measurement beside it, shorter in a narrow composer. Takes
 * `Meter.Root`'s props (`value`, `semantic`); needs an accessible name (`aria-label`).
 */
export function StatusMeter({ className, children, ...props }: ComposerStatusMeterProps) {
	return (
		<Meter.Root {...props} className={mergeClassName(styles.statusMeter, className)}>
			<Meter.Track className={styles.statusTrack}>
				<Meter.Indicator className={styles.statusIndicator} />
			</Meter.Track>
			<Meter.Value>{() => children}</Meter.Value>
		</Meter.Root>
	);
}

export interface ComposerStatusItemProps extends useRender.ComponentProps<"span"> {}

/** One figure of `Composer.Status`: a short text. A `Tooltip` may explain it (make it the tooltip's trigger). */
export function StatusItem({ ref, render, ...props }: ComposerStatusItemProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.statusItem }, props),
	});
}
