// `useCollabText` (target §5, "A text per thing on the page"): a kind's shared text on the page, as a `TextSession`
// over the members `<plugin>Plugin.text` gave the kind, opened while the component is mounted, for `TextEditor` to draw.
// One of the base's own hooks (page.md, "Page code calls only through `useAction`": the exception): the session's
// calls are its own, made with the page's background context, and need no render each (a batch a frame while typing).

import { useEffect, useState } from "react";
import type { TextLog, TextOpened } from "../../../things/text-log.ts";
import { type Schedule, type TextPort, TextSession } from "../../../things/text-session.ts";
import type {
	TextCursor,
	TextEditArgs,
	TextEdited,
	TextMembers,
	TextOpenArgs,
	TextSelectArgs,
} from "../../../things/thing-text.ts";
import {
	BACKGROUND_CONTEXT,
	type Contract,
	type EventMember,
	type Reference,
	reportError,
	type Static,
	type Watchable,
	withCancel,
} from "../index.ts";
import { type Owned, RESOURCE, Resource } from "./access.ts";

/** A held snapshot giving a text's reading members (the tick that gives `reads`, `held.can.read` for a document). */
export type TextReading<S extends string> = { readonly [K in S]: Watchable<TextLog> } & {
	readonly [K in `${S}Cursors`]: EventMember<TextCursor>;
} & {
	readonly [K in `${S}Open`]: (
		args: Static<typeof TextOpenArgs>,
		ctx: Parameters<TextPort["open"]>[1],
	) => Promise<TextOpened>;
} & {
	readonly [K in `${S}Select`]: (
		args: Static<typeof TextSelectArgs>,
		ctx: Parameters<TextPort["open"]>[1],
	) => Promise<null>;
};

/** A held snapshot giving a text's writing member (the tick that gives `writes`, `held.can.write` for a document). */
export type TextWriting<S extends string> = {
	readonly [K in `${S}Edit`]: (args: TextEditArgs, ctx: Parameters<TextPort["open"]>[1]) => Promise<TextEdited>;
};

/** A shared text on the page: not readable (no snapshot giving it), loading, open (its session, for `TextEditor`), or failed to open. */
export type CollabText =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "open"; readonly session: TextSession }
	| { readonly kind: "failed"; readonly error: unknown };

/** Typing is sent once per animation frame: a frame's keystrokes are one batch. */
const nextFrame: Schedule = (fn) => {
	const frame = requestAnimationFrame(fn);
	return () => cancelAnimationFrame(frame);
};

/**
 * Text `text` of a held thing, open while the component is mounted: read through `read` (the snapshot whose tick gives
 * the text's `reads`; `undefined`, not granted: `none`), edited through `write` when given (one whose tick gives its
 * `writes`; a reader's edits are not taken). A grant change (new snapshots) opens it again.
 */
export function useCollabText<S extends string>(
	text: TextMembers<S>,
	read: TextReading<S> | undefined,
	write: TextWriting<S> | undefined,
): CollabText {
	const [state, setState] = useState<{ readonly text: CollabText }>();
	useEffect(() => {
		if (read === undefined) return;
		const { short } = text;
		// The members by their names made of `short`: TypeScript can't index the mapped types by a template key.
		const reading = read as unknown as Reading;
		const edit = (write as unknown as Writing | undefined)?.[`${short}Edit`];
		// The held reference itself, for its state: what every snapshot names it by (`access.ts`).
		const reference = Resource.refOf((read as unknown as Owned)[RESOURCE]) as Reference<Contract>;
		const port: TextPort = {
			log: reading[short] as Watchable<TextLog>,
			state: reference.state,
			cursors: reading[`${short}Cursors`] as EventMember<TextCursor>,
			open: (args, ctx) => (reading[`${short}Open`] as TextPort["open"])(args, ctx),
			select: (args, ctx) => (reading[`${short}Select`] as TextPort["select"])(args, ctx),
			...(edit === undefined ? {} : { edit }),
		};
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		let gone = false;
		// Closed, then its context cancelled: the close's last word (its cursor gone) goes out first.
		const close = (session: TextSession) =>
			session
				.close()
				.catch((error: unknown) => reportError("p4: closing a shared text", error))
				.finally(() => cancel(GONE));
		let session: TextSession | undefined;
		TextSession.open(port, undefined, nextFrame, context).then(
			(opened) => {
				session = opened;
				if (gone) void close(opened);
				else setState({ text: { kind: "open", session: opened } });
			},
			(error: unknown) => {
				if (!gone) setState({ text: { kind: "failed", error } });
			},
		);
		setState({ text: LOADING });
		return () => {
			gone = true;
			if (session === undefined) cancel(GONE);
			else void close(session);
		};
	}, [text, read, write]);
	if (read === undefined) return NONE;
	return state?.text ?? LOADING;
}

const LOADING: CollabText = { kind: "loading" };

const NONE: CollabText = { kind: "none" };

/** A reading snapshot's members by name. */
type Reading = Readonly<Record<string, unknown>>;

/** A writing snapshot's edit by name. */
type Writing = Readonly<Record<string, TextPort["edit"]>>;

/** Why a session's context ends: its editor went. */
const GONE = new Error("p4: the text's editor went");
