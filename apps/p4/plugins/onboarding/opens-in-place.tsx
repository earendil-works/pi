// What the tour opens shows over it (`OpensInPlace`): a thing or a place a step's part opens (Radius's Settings from
// the provider step's "Enable Radius models", a thing made from Add another provider, …) shows in a sheet over the
// tour, through a view host of the tour's own (`ViewHostProvider`), instead of taking the page away from it with no
// way back. Its Settings face when asked, else its first view (`HostedView`: Settings where it has none). The sheet is
// a history entry (`useSheet`): its close and the browser's Back land on the step where the person was. What the
// sheet opens in turn takes its place in the sheet. An app's arrival or the tour's own piece goes to the page.

import {
	type Destination,
	HostedView,
	locatedThing,
	Settings,
	SheetFrame,
	type Target,
	useLinks,
	useLocate,
	useSheet,
	type ViewHost,
	ViewHostProvider,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";

/** A thing or a place the sheet shows, going to `to`. */
type Opened = {
	readonly target: Extract<Target, { readonly kind: "thing" | "workspace" }>;
	readonly to: Destination | undefined;
};

/** The tour's view host (see the file's head) around `children`. */
export function OpensInPlace({ children }: { readonly children: ReactNode }) {
	const outer = useLinks();
	const sheet = useSheet();
	const [opened, setOpened] = useState<Opened>();
	const host = useMemo<ViewHost>(
		() => ({
			open: (target, to) => {
				if (
					(target.kind !== "thing" && target.kind !== "workspace") ||
					to?.kind === "app" ||
					to?.kind === "piece"
				) {
					sheet.close();
					outer.open(target, to);
					return;
				}
				setOpened({ target, to });
				sheet.open(SHEET);
			},
		}),
		[sheet, outer],
	);
	return (
		<ViewHostProvider value={host}>
			{children}
			{opened !== undefined && sheet.isOpen(SHEET) ? <OpenedSheet onClose={sheet.close} opened={opened} /> : null}
		</ViewHostProvider>
	);
}

/** The sheet's one id. */
const SHEET = "opened";

/** `opened` in the sheet, titled by its name. */
function OpenedSheet({ opened, onClose }: { readonly opened: Opened; readonly onClose: () => void }) {
	const { target, to } = opened;
	const located = useLocate(target);
	const name =
		target.kind === "thing"
			? locatedThing(located)?.name
			: located.kind === "ready" && located.placement === "workspace"
				? located.row.name
				: undefined;
	return (
		<SheetFrame onClose={onClose} title={name ?? ""}>
			{to?.kind === "settings" ? (
				<Settings key={JSON.stringify(target)} target={target} titled="host" />
			) : (
				<Piece key={JSON.stringify(opened)} opened={opened} />
			)}
		</SheetFrame>
	);
}

/** `opened`'s view (the one asked, else its first), with a piece of its own. */
function Piece({ opened }: { readonly opened: Opened }) {
	const { target, to } = opened;
	const [piece, setPiece] = useState<readonly string[]>(to?.kind === "view" ? (to.piece ?? []) : []);
	return (
		<HostedView onPiece={setPiece} piece={piece} target={target} view={to?.kind === "view" ? to.view : undefined} />
	);
}
