// The model and thinking pickers in the composer's footer (Max's Composer spec, "Model and thinking level"; Ramiz's
// f7dcfe8c3 and 5923e8a88 in p3's max-roam, `actions.tsx`'s `ModelPickers` and `useBackToText`, on Elanor's dropdowns
// in place of max-roam's): ghost triggers, each a direct child of `Composer.Footer`. The model list groups the models
// by provider (the provider in use first, then by when each was last chosen on this device), a search ranks them; the
// thinking levels show for a reasoning model. A pick or a close puts the focus back in the composer's text (not on a
// touch screen, where that would raise the keyboard). Each list takes `usePopup` (p4's), so Back closes it.

import {
	announce,
	Composer,
	Dropdown,
	type DropdownRootChangeEventReason,
	SearchableDropdown,
	type SearchableDropdownRootChangeEventReason,
	Skeleton,
} from "@earendil-works/elanor-react";
import { CheckIcon, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { useMemo, useRef, useState } from "react";
import styles from "./composer.module.css";
import { messages } from "./messages.ts";
import type { Choice } from "./model-choice.ts";
import type { ModelFacts } from "./model-facts.ts";
import { groupedModels, isSearch, providerOrder, recentProviders, searchedModels } from "./model-list.ts";
import { useTouch } from "./touch.ts";

/**
 * The model and thinking level, in the composer's footer; only who has Configure on the agent thing chooses. Must sit
 * inside `Composer.Root`: a pick or a close puts the focus back in its text.
 */
export function ModelPickers({
	facts,
	disabled,
	onChoose,
}: {
	readonly facts: ModelFacts;
	readonly disabled: boolean;
	readonly onChoose: (choice: Choice) => void;
}) {
	const { t } = useMessages(messages);
	const { loading, listed, byValue } = facts;
	const [query, setQuery] = useState("");
	// Read from device storage when the list opens, not on every render.
	const [recent, setRecent] = useState(recentProviders);
	const current = facts.provider;
	const order = useMemo(
		() =>
			providerOrder(
				listed.map((each) => each.provider),
				recent,
				current,
			),
		[listed, recent, current],
	);
	const groups = useMemo(() => groupedModels(listed, order), [listed, order]);
	const all = useMemo(() => groups.flatMap((group) => group.models.map((each) => each.value)), [groups]);
	const searching = isSearch(query);
	const found = useMemo(
		() => (searching ? searchedModels(listed, query, order) : []),
		[searching, listed, query, order],
	);
	const foundValues = useMemo(() => found.map((each) => each.value), [found]);
	const modelFocus = useBackToText();
	const thinkingFocus = useBackToText();
	// Target §21 (p4; Astra, round 2): an open list never follows Back or Forward onto the entry the page lands on.
	const modelPopup = usePopup();
	const thinkingPopup = usePopup();
	return (
		<>
			<SearchableDropdown.Root
				items={all}
				// Base UI's filter decides only whether an item matches, not the order: the search passes its ranked
				// results.
				filteredItems={searching ? foundValues : all}
				// Enter takes the first result while typing, until another is highlighted (spec row).
				autoHighlight
				onInputValueChange={setQuery}
				value={facts.value}
				disabled={disabled || loading}
				open={modelPopup.open}
				onOpenChange={(open, details) => {
					modelPopup.onOpenChange(open);
					if (open) setRecent(recentProviders());
					else modelFocus.closed(details.reason);
				}}
				onValueChange={(next) => {
					if (next === null) return;
					const entry = byValue.get(next);
					if (entry === undefined) return;
					onChoose({ kind: "model", entry });
					modelFocus.picked(t("pickedModel", entry.model.name, entry.providerName));
				}}
			>
				<SearchableDropdown.Trigger
					variant="ghost"
					density="compact"
					aria-label={t("model")}
					className={styles.model}
					data-composer-model=""
					ref={modelFocus.trigger}
				>
					<span className={styles.modelLabel}>
						{loading ? (
							<Skeleton>{t("defaultModel")}</Skeleton>
						) : (
							<>
								<span className={styles.modelName}>{facts.name ?? t("defaultModel")}</span>
								{facts.provider === undefined ? null : (
									<span className={styles.modelProvider}>({facts.provider})</span>
								)}
							</>
						)}
					</span>
				</SearchableDropdown.Trigger>
				<SearchableDropdown.Portal>
					<SearchableDropdown.Positioner>
						<SearchableDropdown.Popup
							aria-label={t("chooseModel")}
							data-composer-models=""
							ref={modelFocus.popup}
							finalFocus={modelFocus.finalFocus}
						>
							<SearchableDropdown.InputGroup>
								<SearchableDropdown.Input aria-label={t("searchModels")} placeholder={t("searchModels")} />
							</SearchableDropdown.InputGroup>
							<SearchableDropdown.Empty>{t("noModels")}</SearchableDropdown.Empty>
							<SearchableDropdown.List>
								{searching
									? found.map((each) => (
											<SearchableDropdown.Item
												key={each.value}
												value={each.value}
												data-composer-model-item={each.model}
											>
												{each.name}
												<span className={styles.provider}>{each.provider}</span>
												<SearchableDropdown.ItemIndicator>
													<CheckIcon />
												</SearchableDropdown.ItemIndicator>
											</SearchableDropdown.Item>
										))
									: groups.map((group) => (
											<SearchableDropdown.Group key={group.provider}>
												<SearchableDropdown.GroupLabel>{group.provider}</SearchableDropdown.GroupLabel>
												{group.models.map((each) => (
													<SearchableDropdown.Item
														key={each.value}
														value={each.value}
														data-composer-model-item={each.model}
													>
														{each.name}
														<SearchableDropdown.ItemIndicator>
															<CheckIcon />
														</SearchableDropdown.ItemIndicator>
													</SearchableDropdown.Item>
												))}
											</SearchableDropdown.Group>
										))}
							</SearchableDropdown.List>
						</SearchableDropdown.Popup>
					</SearchableDropdown.Positioner>
				</SearchableDropdown.Portal>
			</SearchableDropdown.Root>
			{facts.thinkingLevels.length > 0 || loading ? (
				<Dropdown.Root
					value={facts.thinkingLevel ?? null}
					disabled={disabled || loading || facts.value === null}
					open={thinkingPopup.open}
					onOpenChange={(open, details) => {
						thinkingPopup.onOpenChange(open);
						if (!open) thinkingFocus.closed(details.reason);
					}}
					onValueChange={(next) => {
						if (next === null) return;
						onChoose({ kind: "thinking", level: next });
						thinkingFocus.picked(t("pickedLevel", next));
					}}
				>
					<Dropdown.Trigger
						variant="ghost"
						density="compact"
						aria-label={t("thinkingLevel")}
						className={styles.thinking}
						data-composer-thinking=""
						ref={thinkingFocus.trigger}
					>
						{loading ? <Skeleton>medium</Skeleton> : <Dropdown.Value placeholder={t("thinkingPlaceholder")} />}
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup ref={thinkingFocus.popup} finalFocus={thinkingFocus.finalFocus}>
								<Dropdown.List>
									{facts.thinkingLevels.map((level) => (
										<Dropdown.Item key={level} value={level} data-composer-level={level}>
											{level}
											<Dropdown.ItemIndicator>
												<CheckIcon />
											</Dropdown.ItemIndicator>
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
			) : null}
		</>
	);
}

/**
 * Sends one picker's focus back on close, picked or not, to the composer's text at its caret (Max's Composer spec,
 * "Model and thinking level"). On a touch screen Base UI's default (the trigger) stays: focusing the text raises the
 * keyboard.
 * `trigger` and `popup` are the refs of its trigger and popup; the Root's `onOpenChange` calls `closed`, its
 * `onValueChange` calls `picked`.
 */
function useBackToText() {
	const actions = Composer.useActions();
	const touch = useTouch();
	const trigger = useRef<HTMLButtonElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	// Moved at once, not in `finalFocus`: that runs only when the popup unmounts after its exit animation, and a key
	// typed meanwhile lands in the closing search and reopens the picker. A microtask, because Select focuses the
	// pressed item after `onOpenChange` returns.
	const closed = (reason: SearchableDropdownRootChangeEventReason | DropdownRootChangeEventReason): void => {
		if (!touch && (reason === "item-press" || reason === "escape-key" || reason === "trigger-press"))
			queueMicrotask(() => actions.focus({ at: "caret" }));
	};
	// Base UI calls this on unmount, also after Tab or a press on another control moved the focus on: only a focus on
	// nothing (a press outside, unless it selected text there) or still in the popup goes back. Returns false because
	// the composer's `focus` moves it and restores the caret. The guard keeps a focus on any other control, the trigger
	// too, so `closed` handles `trigger-press`.
	const finalFocus = (): false => {
		const focused = document.activeElement;
		const onNothing = (focused === null || focused === document.body) && getSelection()?.isCollapsed !== false;
		if (onNothing || popup.current?.contains(focused)) actions.focus({ at: "caret" });
		return false;
	};
	// With the focus in the text, a screen reader does not hear the trigger's new value; on touch the focus is back on
	// the trigger, which reads it.
	const picked = (text: string): void => {
		if (!touch && trigger.current !== null) announce(text, trigger.current);
	};
	// Touch is told apart by the media query, not by Base UI's `closeType` inside `finalFocus`: given any function, Base
	// UI skips its check that the focus moved on, so a tap on the text with a picker open would pull the focus back.
	return { trigger, popup, closed, picked, finalFocus: touch ? undefined : finalFocus };
}
