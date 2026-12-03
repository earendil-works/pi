// The transcript plugin's contract for web facets: `Composer`, p3's one field for writing to an agent, which other
// plugins place (the transcript pane under a conversation, a new-session screen, another conversation view); and the
// parts of a message every transcript shows alike: hooks for Elanor's `Message` labels, the sent time and the
// senders' names, `SenderLine` and `MessagePictures`. The hooks are copied into each importing plugin's bundle (with
// this plugin's texts): a reload of this plugin reaches them there only with that plugin's own reload.
//
// Layout for the placing view:
// - The field fills its place. Set `--transcript-composer-hang: 1` (inherited) on a place with room at its sides: the
//   field then hangs out of it by its text inset (Elanor's `--composer-text-inset`, 16px with Pi's tokens), so its
//   text lines up with the content around it. Unset (0), the field stays inside its place.
// - Attributes for the placing view's own rules: `data-composer` on the panel, `data-composer-field` on the field (the
//   frame around the text and its buttons) and `data-composer-footer` on the row below the field.

import type { Context } from "@earendil-works/p3/v1";
import { defineComponent } from "@earendil-works/p3/v1/web";
import type { ReactNode, Ref } from "react";
import type { MessagePicturesProps } from "./message-pictures.tsx";
import type { SenderLineProps } from "./message-sender.tsx";

/** What the composer is placed with. */
export type ComposerProps = {
	/**
	 * The draft's key, chosen by the placing view: a session's id (the transcript's) or a key of its own (a new-session
	 * screen's). The draft is per person and device, and a page load keeps it.
	 */
	readonly draft: string;
	/** The workspace whose people (and, in a session, its agent) `@` suggests. */
	readonly workspace: string;
	/**
	 * Sends the message's text. The field empties at once; a rejected send comes back before what was written since,
	 * with the reason above the field (for `REFUSED_WITH_NOTICE`, `notice` gives the reason). Read at send time: a new
	 * function each render is fine.
	 */
	readonly send: (text: string, context: Context) => Promise<unknown>;
	/**
	 * Given while the agent works and the person may stop it: Stop replaces Send while the field is empty, and Escape
	 * stops. Read when pressed, as `send`.
	 */
	readonly stop?: ((context: Context) => Promise<unknown>) | undefined;
	/**
	 * A send of this draft started elsewhere (a new session's first message, written on a new-session screen). If it is
	 * refused, its text comes back into the field (chips were sent as text) with the reason. Taken once per `sent`.
	 */
	readonly sending?: { readonly text: string; readonly sent: Promise<unknown> } | undefined;
	/**
	 * An event notice from the placing view (a refused model pick), shown above the field before the draft's notices;
	 * its × and the next send call `onClose`. Keep the same object while it shows: a new one renders the composer's
	 * root again.
	 */
	readonly notice?: { readonly text: string; readonly onClose: () => void } | undefined;
	/**
	 * Items for the row below the field that are not sent (model pickers, figures). Memoize it: a new element renders
	 * the composer's root again.
	 */
	readonly footer?: ReactNode;
	/** Receives this composer's own handle (not another composer's of the same draft), to quote into it. */
	readonly ref?: Ref<ComposerHandle> | undefined;
};

/** What a placing view can do with the composer it placed. */
export type ComposerHandle = {
	/**
	 * Inserts `quote` at the caret (at the end if the text never had one) and focuses the text after it, also on a touch
	 * screen, as the person asked to reply. Call it in the press's handler: iOS raises the keyboard only for a focus made
	 * there.
	 */
	readonly quote: (quote: Quote) => void;
};

/** What a placing view quotes into the composer (`ComposerHandle.quote`). */
export type Quote =
	/** Markdown quoted in the text (a selection, its code fenced; a note): on its own line, then a new paragraph. */
	| { readonly kind: "text"; readonly markdown: string }
	/**
	 * A whole answer, named by `key`: in the text when short (the composer's rule), else as a quote chip, once per
	 * `key`.
	 */
	| { readonly kind: "answer"; readonly key: string; readonly markdown: string };

/**
 * What a placing view's `send` rejects with when its `notice` says why (a model pick refused before the message could
 * go): the text comes back, with no second notice. A string, so it compares equal across plugin bundles.
 */
export const REFUSED_WITH_NOTICE = "transcript.composer.refused-with-notice";

/** The composer (see `ComposerProps`); offered by the transcript plugin's web facet. */
export const Composer = defineComponent<ComposerProps>("transcript.composer");

export { useMessageLabels } from "./message-labels.ts";
export type { MessageImage, MessagePicturesProps } from "./message-pictures.tsx";
export type { MessageSender, SenderLineProps } from "./message-sender.tsx";
export { useMessageTime } from "./message-time.ts";
export { type PersonNameOf, usePersonNames } from "./person-names.ts";

/**
 * A message's pictures as cropped thumbnails (Elanor's `ImageGrid`, at most four, not pressable yet), placed in a
 * `Message.Bubble` before its `Message.Text`; offered by the transcript plugin's web facet.
 */
export const MessagePictures = defineComponent<MessagePicturesProps>("transcript.message-pictures");

/**
 * Who sent a message that is not the reader's (`Message.Sender`), placed first in its `Message.Bubble`; offered by the
 * transcript plugin's web facet.
 */
export const SenderLine = defineComponent<SenderLineProps>("transcript.sender-line");
