// What an app renders in its main area for a place it can't show (target §21, "An app that can't show a place";
// `AppCannotShow`, `/v1/web`): "<App> can't show <place>.", then Open with its default (the target's own view by the
// order, the address naming it with `?view=`, or its Settings face where the order ends there; a replace, so the screen
// that couldn't show it is no Back step) and the other apps as tiles (`AppTiles`: the path kept with that app, a push).
// "Its default" is the target's own view, never the address without `?app=`: there the path's Opens with may name the
// same app again. The place's name is its path rows' (`usePathRows`: the `Locate` the page holds already), under the
// rule that names a reader's own path. Elanor's `EmptyState`; 48 px targets below 48rem of the viewport.

import { Button, EmptyState, Text } from "@earendil-works/elanor-react";
import type { PathRow, ViewId } from "@earendil-works/p4/v1";
import {
	Apps,
	redirect,
	type Target,
	targetPath,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePageView,
	usePathRows,
	useRegistry,
	useViewOrder,
	type ViewPick,
} from "@earendil-works/p4/v1/web";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** "<App> can't show <place>." for `target`, app `app` drawing the page, with the ways on (see the file's head). */
export function AppCannotShowView({ target, app }: { readonly target: Target; readonly app: ViewId }) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const names = useNames();
	const touch = useNarrowViewport() ? styles.touch : undefined;
	const rows = usePathRows(target);
	const title = useRegistry(Apps)?.byId.get(app)?.value.title;
	const pick = useViewOrder(target, { where: "page" });
	const shown = usePageView();
	if (rows.kind !== "ready") return null;
	// A ready path holds Pi's row at least.
	const last = rows.rows.at(-1)!;
	const place = rows.end ?? names.place(last.kind, last.name);
	const fallback = defaultPath(rows.rows, target, pick);
	return (
		<EmptyState.Root data-things-app-cannot-show={app}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>
						{t("appCannotShow", title === undefined ? app : text(title), place)}
					</EmptyState.Title>
				</EmptyState.Copy>
				{fallback === undefined ? null : (
					<EmptyState.Actions>
						<Button
							className={touch}
							data-things-open-default=""
							disabled={fallback === LOADING}
							hierarchy="primary"
							onClick={() => {
								if (fallback !== LOADING) redirect(fallback);
							}}
						>
							{t("openDefault")}
						</Button>
					</EmptyState.Actions>
				)}
			</EmptyState.Body>
			<Text render={<p />}>{t("orOpenIn")}</Text>
			<AppTiles page={shown} />
		</EmptyState.Root>
	);
}

/** The order is still deciding: the button shows, disabled. */
const LOADING = Symbol("loading");

/**
 * The address of `target`'s own view by the order at `path` (`?view=`), its Settings face where the order ends there
 * (a workspace or a thing); loading while the order decides; none where it shows nothing (denied, no view).
 */
function defaultPath(path: readonly PathRow[], target: Target, pick: ViewPick): string | typeof LOADING | undefined {
	const ids = path.map(({ workspace }) => workspace);
	switch (pick.kind) {
		case "loading":
			return LOADING;
		case "view":
			return targetPath(ids, target, { kind: "view", view: pick.shown.entry.view });
		case "settings":
			return target.kind === "workspace" || target.kind === "thing"
				? targetPath(ids, target, { kind: "settings" })
				: undefined;
		case "denied":
		case "none":
			return undefined;
	}
}
