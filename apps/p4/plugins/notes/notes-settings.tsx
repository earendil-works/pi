// The notes kind's Settings part (target §24): the notebook's order as a row, shown to a reader, changed by a writer
// (unless the part is shown read-only), at once. Nothing without Read.

import {
	ErrorLine,
	PickRow,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/p4/v1/web";
import type { NotesKind, NotesOrder } from "./contract.ts";
import { messages } from "./messages.ts";

/** The orders, in the order the Settings part offers them. */
const ORDERS: readonly NotesOrder[] = ["newest", "oldest"];

/** The Settings part: the order, which a caller with Write changes where the part isn't read-only. */
export function NotesSettings({ held, readOnly }: ThingSettingsProps<typeof NotesKind>) {
	// `undefined` without Read (a member only some readers have: watched through its tick); `set` without Write.
	const order = useWatch(held.can.read?.order);
	const set = readOnly ? undefined : held.can.write;
	const action = useAction(held);
	const { t } = useMessages(messages);
	if (order === undefined) return null;
	return (
		<>
			<RowList>
				<PickRow
					data={{ "data-notes-order": "" }}
					label={t("order")}
					onPick={
						set === undefined ? undefined : (next) => action.overlap((ctx) => set.setOrder({ order: next }, ctx))
					}
					options={ORDERS.map((value) => ({ value, label: t(value) }))}
					value={order}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
