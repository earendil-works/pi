// Things · N (target §20, "The session frame"): the things living in a session but its fixed parts, its own
// agent thing among them (`useSessionThings`: the session's management listing of what lives there, `from: "here"`, so
// nothing from above comes down to the page; read once by the frame), counted on a button (none while it has none or
// loads; a listing that failed shows the button, its list saying why) in a placed frame's header, listed as its
// Settings face's Here lists them (`HereRows`: a group of several folds open in place) in a popover on a desktop and a
// sheet on a phone. A row's tap opens its thing in the session's area (`useSessionSide().open(thing)`, focused) and
// closes the list, its ⋯ the row's one sheet: the rows open through a view host of its own around them; anything else
// a row opens (a Settings face) goes to the host around the list (`useLinks().open`). Settings' Here stays the place to
// manage them.

import { Button } from "@earendil-works/elanor-react";
import type { ManagedRow, SessionId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	ExpandMoreIcon,
	HereRows,
	Popover,
	RowList,
	SheetFrame,
	useLinks,
	useManagedThings,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/**
 * What Things · N shows: the things living in the session but its fixed ones (`ready`, none when the listing is
 * refused: nothing of the session's is the reader's to manage), while their listing loads, or why it failed.
 */
export type SessionThingRows =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly rows: readonly ManagedRow[] }
	| { readonly kind: "failed"; readonly error: string };

/** What lives in a session: its management listing's things from there, none from above. */
const HERE = { from: "here" } as const;

const NONE: SessionThingRows = { kind: "ready", rows: [] };

const LOADING: SessionThingRows = { kind: "loading" };

/** The things living in session `session` but its fixed ones, its own agent thing among them (`SessionThingRows`). */
export function useSessionThings(session: SessionId): SessionThingRows {
	const managed = useManagedThings(session, HERE);
	return useMemo(() => {
		switch (managed.kind) {
			case "loading":
				return LOADING;
			case "unavailable":
				return NONE;
			case "failed":
				return managed;
			case "ready":
				return { kind: "ready", rows: managed.rows.filter((row) => !row.fixed) };
		}
	}, [managed]);
}

/**
 * Things · N of session `session` over its `things` (`useSessionThings`, rows there or a failure; see the file's head).
 */
export function SessionThings({
	session,
	things,
}: {
	readonly session: SessionId;
	readonly things: Exclude<SessionThingRows, { readonly kind: "loading" }>;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const side = useSessionSide();
	// The host around the list (this component is above its own provider): where anything else a row opens goes.
	const outer = useLinks();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				if (sheet.isOpen(SHEET)) sheet.close();
				popup.onOpenChange(false);
				// A thing opens in the session's area (a row's tap names no view inside the app: `useOpenThing` passes none
				// where an app draws); anything else goes to the host around the list.
				if (target.kind === "thing" && side !== undefined) side.open(target.thing);
				else outer.open(target, to);
			},
		}),
		[sheet, popup, side, outer],
	);
	const label = things.kind === "ready" ? t("sessionThings", things.rows.length) : t("sessionThingsTitle");
	const list =
		things.kind === "ready" ? (
			<ViewHostProvider value={host}>
				<RowList data={{ "data-coding-things-list": "" }}>
					<HereRows rows={things.rows} tap="open" workspace={session} />
				</RowList>
			</ViewHostProvider>
		) : (
			<ErrorLine text={`${t("thingsFailed")} ${things.error}`} />
		);
	const inSheet = narrow || sheet.isOpen(SHEET);
	const trigger = (
		<Button
			className={styles.thingsButton}
			data-coding-things=""
			density="compact"
			hierarchy="tertiary"
			iconEnd={<ExpandMoreIcon />}
			onClick={inSheet ? () => sheet.open(SHEET) : undefined}
		>
			{label}
		</Button>
	);
	if (inSheet)
		return (
			<>
				{trigger}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("sessionThingsTitle")}>
						{list}
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup
						aria-label={t("sessionThingsTitle")}
						className={styles.thingsPopup}
						data-coding-things-popup=""
					>
						{list}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The list's sheet on a phone. */
const SHEET = "session-things";
