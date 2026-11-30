// The notes kind's Settings part (target §24): the notebook's order, shown to a reader, changed by a writer. Nothing
// without Read.

import { withGranted } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useId } from "react";
import type { NotesKind, NotesOrder } from "./contract.ts";
import { messages } from "./messages.ts";

/** The Settings part: the order, which a caller with Write changes. */
export function NotesSettings({ ref }: ThingViewProps<typeof NotesKind>) {
	// `undefined` without Read; `set` without Write.
	const order = useWatch(withGranted(ref, "order")?.order);
	const set = withGranted(ref, "setOrder");
	const action = useAction();
	const { t } = useMessages(messages);
	const id = useId();
	if (order === undefined) return null;
	return (
		<div>
			{set === undefined ? (
				<span>
					{t("order")} {t(order)}
				</span>
			) : (
				<>
					<label htmlFor={id}>{t("order")}</label>{" "}
					<select
						id={id}
						value={order}
						onChange={(event) => {
							const next: NotesOrder = event.target.value === "oldest" ? "oldest" : "newest";
							action.run((ctx) => set.setOrder({ order: next }, ctx));
						}}
					>
						<option value="newest">{t("newest")}</option>
						<option value="oldest">{t("oldest")}</option>
					</select>
				</>
			)}
			{action.error && <span role="alert">{action.error}</span>}
		</div>
	);
}
