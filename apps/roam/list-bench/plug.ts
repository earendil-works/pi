// What a list gives the bench: a file in `lists/` whose default export is a `ListPlug`. It gets what the app's own list
// gets, so one that holds up here goes into the app as it is.

import type { ReactNode } from "react";
import type { PlainListProps } from "../plugins/transcript/list/plain-list.tsx";

/**
 * A list's props, the app's: `rows` (oldest first, the first one the top edge; an unchanged row is the same object),
 * `renderRow(row, visit)`, `anchorOf(row)`, `earlier` (older entries are left to load) and `onEarlier()` (asks for a page; asking again
 * while one is out does nothing), `growing` (rows at the end may grow: a run goes on or its text still appears),
 * `reveal` (put this row in view once), `scrollerRef(element)`.
 */
export type ListProps<R extends { readonly key: string } = { readonly key: string }> = PlainListProps<R>;

export type ListPlug = {
	/** One line: what it does and where it comes from. */
	readonly about: string;
	/**
	 * Draws the rows. Each row's wrapper carries `data-row-key={row.key}`, the element that scrolls
	 * `data-transcript-scroller`: the bench measures by these two. A button to the end is `[data-transcript-to-end]`,
	 * `data-shown` on it while it shows.
	 */
	readonly List: <R extends { readonly key: string }>(props: ListProps<R>) => ReactNode;
	/** The list whose stylesheets it goes by, where those ask for a list by its name (`html[data-list="sail"]`): for a list that is another one plus something. */
	readonly styledAs?: string;
	/** The colours it was released with, where not hex: `?tokens` says otherwise. */
	readonly tokens?: "oklch";
	/** How its code was coloured then, where not ahead of the reader: `?code` says otherwise. */
	readonly code?: "spans";
	/** Its rows were those before light-rows: `?rows` says otherwise. */
	readonly rows?: "today";
	/** The whole chat is there from the start: nothing older to load. */
	readonly all?: true;
	/** The page scrolls, not a box in it. */
	readonly page?: true;
	/** Whether the list follows its end now; without it the bench goes by the button to the end. */
	readonly following?: () => boolean;
	/** It draws an answer's blocks inside the answer's one element (`?answerRows=inside`, `AnswerElement` in `blocks.tsx`). */
	readonly inside?: true;
	/** How many layers of its own the list has now, if it makes any. */
	readonly layers?: () => number;
};
