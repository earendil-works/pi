// The moves of a session's side pane (target §20 "The session frame", §21 "Back, reload, links"): which entry of
// `SessionParts`' `side` slot the pane shows, and every history move that opens, switches, moves inside or closes it.
// The open tab and its entry's piece are the coding app's piece (`~side/<part>/<entry piece…>`), so a link, a reload
// or a tool card lands on them.
//
// On a desktop the address alone decides: the pane shows the entry it names; opening it, switching tabs and an entry's
// `go` are history steps, an entry's `replace` and closing are replaces. On a phone the pane is a full-screen sheet,
// and only the sheet's own history entry names `~side`, so Back and the close button land on the session without the
// pane, and Copy Link still names it. An open (`useSheetOpening`) clears `~side` from the address under the sheet (an
// older desktop entry may name one), pushes the sheet, and writes `~side/…` once that sheet has opened, onto its
// entry: written earlier, while a close of the sheet is still on its way, the replace would land on the entry under
// it. A navigation from inside an open sheet would take its entry and close it, so on a phone every move inside the
// pane (a tab, an entry's `go`) is a replace. An entry the address names that the registry doesn't have
// (`useGoneEntry`), a pasted link on a phone (`usePastedLink`) and a widening viewport with the sheet open
// (`useWidening`) each have their own rule below. Each tab's last piece is kept for the frame's life
// (`useKeptPieces`), so switching back lands where it was.

import type { ThingId } from "@earendil-works/p4/v1";
import {
	type OnPiece,
	type SessionSide,
	type Sheet,
	type SidePartToken,
	useNarrowViewport,
	useSheet,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type CodingRoute, MAIN } from "./app-route.ts";
import type { SidePart } from "./session-parts.ts";

/** What the frame draws the side pane from, and how it moves. */
export type SideMoves = {
	/** The entry the pane shows: the one the address names (on a phone, while its sheet is open); none: closed. */
	readonly shown: SidePart | undefined;
	/** Whether the pane is the phone's sheet (the viewport's form). */
	readonly narrow: boolean;
	/** What the frame provides to what it shows (`useSessionSide`): open an entry at a piece. */
	readonly side: SessionSide;
	/** The header's toggle of `part`: opens its tab (at its kept piece), or closes the pane when it shows. */
	readonly toggle: (part: string) => void;
	/** Shows tab `part` at its kept piece. */
	readonly select: (part: string) => void;
	/** Closes the pane. */
	readonly close: () => void;
	/** The shown entry's moves of its piece. */
	readonly onPiece: OnPiece;
};

/** The id of the frame's one sheet (this hook's own). */
const SHEET = "side";

/** The side pane's moves over the app's `route`, for the registry's side `entries`. */
export function useSideMoves(route: ViewRoute<CodingRoute>, entries: readonly SidePart[]): SideMoves {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const sheetOpen = sheet.isOpen(SHEET);
	const asked = route.value.kind === "side" ? route.value.part : undefined;
	const entry = asked === undefined ? undefined : entries.find((part) => part.part === asked);
	const shown = entry !== undefined && (!narrow || sheetOpen) ? entry : undefined;
	const kept = useKeptPieces(shown, route.inner);
	const openSheet = useSheetOpening(route, sheet);
	const open = (part: string, piece: readonly string[]) => {
		if (!narrow) route.go(sideOf(part), piece);
		else if (sheetOpen) route.replace(sideOf(part), piece);
		else openSheet(part, piece);
	};
	const close = () => (narrow ? sheet.close() : route.replace(MAIN));
	const keptOf = (part: string) => kept.pieces.get(part) ?? [];
	// The opener the frame provides keeps its identity: what reads it (a tool card) renders once, and calls the latest.
	const latestOpen = useRef(open);
	latestOpen.current = open;
	const latestEntries = useRef(entries);
	latestEntries.current = entries;
	const side = useMemo<SessionSide>(
		() => ({
			open: (target: SidePartToken<unknown> | ThingId, value?: unknown) => {
				// The overloads' two forms: a thing's id (a text), or a side entry's token with its value.
				if (typeof target === "string") return;
				const entry = latestEntries.current.find((part) => part.part === target.part);
				if (entry !== undefined)
					latestOpen.current(
						entry.part,
						value === undefined ? (kept.pieces.get(entry.part) ?? []) : entry.pieceOf(value),
					);
			},
		}),
		[kept],
	);
	useGoneEntry(route, entries, asked !== undefined && entry === undefined ? asked : undefined, kept, sheet);
	usePastedLink(route, entries, narrow, sheet, openSheet);
	useWidening(route, narrow, sheet);
	return {
		shown,
		narrow,
		side,
		toggle: (part) => (shown?.part === part ? close() : open(part, keptOf(part))),
		select: (part) => open(part, keptOf(part)),
		close,
		onPiece: (piece, how) => {
			if (shown === undefined) return;
			if (how === "push" && !narrow) route.go(sideOf(shown.part), piece);
			else route.replace(sideOf(shown.part), piece);
		},
	};
}

/** Each tab's last piece, and the tab shown last: the frame's own record, read by the moves, never rendered from. */
type KeptPieces = { readonly pieces: Map<string, readonly string[]>; last: string | undefined };

/**
 * Keeps each tab's last piece for the frame's life, so switching back lands where the tab was, and the tab shown last,
 * so a tab gone from the registry is told from a typo in a link.
 */
function useKeptPieces(shown: SidePart | undefined, piece: readonly string[]): KeptPieces {
	const [kept] = useState<KeptPieces>(() => ({ pieces: new Map(), last: undefined }));
	useEffect(() => {
		if (shown === undefined) return;
		kept.pieces.set(shown.part, piece);
		kept.last = shown.part;
	}, [kept, shown, piece]);
	return kept;
}

/** An open of the sheet waiting for it: the entry and piece its address takes once it has opened. */
type PendingSide = { part: string; piece: readonly string[] };

/**
 * The phone's open of the sheet on entry `part` at `piece` (see the file's head): `~side/…` is written once this
 * sheet has opened; cancelled, refused or gone with the frame, nothing is written. Asked again while the sheet is on
 * its way, it opens on the latest asked.
 */
function useSheetOpening(
	route: ViewRoute<CodingRoute>,
	sheet: Sheet,
): (part: string, piece: readonly string[]) => void {
	const pending = useRef<PendingSide | undefined>(undefined);
	const sheetOpen = sheet.isOpen(SHEET);
	useEffect(() => {
		const opened = pending.current;
		if (!sheetOpen || opened === undefined) return;
		pending.current = undefined;
		route.replace(sideOf(opened.part), opened.piece);
	}, [sheetOpen, route]);
	return (part, piece) => {
		const waiting = pending.current;
		if (waiting !== undefined) {
			waiting.part = part;
			waiting.piece = piece;
			return;
		}
		if (route.value.kind === "side") route.replace(MAIN);
		const asked: PendingSide = { part, piece };
		pending.current = asked;
		const ended = () => {
			if (pending.current === asked) pending.current = undefined;
		};
		sheet.open(SHEET, { ended });
	};
}

/**
 * A part the address names that the registry doesn't have (`missing`): the tab whose plugin went (the tab shown last)
 * gives way to the first remaining entry at its kept piece, in place; with none left, or any other part (a typo in a
 * link), the pane closes: the phone's sheet goes back, else the address falls back to the main area in place.
 */
function useGoneEntry(
	route: ViewRoute<CodingRoute>,
	entries: readonly SidePart[],
	missing: string | undefined,
	kept: KeptPieces,
	sheet: Sheet,
): void {
	// The part whose sheet this closed: its close goes back to an entry without it, so no replace follows meanwhile.
	const closed = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (missing === undefined) {
			closed.current = undefined;
			return;
		}
		if (missing === closed.current) return;
		const next = kept.last === missing ? entries[0] : undefined;
		if (next !== undefined) route.replace(sideOf(next.part), kept.pieces.get(next.part) ?? []);
		else if (sheet.isOpen(SHEET)) {
			closed.current = missing;
			sheet.close();
		} else route.replace(MAIN);
	}, [route, entries, missing, kept, sheet]);
}

/**
 * On a phone, at the frame's mount or as the viewport narrows (`seen`: the form at the last check), an address naming
 * `~side` without the sheet (a pasted link, a frame mounted on such an entry) opens it as an open does. Anything else
 * naming `~side` without the sheet (the sheet's own entry passed by Forward, which the sheets move on from) is left
 * alone.
 */
function usePastedLink(
	route: ViewRoute<CodingRoute>,
	entries: readonly SidePart[],
	narrow: boolean,
	sheet: Sheet,
	openSheet: (part: string, piece: readonly string[]) => void,
): void {
	const seen = useRef<boolean | undefined>(undefined);
	useEffect(() => {
		const before = seen.current;
		seen.current = narrow;
		if (!narrow || before === true || sheet.isOpen(SHEET)) return;
		const { value, inner } = route;
		if (value.kind !== "side" || !entries.some((part) => part.part === value.part)) return;
		openSheet(value.part, inner);
	}, [route, entries, narrow, sheet, openSheet]);
}

/**
 * Widened with the sheet open: the sheet closes (back to the address without `~side`), and that address takes the
 * sheet's `~side/…` once the close has landed (the history owner makes a replace asked during its traversal on the
 * entry the traversal reaches), so the desktop pane stays on the same tab and piece.
 */
function useWidening(route: ViewRoute<CodingRoute>, narrow: boolean, sheet: Sheet): void {
	useEffect(() => {
		if (narrow || !sheet.isOpen(SHEET)) return;
		const { value, inner } = route;
		sheet.close();
		if (value.kind === "side") route.replace(value, inner);
	}, [route, narrow, sheet]);
}

/** The app's route naming side entry `part`. */
function sideOf(part: string): CodingRoute {
	return { kind: "side", part };
}
