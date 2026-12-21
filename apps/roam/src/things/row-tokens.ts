// The rows a settings list is made of (target §18, `/v1/web`): their tokens and the props they take. A thing's
// Settings face and every kind's Settings part draw only these, so they all look alike, a row 48 px tall on a phone, a
// full-width separator under each, on one grid (the icon column, the label at the start, the end).
// - `RowList`: the list a group of rows sits in; `RowHeading`, a group's small heading ("Share", "Manage").
// - `SwitchRow`: a label (a muted line under it with `description`) and a switch at the end; read only without
//   `onChange`; with `more`, a ⋯ of its own after the switch (its one sheet), apart from the row's press, which turns
//   the switch.
// - `CheckRow`: a label and a checkbox at the end (a make step's "Start with").
// - `ValueRow`: a label (a muted line under it with `description`) and its value at the end; with `onChoose`, the whole
//   row its button with a › (it opens a picker, a sheet), with `href` its link; with `control`, a control of the
//   caller's at the end instead (a model picker's trigger); with `more`, a ⋯ of its own at the end (its one sheet)
//   beside the row's press, which then has no ›.
// - `PickRow`: a `ValueRow` whose press opens the values (the chosen one checked): a menu on a wide viewport, a small
//   sheet of choices on a phone (its own history entry), or a dropdown at both widths. `onPick` applies one.
// - `InputRow`: a label (a muted line under it with `description`) and a text field at the end, typed in place; Enter
//   hands its text on (a sign-in's code, an invite's note).
// - `TextRow`: a text of up to two lines (all of it with `whole`), muted, the whole row opening its editor (›).
// - `ActionRow`: an action with its icon, in the link colour (`danger`: the danger colour; `plain`: the text's, for a
//   row that opens a step of its own, Move…), the whole row its button, or its link with `href`.
// - `RowNote`: a muted line between rows: a part's description, a fixed thing's 🔒 line, an inherited part's line.
// - `SearchField`: the one search above a list (the add sheet's, a picker's, a long list's): full width, its
//   placeholder its name, bounded by the query's wire bound, focused on open where a keyboard is (not on a phone, whose
//   keyboard would cover the list).
// - `ChoiceRow` in a `RowList`: a choice among others (the add sheet's kinds, a picker's places, a sheet's entries):
//   the whole row its control, its name at the start, a muted end (a plugin, "Override here", ✓); `href` makes it a
//   link (the base's listener follows a plain click on the page, a modified one is the browser's), `current` marks
//   where the person is, `depth` indents it a step per level (a path), `disabled` holds a button, `more` adds a ⋯ of
//   its own at the end (its one sheet).
// A pressed row is a link or an action, never both: `href` (as `useLinks().href` or `useLinkHref()` answers it, a
// plain click the page follows) or `onChoose` (which `disabled` holds). Their props say so: a link carries no press
// running beside the page following it, nor a `disabled` a link can't honour. A `ValueRow` or `ChoiceRow` with
// neither is inert (a value shown, the current choice); an `ActionRow` has one.
// Tokens only, in the base's page code (`/v1/web`); the rows behind them are the things plugin's
// (`plugins/things/rows.tsx`), so a live apply of that plugin changes them on every open page.

import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentType, ReactNode } from "react";

/** The things layer's names on the page: its row tokens. */
const thingsWeb = plugin("pi.things");

/** Test and probe hooks a row carries. */
export type RowData = Readonly<Record<`data-${string}`, string | undefined>>;

/** What a `RowList` takes. */
export type RowListProps = { readonly children: ReactNode; readonly data?: RowData };

/** A list of rows. */
export const RowList = thingsWeb.component<RowListProps>("row-list");

/** A group's heading, above its `RowList`. */
export const RowHeading = thingsWeb.component<{ readonly children: ReactNode }>("row-heading");

/** What a `RowNote` takes. */
export type RowNoteProps = {
	readonly children: ReactNode;
	readonly Icon?: ComponentType;
	/** A control at its end (an inherited part's Override here or Hide switch). */
	readonly end?: ReactNode;
	readonly data?: RowData;
};

/** A muted line: a description above a part's rows, or a line of its own (`Icon` before it: the fixed line's lock). */
export const RowNote = thingsWeb.component<RowNoteProps>("row-note");

/** What a `SwitchRow` takes. */
export type SwitchRowProps = {
	readonly label: ReactNode;
	/** A muted line under the label saying what it means. */
	readonly description?: ReactNode;
	readonly checked: boolean;
	readonly onChange?: (checked: boolean) => void;
	readonly disabled?: boolean;
	/** A ⋯ of its own after the switch (its one sheet), a target apart from the row's press. */
	readonly more?: More;
	/**
	 * Where the row's press goes (what the switch is about: a plugin's view): the row is a link ending with ›, and only
	 * the switch turns, a target of its own before the ›. Without it, a press anywhere on the row turns the switch.
	 */
	readonly href?: string;
	readonly Icon?: ComponentType;
	readonly data?: RowData;
};

/** A label and a switch; read only without `onChange` (or while `disabled`: a write out). */
export const SwitchRow = thingsWeb.component<SwitchRowProps>("switch-row");

/** What a `CheckRow` takes. */
export type CheckRowProps = {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	readonly checked: boolean;
	readonly onChange?: (checked: boolean) => void;
	readonly disabled?: boolean;
	readonly data?: RowData;
};

/** A label and a checkbox at the end; the whole row its label. */
export const CheckRow = thingsWeb.component<CheckRowProps>("check-row");

/**
 * A row's ⋯: its one sheet (or menu), a button of its own at the row's end beside the row's own press, named by
 * `label` ("Actions for Plan").
 */
export type More = { readonly label: string; readonly onChoose: () => void; readonly data?: RowData };

/** What a `ValueRow` takes. */
export type ValueRowProps = (
	| { readonly href?: string; readonly onChoose?: never }
	| { readonly href?: never; readonly onChoose?: () => void }
) & {
	readonly label: ReactNode;
	/** A muted line under the label saying what it means. */
	readonly description?: ReactNode;
	readonly value?: ReactNode;
	readonly control?: ReactNode;
	/** A ⋯ of its own at its end (its one sheet) beside the row's press, which then has no ›. */
	readonly more?: More;
	readonly Icon?: ComponentType;
	readonly data?: RowData;
};

/**
 * A label and its value: with `onChoose` the whole row is its button and ends with ›, with `href` its link (Copy link,
 * a new tab: a real link) ending with ›, never both; without either, a value shown; with `control`, the caller's
 * control stands at its end in the value's place.
 */
export const ValueRow = thingsWeb.component<ValueRowProps>("value-row");

/** One value a `PickRow` offers. */
export type PickOption<V extends string> = { readonly value: V; readonly label: string };

/** What a `PickRow` takes: its values are `V`s. */
export type PickRowProps<V extends string> = (
	| { readonly presentation?: never; readonly pending?: never }
	| {
			/** A short list anchored to its value, even in a phone drawer. */
			readonly presentation: "dropdown";
			/** Keep the trigger for focus, but hold further picks while a write is out. */
			readonly pending?: boolean;
	  }
) & {
	readonly label: ReactNode;
	/** A muted line under the label saying what it means. */
	readonly description?: ReactNode;
	readonly options: readonly PickOption<V>[];
	readonly value: V;
	/** Shown as the value while no option is `value` (a choice not made yet), never among the options. */
	readonly placeholder?: string;
	readonly onPick?: (value: V) => void;
	readonly data?: RowData;
};

/** `PickRow`'s token, over values as plain strings (`PickRow` gives it its callers' value type). */
const PickRowToken = thingsWeb.component<PickRowProps<string>>("pick-row");

/**
 * A label and the chosen value's label; a press opens `options` (the chosen one checked), a pick applies it at once
 * (`onPick`): a menu on desktop and a sheet on a phone, or a dropdown at both widths. Read only without `onPick`.
 */
export const PickRow = PickRowToken as ComponentToken<PickRowProps<string>> &
	// A token can't be generic; the row hands `onPick` only values of `options`, the caller's `V`s.
	(<V extends string>(props: PickRowProps<V>) => ReactNode);

/** What an `InputRow` takes. */
export type InputRowProps = {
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
	readonly data?: RowData;
};

/**
 * A label and a text field at its end, typed in place: each keystroke to `onChange`, Enter to `onSubmit`; `end`, a
 * control after the field (a secret's Show).
 */
export const InputRow = thingsWeb.component<InputRowProps>("input-row");

/** What a `TextRow` takes. */
export type TextRowProps = {
	readonly text: string;
	readonly empty: string;
	readonly onChoose?: () => void;
	/** Shows the whole text, on as many lines as it takes (a path, which must never be cut), not its first two. */
	readonly whole?: boolean;
	readonly data?: RowData;
};

/**
 * A text of up to two lines (all of it with `whole`), muted (`empty` while there is none), broken anywhere a word
 * doesn't fit, the whole row opening its editor.
 */
export const TextRow = thingsWeb.component<TextRowProps>("text-row");

/** What an `ActionRow` takes. */
export type ActionRowProps = (
	| { readonly href: string; readonly onChoose?: never; readonly disabled?: never }
	| { readonly href?: never; readonly onChoose: () => void; readonly disabled?: boolean }
) & {
	readonly label: ReactNode;
	readonly Icon?: ComponentType;
	readonly danger?: boolean;
	readonly plain?: boolean;
	readonly data?: RowData;
};

/**
 * An action: its icon, its label in the link colour (the danger colour with `danger`, the text's with `plain`); the
 * whole row its button (`onChoose`), or its link (`href`).
 */
export const ActionRow = thingsWeb.component<ActionRowProps>("action-row");

/** What a `ChoiceRow` takes. */
export type ChoiceRowProps = (
	| { readonly href?: string; readonly onChoose?: never; readonly disabled?: never }
	| { readonly href?: never; readonly onChoose?: () => void; readonly disabled?: boolean }
) & {
	readonly Icon: ComponentType | undefined;
	readonly name: ReactNode;
	readonly description?: ReactNode;
	readonly end?: ReactNode;
	readonly current?: boolean;
	readonly depth?: number;
	/** A ⋯ of its own at its end (its one sheet). */
	readonly more?: More;
	readonly data?: RowData;
};

/** A choice (see the file's head), on the rows' one grid; `data` its test and probe hooks. */
export const ChoiceRow = thingsWeb.component<ChoiceRowProps>("choice-row");

/** What a `SearchField` takes. */
export type SearchFieldProps = {
	readonly placeholder: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	/** `false`: never focused on open (a filter inside a section opened for something else, Share's). */
	readonly autoFocus?: boolean;
	/** Accessible label for an optional clear button. While it is shown, Escape clears the field too. */
	readonly clearLabel?: string;
	readonly data?: RowData;
};

/** The one search field above a list (see the file's head); `onChange` gets each keystroke's text. */
export const SearchField = thingsWeb.component<SearchFieldProps>("search-field");
