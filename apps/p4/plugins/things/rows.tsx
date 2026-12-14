// The rows a settings list is made of: what the tokens of `row-tokens.ts` (`/v1/web`) draw, on one grid (the icon
// column, the label at the start, the end); the file's head there says what each row is. The things plugin's own
// views draw these directly, and `FoldRow`, which has no token: a row folding the rows below it open in place.

import { Checkbox, IconButton, Input, Menu, Switch } from "@earendil-works/elanor-react";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import {
	type ActionRowProps,
	CheckIcon,
	type CheckRowProps,
	ChevronRightIcon,
	type ChoiceRowProps,
	ExpandLessIcon,
	ExpandMoreIcon,
	type InputRowProps,
	MoreHorizIcon,
	type PickRowProps,
	type RowListProps,
	type RowNoteProps,
	type SearchFieldProps,
	type SwitchRowProps,
	type TextRowProps,
	useNarrowViewport,
	usePopup,
	type ValueRowProps,
} from "@earendil-works/p4/v1/web";
import type { More, PickOption, RowData } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, type CSSProperties, type ReactNode, useId, useState } from "react";
import { SmallSheet } from "./row-sheet.tsx";
import styles from "./rows.module.css";

/** A list of rows. */
export function RowList({ children, data }: RowListProps) {
	return (
		<ul className={styles.list} {...data}>
			{children}
		</ul>
	);
}

/** A group's heading, above its `RowList`. */
export function RowHeading({ children }: { readonly children: ReactNode }) {
	return <h3 className={styles.heading}>{children}</h3>;
}

/** A muted line: a description above a part's rows, or a line of its own (`Icon` before it: the fixed line's lock). */
export function RowNote({ children, Icon, end, data }: RowNoteProps) {
	return (
		<div className={styles.note} data-end={end === undefined ? undefined : ""} {...data}>
			{Icon === undefined ? null : (
				<span className={styles.noteIcon}>
					<Icon />
				</span>
			)}
			<span className={styles.noteText}>{children}</span>
			{end}
		</div>
	);
}

/** One row's item and its grid (the icon column only with `Icon`). */
function Item({
	Icon,
	children,
	as,
	href,
	onClick,
	disabled,
	tone,
	expanded,
	data,
	more,
}: {
	readonly Icon: ComponentType | undefined;
	readonly children: ReactNode;
	/** A button, a link (to `href`), or neither. */
	readonly as: "div" | "button" | "link";
	readonly href?: string;
	readonly onClick?: () => void;
	readonly disabled?: boolean;
	readonly tone?: "action" | "plain" | "danger";
	/** A button folding rows open: whether they are (`aria-expanded`). */
	readonly expanded?: boolean;
	readonly data?: RowData;
	readonly more?: More;
}) {
	const narrow = useNarrowViewport();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
		"data-more": more === undefined ? undefined : "",
		"data-iconless": Icon === undefined ? "" : undefined,
		"data-tone": tone,
		...data,
	};
	const content = (
		<>
			{Icon === undefined ? null : (
				<span className={styles.icon}>
					<Icon />
				</span>
			)}
			{children}
		</>
	);
	return (
		<li className={styles.item}>
			{as === "button" ? (
				<button {...shared} aria-expanded={expanded} disabled={disabled} onClick={onClick} type="button">
					{content}
				</button>
			) : as === "link" ? (
				<a {...shared} href={href} onClick={onClick}>
					{content}
				</a>
			) : (
				<div {...shared} data-disabled={disabled === true ? "" : undefined}>
					{content}
				</div>
			)}
			{more === undefined ? null : <MoreButton more={more} />}
		</li>
	);
}

/** A row's ⋯ (see `More`), over the row's end. */
function MoreButton({ more }: { readonly more: More }) {
	return (
		<IconButton
			aria-label={more.label}
			className={styles.more}
			density="compact"
			hierarchy="tertiary"
			onClick={more.onChoose}
			{...more.data}
		>
			<MoreHorizIcon />
		</IconButton>
	);
}

/** A label and a switch; read only without `onChange` (or while `disabled`: a write out). */
export function SwitchRow({ label, description, checked, onChange, disabled, Icon, data }: SwitchRowProps) {
	const off = onChange === undefined || disabled === true;
	const id = useId();
	return (
		// The whole row is the switch's label: a press anywhere on it turns it.
		<Item as="div" disabled={onChange === undefined} Icon={Icon}>
			<label className={styles.switchLabel} htmlFor={id}>
				<Label description={description} label={label} />
				<Switch.Root checked={checked} disabled={off} id={id} onCheckedChange={(on) => onChange?.(on)} {...data}>
					<Switch.Thumb />
				</Switch.Root>
			</label>
		</Item>
	);
}

/** A row's label, with its muted line under it when given. */
function Label({ label, description }: { readonly label: ReactNode; readonly description: ReactNode | undefined }) {
	if (description === undefined) return <span className={styles.label}>{label}</span>;
	return (
		<span className={styles.labelLines}>
			<span className={styles.label}>{label}</span>
			<span className={styles.description}>{description}</span>
		</span>
	);
}

/** A label after its icon and a checkbox at the end; the whole row its label. */
export function CheckRow({ label, checked, onChange, Icon, data }: CheckRowProps) {
	const id = useId();
	return (
		<Item as="div" Icon={Icon}>
			<label className={styles.switchLabel} htmlFor={id}>
				<span className={styles.label}>{label}</span>
				<Checkbox.Root checked={checked} id={id} onCheckedChange={(on: boolean) => onChange(on)} {...data}>
					<Checkbox.Indicator />
				</Checkbox.Root>
			</label>
		</Item>
	);
}

/**
 * A label and its value: with `onChoose` the whole row is its button and ends with ›; with `control`, the caller's
 * control stands at its end in the value's place.
 */
export function ValueRow({ label, value, control, onChoose, href, more, Icon, data }: ValueRowProps) {
	const end = (
		<span className={styles.end}>
			{control ?? <span className={styles.value}>{value}</span>}
			{(onChoose === undefined && href === undefined) || more !== undefined ? null : <ChevronRightIcon />}
		</span>
	);
	return (
		<Item
			as={href !== undefined ? "link" : onChoose === undefined ? "div" : "button"}
			data={data}
			href={href}
			Icon={Icon}
			more={more}
			onClick={onChoose}
		>
			<span className={styles.label}>{label}</span>
			{end}
		</Item>
	);
}

/**
 * A label and the chosen value's label; a press opens `options` (the chosen one checked), a pick applies it at once
 * (`onPick`): a menu on a wide viewport, a small sheet of choices on a phone. Read only without `onPick`.
 */
export function PickRow<V extends string>({ label, options, value, onPick, data }: PickRowProps<V>) {
	const narrow = useNarrowViewport();
	const shown = options.find((option) => option.value === value)?.label ?? "";
	if (onPick === undefined) return <ValueRow data={data} label={label} value={shown} />;
	const props = { label, options, value, onPick, shown, data };
	return narrow ? <PickSheetRow {...props} /> : <PickMenuRow {...props} />;
}

/** What a `PickRow`'s two forms take: its props and the chosen value's label. */
type PickProps<V extends string> = {
	readonly label: ReactNode;
	readonly options: readonly PickOption<V>[];
	readonly value: V;
	readonly onPick: (value: V) => void;
	readonly shown: string;
	readonly data: RowData | undefined;
};

/** The row's label and the chosen value's, then ›: the face both forms press. */
function PickFace({ label, shown }: { readonly label: ReactNode; readonly shown: string }) {
	return (
		<>
			<span className={styles.label}>{label}</span>
			<span className={styles.end}>
				<span className={styles.value}>{shown}</span>
				<ChevronRightIcon />
			</span>
		</>
	);
}

/** A wide viewport's `PickRow`: Elanor's menu of the values. */
function PickMenuRow<V extends string>({ label, options, value, onPick, shown, data }: PickProps<V>) {
	const popup = usePopup();
	return (
		<li className={styles.item}>
			<Menu.Root {...popup}>
				<Menu.Trigger render={<button className={styles.row} data-iconless="" type="button" {...data} />}>
					<PickFace label={label} shown={shown} />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							{options.map((option) => (
								<Menu.Item
									data-pick-option={option.value}
									endAdornment={option.value === value ? <CheckIcon /> : undefined}
									key={option.value}
									onClick={() => onPick(option.value)}
								>
									{option.label}
								</Menu.Item>
							))}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</li>
	);
}

/** A phone's `PickRow`: a small sheet titled by the label, one choice per value (✓ on the chosen); a pick closes it. */
function PickSheetRow<V extends string>({ label, options, value, onPick, shown, data }: PickProps<V>) {
	const [open, setOpen] = useState(false);
	return (
		<li className={styles.item}>
			<button
				className={styles.row}
				data-iconless=""
				data-narrow=""
				onClick={() => setOpen(true)}
				type="button"
				{...data}
			>
				<PickFace label={label} shown={shown} />
			</button>
			{open ? (
				<SmallSheet data={{ "data-pick-sheet": "" }} kind="row" onClose={() => setOpen(false)}>
					{(close, Title) => (
						<>
							<Title className={styles.pickTitle}>{label}</Title>
							<ChoiceList>
								{options.map((option) => (
									<ChoiceRow
										data={{ "data-pick-option": option.value }}
										end={option.value === value ? <CheckIcon /> : undefined}
										Icon={undefined}
										key={option.value}
										name={option.label}
										onChoose={() => {
											onPick(option.value);
											close();
										}}
									/>
								))}
							</ChoiceList>
						</>
					)}
				</SmallSheet>
			) : null}
		</li>
	);
}

/**
 * A label and a text field at its end, typed in place: each keystroke to `onChange`, Enter to `onSubmit`; `end`, a
 * control after the field (a secret's Show).
 */
export function InputRow({
	label,
	description,
	value,
	onChange,
	onSubmit,
	placeholder,
	secret = false,
	autoFocus = false,
	end,
	Icon,
	data,
}: InputRowProps) {
	const id = useId();
	return (
		<Item as="div" Icon={Icon}>
			<label className={styles.inputLabel} htmlFor={id}>
				<Label description={description} label={label} />
			</label>
			<span className={styles.inputEnd}>
				<input
					autoComplete="off"
					// biome-ignore lint/a11y/noAutofocus: a step's one field, asked for now (a sign-in's code).
					autoFocus={autoFocus}
					className={styles.input}
					id={id}
					onChange={(event) => onChange(event.currentTarget.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") onSubmit?.();
					}}
					placeholder={placeholder}
					type={secret ? "password" : "text"}
					value={value}
					{...data}
				/>
				{end}
			</span>
		</Item>
	);
}

/**
 * A text of up to two lines (all of it with `whole`), muted (`empty` while there is none), broken anywhere a word
 * doesn't fit, the whole row opening its editor.
 */
export function TextRow({ text, empty, onChoose, whole, data }: TextRowProps) {
	return (
		<Item
			as={onChoose === undefined ? "div" : "button"}
			data={{ "data-text": "", "data-whole": whole === true ? "" : undefined, ...data }}
			Icon={undefined}
			onClick={onChoose}
		>
			<span className={styles.text}>{text === "" ? empty : text}</span>
			{onChoose === undefined ? <span /> : <ChevronRightIcon className={styles.chevron} />}
		</Item>
	);
}

/**
 * An action: its icon, its label in the link colour (the danger colour with `danger`, the text's with `plain`); the
 * whole row its button.
 */
export function ActionRow({ label, Icon, onChoose, href, danger, plain, disabled, data }: ActionRowProps) {
	return (
		<Item
			as={href === undefined ? "button" : "link"}
			data={data}
			href={href}
			disabled={disabled}
			Icon={Icon}
			onClick={onChoose}
			tone={danger === true ? "danger" : plain === true ? "plain" : "action"}
		>
			<span className={styles.label}>{label}</span>
			<span />
		</Item>
	);
}

/**
 * A row folding the rows below it open in place, the whole row its button: its label (a muted line under it with
 * `description`), then at its end their count while folded and ▾, or ▴ while open. The things plugin's own views draw
 * it (the add sheet's Configuration, a place's kind groups on Settings and in `HereRows`); the rows it folds are the
 * caller's, drawn below it while `open`.
 */
export function FoldRow({
	label,
	description,
	count,
	open,
	onToggle,
	Icon,
	data,
}: {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	readonly count: number;
	readonly open: boolean;
	readonly onToggle: () => void;
	readonly Icon?: ComponentType;
	readonly data?: RowData;
}) {
	return (
		<Item as="button" data={data} expanded={open} Icon={Icon} onClick={onToggle}>
			<Label description={description} label={label} />
			<span className={styles.end}>
				{open ? null : <span className={styles.value}>{count}</span>}
				{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			</span>
		</Item>
	);
}

/** A list of `ChoiceRow`s: a `RowList`. */
export function ChoiceList({ children }: { readonly children: ReactNode }) {
	return <RowList>{children}</RowList>;
}

/** A choice (see the file's head), on the rows' one grid; `data` its test and probe hooks. */
export function ChoiceRow({ Icon, name, end, onChoose, href, current, depth, disabled, more, data }: ChoiceRowProps) {
	const narrow = useNarrowViewport();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
		"data-more": more === undefined ? undefined : "",
		"data-current": current === true ? "" : undefined,
		"data-iconless": Icon === undefined ? "" : undefined,
		// The chosen option, not the page shown: "true", never "page".
		"aria-current": current === true ? ("true" as const) : undefined,
		style: depth === undefined ? undefined : ({ "--row-depth": depth } as CSSProperties),
		...data,
	};
	const content = (
		<>
			{Icon === undefined ? null : (
				<span className={styles.icon}>
					<Icon />
				</span>
			)}
			<span className={styles.label}>{name}</span>
			<span className={styles.end}>{end}</span>
		</>
	);
	return (
		<li className={styles.item}>
			{href === undefined ? (
				<button {...shared} disabled={disabled} onClick={onChoose} type="button">
					{content}
				</button>
			) : (
				<a {...shared} href={href} onClick={onChoose}>
					{content}
				</a>
			)}
			{more === undefined ? null : <MoreButton more={more} />}
		</li>
	);
}

/** The one search field above a list (see the file's head); `onChange` gets each keystroke's text. */
export function SearchField({ placeholder, value, onChange, autoFocus = true, data }: SearchFieldProps) {
	const narrow = useNarrowViewport();
	return (
		// Room for the field's focus ring: a sheet's scrolling body would cut it at the top.
		<div className={styles.search}>
			<Input
				aria-label={placeholder}
				// A list's search, asked for by opening it; not on a phone, whose keyboard would cover the list.
				autoFocus={autoFocus && !narrow}
				maxLength={QUERY_MAX}
				onValueChange={(next: string) => onChange(next)}
				placeholder={placeholder}
				value={value}
				{...data}
			/>
		</div>
	);
}
