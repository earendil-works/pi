// The rows a settings list is made of, on one grid: what the tokens of `row-tokens.ts` (`/v1/web`) draw.
// The things plugin's own views draw these directly, and `FoldRow` and `ActRow`, which have no token.

import { Checkbox, Dropdown, IconButton, Input, Search, Switch } from "@earendil-works/elanor-react";
import { QUERY_MAX } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	Menu,
	MoreHorizIcon,
	useNarrowViewport,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type {
	ActionRowProps,
	CheckRowProps,
	ChoiceRowProps,
	InputRowProps,
	More,
	PickOption,
	PickRowProps,
	RowData,
	RowListProps,
	RowNoteProps,
	SearchFieldProps,
	SwitchRowProps,
	TextRowProps,
	ValueRowProps,
} from "@earendil-works/pi-roam/v1/web/kit";
import {
	type ComponentType,
	type CSSProperties,
	type ReactElement,
	type ReactNode,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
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
	current,
	depth,
	data,
	more,
	aside,
}: {
	readonly Icon: ComponentType | undefined;
	readonly children: ReactNode;
	/** A button (pressed: `onClick`), a link (to `href`), or neither. */
	readonly as: "div" | "button" | "link";
	readonly href?: string;
	readonly onClick?: () => void;
	readonly disabled?: boolean;
	readonly tone?: "action" | "plain" | "danger";
	/** A button folding rows open: whether they are (`aria-expanded`). */
	readonly expanded?: boolean;
	readonly current?: boolean;
	readonly depth?: number;
	readonly data?: RowData;
	readonly more?: RowAct;
	/** A control of its own over the row's end, before its › (a linked switch row's switch). */
	readonly aside?: ReactNode;
}) {
	const narrow = useNarrowViewport();
	const shared = {
		className: styles.row,
		"data-narrow": narrow ? "" : undefined,
		"data-more": more === undefined ? undefined : "",
		"data-aside": aside === undefined ? undefined : "",
		"data-iconless": Icon === undefined ? "" : undefined,
		"data-tone": tone,
		"data-current": current === true ? "" : undefined,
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
				<a {...shared} href={href}>
					{content}
				</a>
			) : (
				<div {...shared} data-disabled={disabled === true ? "" : undefined}>
					{content}
				</div>
			)}
			{more === undefined ? null : <MoreButton more={more} />}
			{aside === undefined ? null : <span className={styles.aside}>{aside}</span>}
		</li>
	);
}

/** A row's own act at its end: a `More` (⋯), or another act with its own icon (`ActRow`). */
export type RowAct = More & {
	readonly Icon?: ComponentType;
	readonly renderMenu?: (trigger: ReactElement) => ReactNode;
};

/** A row's ⋯ (see `More`), or its own act's icon, over the row's end. */
function MoreButton({ more }: { readonly more: RowAct }) {
	const Icon = more.Icon ?? MoreHorizIcon;
	const trigger = (
		<IconButton
			aria-label={more.label}
			className={styles.more}
			density="compact"
			hierarchy="tertiary"
			onClick={more.renderMenu === undefined ? more.onChoose : undefined}
			{...more.data}
		>
			<Icon />
		</IconButton>
	);
	return more.renderMenu === undefined ? trigger : more.renderMenu(trigger);
}

/** A label and a switch; read only without `onChange` (or while `disabled`: a write out). */
export function SwitchRow({ label, description, checked, onChange, disabled, more, href, Icon, data }: SwitchRowProps) {
	const off = onChange === undefined || disabled === true;
	const id = useId();
	if (href !== undefined)
		// The row's press opens `href` (its › says so); the switch is a target of its own over the row's end, named by
		// the row's label.
		return (
			<Item
				aside={
					<Switch.Root
						aria-labelledby={id}
						checked={checked}
						disabled={off}
						onCheckedChange={(on) => onChange?.(on)}
						{...data}
					>
						<Switch.Thumb />
					</Switch.Root>
				}
				as="link"
				href={href}
				Icon={Icon}
			>
				<Label description={description} id={id} label={label} />
				<span className={styles.end}>
					<ChevronRightIcon />
				</span>
			</Item>
		);
	return (
		// The whole row is the switch's label: a press anywhere on it turns it; its ⋯ stands apart, after it.
		<Item as="div" disabled={onChange === undefined} Icon={Icon} more={more}>
			<label className={styles.switchLabel} htmlFor={id}>
				<Label description={description} label={label} />
				<Switch.Root checked={checked} disabled={off} id={id} onCheckedChange={(on) => onChange?.(on)} {...data}>
					<Switch.Thumb />
				</Switch.Root>
			</label>
		</Item>
	);
}

/** A row's label, with its muted line under it when given; `id`, the label's (what names a control of the row's). */
function Label({
	label,
	description,
	descriptionId,
	id,
}: {
	readonly label: ReactNode;
	readonly description: ReactNode | undefined;
	readonly descriptionId?: string;
	readonly id?: string;
}) {
	if (description === undefined)
		return (
			<span className={styles.label} id={id}>
				{label}
			</span>
		);
	return (
		<span className={styles.labelLines}>
			<span className={styles.label} id={id}>
				{label}
			</span>
			<span className={styles.description} id={descriptionId}>
				{description}
			</span>
		</span>
	);
}

/** A label and a checkbox at the end; the whole row its label. */
export function CheckRow({ label, description, checked, onChange, disabled, data }: CheckRowProps) {
	const id = useId();
	const labelId = `${id}-label`;
	const descriptionId = description === undefined ? undefined : `${id}-description`;
	return (
		<Item as="div" disabled={onChange === undefined} Icon={undefined}>
			<label className={styles.switchLabel} htmlFor={id}>
				<Label description={description} descriptionId={descriptionId} id={labelId} label={label} />
				<Checkbox.Root
					aria-describedby={descriptionId}
					aria-labelledby={labelId}
					checked={checked}
					disabled={onChange === undefined || disabled === true}
					id={id}
					onCheckedChange={(on: boolean) => onChange?.(on)}
					{...data}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
			</label>
		</Item>
	);
}

/**
 * A label and its value: with `onChoose` the whole row is its button and ends with ›, with `href` its link; with
 * `control`, the caller's control stands at its end in the value's place.
 */
export function ValueRow({ label, description, value, control, onChoose, href, more, Icon, data }: ValueRowProps) {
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
			<Label description={description} label={label} />
			{end}
		</Item>
	);
}

/**
 * A label, the whole row its button (`onChoose`), with an act of its own beside it at its end: an icon button (`act`:
 * its words, its icon, its press), so the row ends with no ›. The things plugin's own views draw it (an open invite
 * link's Revoke).
 */
export function ActRow({
	label,
	description,
	onChoose,
	act,
	Icon,
	data,
}: {
	readonly label: ReactNode;
	readonly description: ReactNode;
	readonly onChoose: () => void;
	readonly act: More & { readonly Icon: ComponentType };
	readonly Icon?: ComponentType;
	readonly data?: RowData;
}) {
	return (
		<Item as="button" data={data} Icon={Icon} more={act} onClick={onChoose}>
			<Label description={description} label={label} />
			<span className={styles.end} />
		</Item>
	);
}

/**
 * A label and the chosen value's label; a press opens `options` (the chosen one checked), a pick applies it at once
 * (`onPick`): a menu on desktop and a sheet on a phone, or a dropdown at both widths. Read only without `onPick`.
 */
export function PickRow<V extends string>({
	label,
	description,
	options,
	value,
	placeholder,
	onPick,
	data,
	presentation,
	pending,
}: PickRowProps<V>) {
	const narrow = useNarrowViewport();
	const shown = options.find((option) => option.value === value)?.label ?? placeholder ?? "";
	if (onPick === undefined) return <ValueRow data={data} description={description} label={label} value={shown} />;
	const props = { label, description, options, value, onPick, shown, data };
	if (presentation === "dropdown") return <PickDropdownRow {...props} pending={pending} />;
	return narrow ? <PickSheetRow {...props} /> : <PickMenuRow {...props} />;
}

/** What a `PickRow`'s editable forms take: its props and the chosen value's label. */
type PickProps<V extends string> = {
	readonly label: ReactNode;
	readonly description: ReactNode | undefined;
	readonly options: readonly PickOption<V>[];
	readonly value: V;
	readonly onPick: (value: V) => void;
	readonly shown: string;
	readonly data: RowData | undefined;
};

/** The row's label (its line under it) and the chosen value's, then ›: the face both forms press. */
function PickFace({
	label,
	description,
	shown,
}: {
	readonly label: ReactNode;
	readonly description: ReactNode | undefined;
	readonly shown: string;
}) {
	return (
		<>
			<Label description={description} label={label} />
			<span className={styles.end}>
				<span className={styles.value}>{shown}</span>
				<ChevronRightIcon />
			</span>
		</>
	);
}

/** A short list anchored to the value. Losing Edit unmounts this picker, dismissing the popup. */
function PickDropdownRow<V extends string>({
	label,
	description,
	options,
	value,
	onPick,
	data,
	pending,
}: PickProps<V> & { readonly pending?: boolean }) {
	const id = useId();
	const popup = usePopup();
	// A new value from another writer may remove the focused option. Dismiss the list and return focus to the trigger.
	const [openedAt, setOpenedAt] = useState(value);
	useLayoutEffect(() => {
		if (popup.open && (pending || openedAt !== value)) popup.onOpenChange(false);
	}, [popup, pending, openedAt, value]);
	const picker = (
		<Dropdown.Root<V>
			items={options}
			onOpenChange={(open, details) => {
				if (open) setOpenedAt(value);
				popup.onOpenChange(open, details);
			}}
			onValueChange={(next, details) => {
				// While open, only an item press commits. Base UI also reports a reset to the initial
				// value when a selected option disappears. Closed-trigger typeahead is a real pick.
				if (popup.open && details.reason !== "item-press") return;
				if (!pending && next !== null && next !== value) onPick(next);
			}}
			open={popup.open}
			readOnly={pending}
			value={value}
		>
			<Dropdown.Trigger
				aria-describedby={description === undefined ? undefined : `${id}-description`}
				aria-labelledby={`${id}-label ${id}-value`}
				id={id}
				variant="ghost"
			>
				<Dropdown.Value id={`${id}-value`} />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner align="end">
					<Dropdown.Popup>
						<Dropdown.List>
							{options.map((item) => (
								<Dropdown.Item data-pick-option={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
	return (
		<ValueRow
			control={picker}
			data={data}
			description={description === undefined ? undefined : <span id={`${id}-description`}>{description}</span>}
			label={
				<label htmlFor={id} id={`${id}-label`}>
					{label}
				</label>
			}
		/>
	);
}

/** A wide viewport's `PickRow`: Elanor's menu of the values. */
function PickMenuRow<V extends string>({ label, description, options, value, onPick, shown, data }: PickProps<V>) {
	const popup = usePopup();
	return (
		<li className={styles.item}>
			<Menu.Root popup={popup}>
				<Menu.Trigger render={<button className={styles.row} data-iconless="" type="button" {...data} />}>
					<PickFace description={description} label={label} shown={shown} />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							{options.map((option) => (
								<Menu.Item
									aria-checked={option.value === value}
									data-pick-option={option.value}
									endAdornment={option.value === value ? <CheckIcon /> : undefined}
									key={option.value}
									onClick={() => onPick(option.value)}
									role="menuitemradio"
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
function PickSheetRow<V extends string>({ label, description, options, value, onPick, shown, data }: PickProps<V>) {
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
				<PickFace description={description} label={label} shown={shown} />
			</button>
			{open ? (
				<SmallSheet data={{ "data-pick-sheet": "" }} kind="row" onClose={() => setOpen(false)}>
					{(close, Title) => (
						<>
							<Title className={styles.pickTitle}>{label}</Title>
							<RowList>
								{options.map((option) => (
									<ChoiceRow
										current={option.value === value}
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
							</RowList>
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
	data,
}: InputRowProps) {
	const id = useId();
	return (
		<Item as="div" Icon={undefined}>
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
						const { isComposing, keyCode } = event.nativeEvent;
						if (isComposing || keyCode === 229) return;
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
 * whole row its button, or its link with `href`.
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
 * `description`), then at its end their count while folded (none while it is not known yet) and ▾, or ▴ while open.
 * The things plugin's own views draw it (the add sheet's Configuration, a place's kind groups on Settings and in
 * `HereRows`, the invite sheet's Options); the rows it folds are the caller's, drawn below it while `open`.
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
	readonly count: number | undefined;
	readonly open: boolean;
	readonly onToggle: () => void;
	readonly Icon?: ComponentType;
	readonly data?: RowData;
}) {
	return (
		<Item as="button" data={data} expanded={open} Icon={Icon} onClick={onToggle}>
			<Label description={description} label={label} />
			<span className={styles.end}>
				{open || count === undefined ? null : <span className={styles.value}>{count}</span>}
				{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			</span>
		</Item>
	);
}

/** A choice (see the file's head), on the rows' one grid; `data` its test and probe hooks. */
export function ChoiceRow({
	Icon,
	name,
	description,
	end,
	onChoose,
	href,
	current,
	depth,
	disabled,
	more,
	data,
}: Omit<ChoiceRowProps, "more"> & { readonly more?: RowAct }) {
	return (
		<Item
			as={href === undefined ? "button" : "link"}
			current={current}
			data={data}
			depth={depth}
			disabled={disabled}
			href={href}
			Icon={Icon}
			more={more}
			onClick={onChoose}
		>
			<Label label={name} description={description} />
			<span className={styles.end}>{end}</span>
		</Item>
	);
}

/** The one search field above a list (see the file's head); `onChange` gets each keystroke's text. */
export function SearchField({ placeholder, value, onChange, autoFocus = true, clearLabel, data }: SearchFieldProps) {
	const narrow = useNarrowViewport();
	const input = useRef<HTMLInputElement>(null);
	const props = {
		"aria-label": placeholder,
		// A list's search, asked for by opening it; not on a phone, whose keyboard would cover the list.
		autoFocus: autoFocus && !narrow,
		maxLength: QUERY_MAX,
		onValueChange: onChange,
		placeholder,
		value,
		...data,
	};
	const clear = () => {
		onChange("");
		input.current?.focus();
	};
	return (
		// Room for the field's focus ring: a sheet's scrolling body would cut it at the top.
		<div className={styles.search}>
			{clearLabel === undefined ? (
				<Input {...props} />
			) : (
				<Search
					{...props}
					ref={input}
					type="search"
					endAdornment={
						value === "" ? undefined : (
							<IconButton aria-label={clearLabel} density="compact" hierarchy="tertiary" onClick={clear}>
								<CloseIcon />
							</IconButton>
						)
					}
					onKeyDown={(event) => {
						const { isComposing, keyCode } = event.nativeEvent;
						if (event.key !== "Escape" || value === "" || isComposing || keyCode === 229) return;
						event.preventDefault();
						event.stopPropagation();
						clear();
					}}
				/>
			)}
		</div>
	);
}
