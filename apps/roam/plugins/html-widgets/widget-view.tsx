// The widget kind's view: a version in its sandboxed frame, which fills the pane. The frame follows new versions while
// the newest is shown; an older one shows by its address alone.

import type { ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import type { WidgetKind } from "./contract.ts";
import { FramedWidget } from "./widget-frame.tsx";
import type { ShownVersion } from "./widget-route.ts";
import styles from "./widgets.module.css";

/** What the view reads: the newest version, the widget's state and who has it open, in the hold's first answer. */
export const WIDGET_READ = ["newest", "widgetState", "present"] as const;

/** The widget view (`WidgetView`). */
export function WidgetScreen({
	workspace,
	thing,
	held,
	route,
}: ThingViewProps<typeof WidgetKind, typeof WIDGET_READ, ShownVersion>) {
	const { newest, widgetState: state, present } = held.data;
	const read = held.can.read;
	// A version past the newest (an address from elsewhere, a widget written again) shows the newest.
	const shown = route.value === "newest" || route.value >= newest.version ? newest.version : route.value;
	return (
		// `data-main-foot`: the pane leaves out its inset around the view, so the frame reaches the pane's edges.
		<div className={styles.view} data-html-widgets-view={shown} data-main-foot="">
			{read === undefined ? null : (
				<FramedWidget
					className={styles.fill}
					present={present}
					read={read}
					state={state}
					version={shown}
					widget={thing}
					workspace={workspace}
				/>
			)}
		</div>
	);
}
