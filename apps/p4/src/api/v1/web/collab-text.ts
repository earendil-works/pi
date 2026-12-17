// `useCollabText` (target §4, "A text per thing", "The page"): a kind's shared text on the page, as a `TextSession`
// over the members `<plugin>Plugin.text` gave the kind, opened while the component is mounted, for `TextEditor` to draw.
// One of the base's own hooks (page.md, "Page code calls only through `useAction`": the exception): the session's
// calls are its own, made with the page's background context, and need no render each (a batch a frame while typing).

import { useHost } from "@earendil-works/chord/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
	type Context,
	type Contract,
	type EventMember,
	forbidden,
	type Reference,
	reportError,
	type Static,
	type Watchable,
	withCancel,
} from "../index.ts";
import { type Owned, RESOURCE, Resource } from "./access.ts";
import { heldStoreOf } from "./held-store.ts";

/** A held snapshot giving a text's reading members (the tick that gives `reads`, `held.can.read` for a document). */
type TextReading<S extends string> = { readonly [K in S]: Watchable<TextLog> } & {
	readonly [K in `${S}Cursors`]: EventMember<TextCursor>;
} & {
	readonly [K in `${S}Open`]: (args: Static<typeof TextOpenArgs>, ctx: Context) => Promise<TextOpened>;
} & {
	readonly [K in `${S}Select`]: (args: Static<typeof TextSelectArgs>, ctx: Context) => Promise<null>;
} & Owned;

/** A held snapshot giving a text's writing member (the tick that gives `writes`, `held.can.write` for a document). */
type TextWriting<S extends string> = {
	readonly [K in `${S}Edit`]: (args: TextEditArgs, ctx: Context) => Promise<TextEdited>;
};

/** A shared text on the page: not readable (no snapshot giving it), loading, open (its session, for `TextEditor`), or failed to open. */
export type CollabText =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "open"; readonly session: TextSession; readonly writable: boolean }
	| { readonly kind: "failed"; readonly error: unknown };

/** Typing is sent once per animation frame: a frame's keystrokes are one batch. */
const nextFrame: Schedule = (fn) => {
	const frame = requestAnimationFrame(fn);
	return () => cancelAnimationFrame(frame);
};

/**
 * Text `text` of a held thing, open while the component is mounted: read through `read` (the snapshot whose tick gives
 * the text's `reads`; `undefined`, not granted: `none`), edited through `write` while given (one whose tick gives its
 * `writes`). One session per held reference: a grant change (new snapshots) keeps it, its calls going through the
 * snapshots of the latest render, and `writable` follows Write.
 */
export function useCollabText<S extends string>(
	text: TextMembers<S>,
	read: TextReading<S> | undefined,
	write: TextWriting<S> | undefined,
): CollabText {
	// What the session's effect set, for the text and reference it was set for: another shows `loading` at once, never
	// the session of the one before (closing as this render commits); the effect's cleanup clears it, so the same
	// reference again after none (or after another) shows `loading` too, never a session closed meanwhile.
	const [state, setState] = useState<{
		readonly text: object;
		readonly reference: object;
		readonly opening: Opening;
	}>();
	const store = heldStoreOf(useHost());
	// The held reference itself, what every snapshot names it by (`access.ts`, as an `object`): the same across grant
	// changes.
	const reference = read === undefined ? undefined : (Resource.refOf(read[RESOURCE]) as Reference<Contract>);
	// The snapshots of the latest render, and the reference they are of.
	const latest = useRef({ reference, read, write });
	useLayoutEffect(() => {
		latest.current = { reference, read, write };
	});
	useEffect(() => {
		if (reference === undefined) return;
		const { short } = text;
		// This session's snapshots: the latest render's while it shows this reference (a grant change refreshes them),
		// else the last it had: a session draining after the component moved to another thing still calls its own.
		let own = latest.current;
		const current = () => {
			if (latest.current.reference === reference) own = latest.current;
			return own;
		};
		// The members by their names made of `short`: TypeScript can't index the mapped types by a template key.
		const member = (name: string) => (current().read as unknown as Reading)[name];
		const port: TextPort = {
			log: member(short) as Watchable<TextLog>,
			state: reference.state,
			cursors: member(`${short}Cursors`) as EventMember<TextCursor>,
			open: (args, ctx) => (member(`${short}Open`) as TextPort["open"])(args, ctx),
			select: (args, ctx) => (member(`${short}Select`) as TextPort["select"])(args, ctx),
			edit: (args, ctx) => {
				const edit = (current().write as unknown as Writing | undefined)?.[`${short}Edit`];
				// Write withdrawn while an edit waited: refused as the server would refuse it.
				if (edit === undefined) throw forbidden("pi-roam: this text may no longer be written");
				return edit(args, ctx);
			},
		};
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		// The reference stays held while its session lives, through the drain of its close (as `useAction` keeps a
		// call's), even once the page holds it no more.
		const give = store.keep(reference);
		const end = () => {
			cancel(GONE);
			give();
		};
		let gone = false;
		// Closed, then its context cancelled: the close's last word (its cursor gone) goes out first.
		const close = (session: TextSession) =>
			session
				.close()
				.catch((error: unknown) => reportError("pi-roam: closing a shared text", error))
				.finally(end);
		let session: TextSession | undefined;
		TextSession.open(port, undefined, nextFrame, context).then(
			(opened) => {
				session = opened;
				if (gone) void close(opened);
				else setState({ text, reference, opening: { kind: "open", session: opened } });
			},
			(error: unknown) => {
				if (!gone) setState({ text, reference, opening: { kind: "failed", error } });
			},
		);
		return () => {
			gone = true;
			setState(undefined);
			if (session === undefined) end();
			else void close(session);
		};
	}, [text, reference, store]);
	const writable = write !== undefined;
	const opening =
		reference === undefined ? NONE : state?.reference === reference && state.text === text ? state.opening : LOADING;
	return useMemo(
		(): CollabText => (opening.kind === "open" ? { kind: "open", session: opening.session, writable } : opening),
		[opening, writable],
	);
}

/** What the session's effect sets, or no snapshot to read: the text without what the render adds (`writable`). */
type Opening =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "open"; readonly session: TextSession }
	| { readonly kind: "failed"; readonly error: unknown };

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;

/** A reading snapshot's members by name. */
type Reading = Readonly<Record<string, unknown>>;

/** A writing snapshot's edit by name. */
type Writing = Readonly<Record<string, TextPort["edit"]>>;

/** Why a session's context ends: its editor went. */
const GONE = new Error("pi-roam: the text's editor went");
