// The transcript plugin's contract for web facets: the composer, p3's one field for writing to an agent, as a
// component other plugins place (`Composer`): the transcript's own pane places it under a session's conversation,
// another view places it where it writes to an agent (a new-session screen, another conversation view). Its props
// say whose draft it shows, whose people `@` suggests, what a send does and, while the agent works, what Stop does.
//
// How a placing view lays it out:
// - The field fills its place. Set `--transcript-composer-hang: 1` on the place (inherited) where the place leaves
//   room at its sides: the field then hangs out of it by its text inset (Elanor's `--composer-text-inset`, 16px with
//   Pi's tokens), so its text lines up with the content around it. Unset (0), the field stays inside its place.
// - What it renders for the placing view's own rules: `data-composer` on its panel, `data-composer-field` on the field
//   (the frame around the text and its buttons) and `data-composer-footer` on the row below the field.

import type { Context } from "@earendil-works/p3/v1";
import { defineComponent } from "@earendil-works/p3/v1/web";
import type { ReactNode } from "react";

/** What the composer is placed with. */
export type ComposerProps = {
	/**
	 * The draft it shows, by a key of the placing view's: a session's id (the transcript's), or a key of the view's own
	 * (a new-session screen's). The draft is the person's, on this device; a page load keeps it.
	 */
	readonly draft: string;
	/** The workspace whose people (and, in a session, its agent) `@` suggests. */
	readonly workspace: string;
	/**
	 * Sends the message's text; a send leaves the composer at once, and one that rejects comes back before what was
	 * written since, its refusal said above the field. Read when a message is sent: a new function each render is fine.
	 */
	readonly send: (text: string, context: Context) => Promise<unknown>;
	/**
	 * Given while the agent works and the person may stop it: the stop button stands for Send while nothing is written,
	 * and Escape stops. Read when pressed, as `send`.
	 */
	readonly stop?: ((context: Context) => Promise<unknown>) | undefined;
	/**
	 * A message of this draft sent from elsewhere (a just-made session's first, written on a new-session screen): one
	 * that is refused comes back into the field as its text (its chips were sent as text), with its refusal. Taken once
	 * per `sent`.
	 */
	readonly sending?: { readonly text: string; readonly sent: Promise<unknown> } | undefined;
	/**
	 * What belongs to the message without being sent (a model's pickers, figures), in the row below the field. Keep it
	 * the same element while what it shows is unchanged (memoize it): a new one renders the composer's root again.
	 */
	readonly footer?: ReactNode;
};

/** The composer (see `ComposerProps`); offered by the transcript plugin's web facet. */
export const Composer = defineComponent<ComposerProps>("transcript.composer");
