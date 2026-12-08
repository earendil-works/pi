// The rows a settings list is made of (`/v1/web`, beside `ChoiceRow`, on its grid: the icon column, the label at the
// start, the end): a thing's Settings face and every kind's Settings part draw only these, so they all look alike, a
// row 48 px tall on a phone, a full-width separator under each.
// - `RowList`: the list a group of rows sits in; `RowHeading`, a group's small heading ("Share", "Manage").
// - `SwitchRow`: a label (a muted line under it with `description`) and a switch at the end; read only without
//   `onChange`.
// - `CheckRow`: a label after its icon and a checkbox at the end (a make step's "Start with").
// - `ValueRow`: a label and its value at the end; with `onChoose`, the whole row its button with a › (it opens a
//   picker, a sheet); with `control`, a control of the caller's at the end instead (a model picker's trigger).
// - `PickRow`: a `ValueRow` whose press opens the values (the chosen one checked): a menu on a wide viewport, a small
//   sheet of choices on a phone (its own history entry); `onPick` applies one.
// - `InputRow`: a label (a muted line under it with `description`) and a text field at the end, typed in place; Enter
//   hands its text on (a sign-in's code, an invite's note).
// - `TextRow`: a text of up to two lines, muted, the whole row opening its editor (›).
// - `ActionRow`: an action with its icon, in the link colour (`danger`: the danger colour; `plain`: the text's, for a
//   row that opens a step of its own, Move…), the whole row its button.
// - `RowNote`: a muted line between rows: a part's description, a fixed thing's 🔒 line, an inherited part's line.
// - `SearchField`: the one search above a list (the add sheet's, a picker's, a long list's): full width, its
//   placeholder its name, bounded by the query's wire bound, focused on open where a keyboard is (not on a phone, whose
//   keyboard would cover the list).
// - `ChoiceRow` in a `ChoiceList`: a choice among others (the add sheet's kinds, a picker's places, a sheet's entries):
//   the whole row its control, its name at the start, a muted end (a plugin, "Override here", ✓); `href` makes it a
//   link (the base's listener follows a plain click on the page, a modified one is the browser's), `current` marks
//   where the person is, `depth` indents it a step per level (a path), `disabled` holds a button.

import { Checkbox, Input, Menu, Switch } from "@earendil-works/elanor-react";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import { CheckIcon, ChevronRightIcon, useLinkHref, useNarrowViewport, usePopup } from "@earendil-works/p4/v1/web";
import { type ComponentType, type CSSProperties, type ReactNode, useId, useState } from "react";
import { SmallSheet } from "./row-sheet.tsx";
import styles from "./rows.module.css";

/** Test and probe hooks a row carries. */
type Data = Readonly<Record<`data-${string}`, string | undefined>>;

/** A list of rows. */
export function RowList({ children, data }: { readonly children: ReactNode; readonly data?: Data }) {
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
export function RowNote({
	children,
	Icon,
	end,
	data,
}: {
	readonly children: ReactNode;
	readonly Icon?: ComponentType;
	/** A control at its end (an inherited part's Override here or Hide switch). */
	readonly end?: ReactNode;
	readonly data?: Data;
}) {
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
	onClick,
	disabled,
	tone,
	data,
}: {
	readonly Icon: ComponentType | undefined;
	readonly children: ReactNode;
	readonly as: "div" | "button";
	readonly onClick?: () => void;
	readonly disabled?: boolean;
	readonly tone?: "action" | "plain" | "danger";
	readonly data?: Data;
}) {
	const narrow = useNarrowViewport();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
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
				<button {...shared} disabled={disabled} onClick={onClick} type="button">
					{content}
				</button>
			) : (
				<div {...shared} data-disabled={disabled === true ? "" : undefined}>
					{content}
				</div>
			)}
		</li>
	);
}

/** A label and a switch; read only without `onChange` (or while `disabled`: a write out). */
export function SwitchRow({
	label,
	description,
	checked,
	onChange,
	disabled,
	Icon,
	data,
}: {
	readonly label: ReactNode;
	/** A muted line under the label saying what it means. */
	readonly description?: ReactNode;
	readonly checked: boolean;
	readonly onChange?: (checked: boolean) => void;
	readonly disabled?: boolean;
	readonly Icon?: ComponentType;
	readonly data?: Data;
}) {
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
export function CheckRow({
	label,
	checked,
	onChange,
	Icon,
	data,
}: {
	readonly label: ReactNode;
	readonly checked: boolean;
	readonly onChange: (checked: boolean) => void;
	readonly Icon?: ComponentType;
	readonly data?: Data;
}) {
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
export function ValueRow({
	label,
	value,
	control,
	onChoose,
	Icon,
	data,
}: {
	readonly label: ReactNode;
	readonly value?: ReactNode;
	readonly control?: ReactNode;
	readonly onChoose?: () => void;
	readonly Icon?: ComponentType;
	readonly data?: Data;
}) {
	const end = (
		<span className={styles.end}>
			{control ?? <span className={styles.value}>{value}</span>}
			{onChoose === undefined ? null : <ChevronRightIcon />}
		</span>
	);
	return (
		<Item as={onChoose === undefined ? "div" : "button"} data={data} Icon={Icon} onClick={onChoose}>
			<span className={styles.label}>{label}</span>
			{end}
		</Item>
	);
}

/** One value a `PickRow` offers. */
export type PickOption<V extends string> = { readonly value: V; readonly label: string };

/**
 * A label and the chosen value's label; a press opens `options` (the chosen one checked), a pick applies it at once
 * (`onPick`): a menu on a wide viewport, a small sheet of choices on a phone. Read only without `onPick`.
 */
export function PickRow<V extends string>({
	label,
	options,
	value,
	onPick,
	data,
}: {
	readonly label: ReactNode;
	readonly options: readonly PickOption<V>[];
	readonly value: V;
	readonly onPick?: (value: V) => void;
	readonly data?: Data;
}) {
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
	readonly data: Data | undefined;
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
}: {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly onSubmit?: () => void;
	readonly placeholder?: string;
	/** Masked while typed. */
	readonly secret?: boolean;
	readonly autoFocus?: boolean;
	readonly end?: ReactNode;
	readonly Icon?: ComponentType;
	readonly data?: Data;
}) {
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

/** A text of up to two lines, muted (`empty` while there is none), the whole row opening its editor. */
export function TextRow({
	text,
	empty,
	onChoose,
	data,
}: {
	readonly text: string;
	readonly empty: string;
	readonly onChoose?: () => void;
	readonly data?: Data;
}) {
	return (
		<Item
			as={onChoose === undefined ? "div" : "button"}
			data={{ "data-text": "", ...data }}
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
export function ActionRow({
	label,
	Icon,
	onChoose,
	danger,
	plain,
	disabled,
	data,
}: {
	readonly label: ReactNode;
	readonly Icon?: ComponentType;
	readonly onChoose: () => void;
	readonly danger?: boolean;
	readonly plain?: boolean;
	readonly disabled?: boolean;
	readonly data?: Data;
}) {
	return (
		<Item
			as="button"
			data={data}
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

/** A list of `ChoiceRow`s: a `RowList`. */
export function ChoiceList({ children }: { readonly children: ReactNode }) {
	return <RowList>{children}</RowList>;
}

/** A choice (see the file's head), on the rows' one grid; `data` its test and probe hooks. */
export function ChoiceRow({
	Icon,
	name,
	end,
	onChoose,
	href,
	current,
	depth,
	disabled,
	data,
}: {
	readonly Icon: ComponentType | undefined;
	readonly name: ReactNode;
	readonly end?: ReactNode;
	readonly onChoose?: () => void;
	readonly href?: string;
	readonly current?: boolean;
	readonly depth?: number;
	readonly disabled?: boolean;
	readonly data?: Data;
}) {
	const narrow = useNarrowViewport();
	const linkHref = useLinkHref();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
		"data-current": current === true ? "" : undefined,
		"data-iconless": Icon === undefined ? "" : undefined,
		"aria-current": current === true ? ("page" as const) : undefined,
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
				<a {...shared} href={linkHref(href)} onClick={onChoose}>
					{content}
				</a>
			)}
		</li>
	);
}

/** The one search field above a list (see the file's head); `onChange` gets each keystroke's text. */
export function SearchField({
	placeholder,
	value,
	onChange,
	data,
}: {
	readonly placeholder: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly data?: Data;
}) {
	const narrow = useNarrowViewport();
	return (
		// Room for the field's focus ring: a sheet's scrolling body would cut it at the top.
		<div className={styles.search}>
			<Input
				aria-label={placeholder}
				// A list's search, asked for by opening it; not on a phone, whose keyboard would cover the list.
				autoFocus={!narrow}
				maxLength={QUERY_MAX}
				onValueChange={(next: string) => onChange(next)}
				placeholder={placeholder}
				value={value}
				{...data}
			/>
		</div>
	);
}
