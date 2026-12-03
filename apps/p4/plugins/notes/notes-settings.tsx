// The notes kind's Settings part (target §24): the notebook's order, shown to a reader, changed by a writer (unless the
// part is shown read-only). Nothing without Read.

import { Dropdown, KeyValue, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingSettingsProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { NotesKind, NotesOrder } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./notes.module.css";

/** The orders, in the order the Settings part offers them. */
const ORDERS: readonly NotesOrder[] = ["newest", "oldest"];

/** The Settings part: the order, which a caller with Write changes where the part isn't read-only. */
export function NotesSettings({ ref, readOnly }: ThingSettingsProps<typeof NotesKind>) {
	// `undefined` without Read; `set` without Write.
	const order = useWatch(withTicks(ref, "read")?.order);
	const set = readOnly ? undefined : withTicks(ref, "write");
	const action = useAction();
	const { t } = useMessages(messages);
	if (order === undefined) return null;
	return (
		<Stack align="start" gap="xSmall">
			{set === undefined ? (
				<KeyValue.Inline>
					<KeyValue.Key>{t("order")}</KeyValue.Key>
					<KeyValue.Value>{t(order)}</KeyValue.Value>
				</KeyValue.Inline>
			) : (
				<Dropdown.Root
					items={ORDERS.map((value) => ({ value, label: t(value) }))}
					onValueChange={(next: NotesOrder | null) => {
						if (next !== null) action.run((ctx) => set.setOrder({ order: next }, ctx));
					}}
					value={order}
				>
					<Dropdown.Label>{t("order")}</Dropdown.Label>
					<Dropdown.Trigger>
						<Dropdown.Value />
						<Dropdown.Icon />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{ORDERS.map((value) => (
										<Dropdown.Item key={value} value={value}>
											<Dropdown.ItemText>{t(value)}</Dropdown.ItemText>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
			)}
			{action.error && (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</Stack>
	);
}
