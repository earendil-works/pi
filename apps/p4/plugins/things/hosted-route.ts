// A view's route over a piece (target §21, "Each host keeps the piece where it lives"): `useHostedRoute(shape, piece,
// onPiece)` parses `piece` with the view's `shape` and hands the view a `ViewRoute` whose changes go back to its host
// through `onPiece` (a push or a replace); the host keeps the piece where it lives (the address, a stored tab, an app's
// `inner`). A malformed piece, and any piece for a view with no shape, is replaced by the view's start, which renders
// meanwhile; nothing throws. The route is the same object while the piece is unchanged (compared segment by segment).
// Hooks only: the base bundle carries this file through `/v1/web`.

import type { OnPiece, RouteShape, ViewRoute } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef } from "react";

/** The view's route over `piece` (see the file's head); `shape` `undefined`: a view with no segments of its own. */
export function useHostedRoute<R>(
	shape: RouteShape<R> | undefined,
	piece: readonly string[],
	onPiece: OnPiece,
): ViewRoute<R> {
	const same = useSamePiece(piece);
	// The latest host callback, so the route object stays while only the host re-rendered.
	const latest = useRef(onPiece);
	latest.current = onPiece;
	const parsed = useMemo(() => parsePiece(shape, same), [shape, same]);
	const malformed = parsed.malformed;
	useEffect(() => {
		if (malformed !== undefined) latest.current(malformed, "replace");
	}, [malformed]);
	return useMemo(() => {
		const format = (value: R) => (shape === undefined ? [] : shape.format(value));
		return {
			value: parsed.value,
			inner: parsed.inner,
			go: (value, inner = []) => latest.current([...format(value), ...inner], "push"),
			replace: (value, inner = []) => latest.current([...format(value), ...inner], "replace"),
		};
	}, [shape, parsed]);
}

/** A piece parsed: the view's value and what follows, and the start's segments when the piece was malformed. */
type Parsed<R> = {
	readonly value: R;
	readonly inner: readonly string[];
	readonly malformed: readonly string[] | undefined;
};

/** `piece` read with `shape`: its value, else the start, with the start's segments to replace the piece with. */
export function parsePiece<R>(shape: RouteShape<R> | undefined, piece: readonly string[]): Parsed<R> {
	// A view with no shape has no segments: its value is always `undefined` (`R` is `undefined` for it).
	if (shape === undefined) return { value: undefined as R, inner: [], malformed: piece.length === 0 ? undefined : [] };
	const read = shape.parse(piece);
	if (read !== undefined) return { ...read, malformed: undefined };
	// Every shape parses its start (`RouteShape`: `[]` is the view's start).
	const start = shape.parse([])!;
	return { ...start, malformed: [...shape.format(start.value), ...start.inner] };
}

/** `piece`, or the array of the last render when it holds the same segments (so memos keyed on it stay). */
export function useSamePiece(piece: readonly string[]): readonly string[] {
	const last = useRef(piece);
	if (!sameSegments(last.current, piece)) last.current = piece;
	return last.current;
}

/** Whether two pieces hold the same segments, in order. */
export function sameSegments(a: readonly string[], b: readonly string[]): boolean {
	return a === b || (a.length === b.length && a.every((segment, index) => segment === b[index]));
}
