// The model picker (target §18; its token `ModelPicker` in `/v1/web`): a chip with the model provider's name, the
// model's name and, for a reasoning model, its thinking level ("Anthropic · claude-sonnet-4 · medium"). A click opens
// the picker: a popover on a wide viewport, a sheet on a phone (Back closes it first). On top a search field (by model
// and provider name, each word a prefix), then one group per model provider, each model a row with its name and context
// window, the chosen one marked; a reasoning model shows the thinking levels under the rows and closes on that second
// choice, a model without reasoning closes at once. Without `onChange` the chip is plain text. While `models` is
// `undefined`: "Loading models", disabled; a `value` no longer offered shows with a warning mark (also with no models
// at all, then as plain text); no models and no choice: the no-models line. The chip that opens the picker owns its
// sheet, so the sheet and its history entry go with it when the picker can no longer open (no models, read-only).

import { Button, Popover, Search, Stack, Text } from "@earendil-works/elanor-react";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/p4/v1";
import { SheetFrame, useMessages, useNarrowViewport, useSheet, WarningIcon } from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import type { ModelId, ModelInfo, ProviderId, ProviderRows } from "./contract.ts";
import type { ModelPickerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./model-picker.module.css";
import { filtered } from "./search.ts";

/** A thinking level (the harness's). */
type ThinkingLevel = ModelChoice["thinking"];

/** The level a reasoning model starts with when the choice had none for it. */
const DEFAULT_LEVEL: ThinkingLevel = "medium";

/** The picker's sheet on a phone. */
const PICKER_SHEET = "model-picker";

/** The picker: see the file's head (the component behind `ModelPicker`'s token). */
export function ModelPickerView({ models, value, onChange }: ModelPickerProps) {
	const { t } = useMessages(messages);
	if (models === undefined) {
		return (
			<Button data-providers-picker="loading" density="compact" disabled hierarchy="secondary">
				{t("loadingModels")}
			</Button>
		);
	}
	// No models (no providers, or providers whose accounts offer none): an empty choice says so; a choice made still
	// shows, marked not available, with nothing to pick from.
	const offered = models.some((row) => row.models.length !== 0);
	if (!offered && value === null) return <Text data-providers-picker="none">{t("noProviders")}</Text>;
	const chosen = value === null ? undefined : find(models, value);
	const chip = <ChipText chosen={chosen} value={value} />;
	if (onChange === undefined || !offered) {
		return (
			<Text className={styles.chip} data-providers-picker="read">
				{chip}
			</Text>
		);
	}
	return <PickerChip chip={chip} models={models} onChange={onChange} value={value} />;
}

/** The chip's content: the choice's label (or "Choose a model"), marked when the choice is no longer offered. */
function ChipText({
	value,
	chosen,
}: {
	readonly value: ModelChoice | null;
	readonly chosen: { readonly row: ProviderRows; readonly model: ModelInfo } | undefined;
}) {
	const { t } = useMessages(messages);
	const unavailable = value !== null && chosen === undefined;
	return (
		<>
			{unavailable ? <WarningIcon aria-label={t("notAvailable")} /> : null}
			<span>{chipLabel(value, chosen) ?? t("chooseModel")}</span>
			{unavailable ? <span className={styles.note}>{t("notAvailable")}</span> : null}
		</>
	);
}

/**
 * The chip that opens the picker: a popover on a wide viewport, a sheet on a phone. It owns the sheet, so when it
 * unmounts (the models gone, the picker read-only) its open sheet ends with it and `useSheet` gives its history entry
 * back.
 */
function PickerChip({
	models,
	value,
	onChange,
	chip,
}: {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly onChange: (choice: ModelChoice) => void;
	readonly chip: ReactNode;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [open, setOpen] = useState(false);
	const choose = (choice: ModelChoice) => {
		onChange(choice);
		if (sheet.isOpen(PICKER_SHEET)) sheet.close();
		setOpen(false);
	};
	const body = <PickerBody models={models} onChoose={choose} value={value} />;
	// An open sheet stays a sheet across a rotation: its entry is in the history, so Back must find it shown.
	if (narrow || sheet.isOpen(PICKER_SHEET)) {
		return (
			<>
				<Button
					className={styles.chip}
					data-providers-picker="chip"
					density="compact"
					hierarchy="secondary"
					onClick={() => sheet.open(PICKER_SHEET)}
				>
					{chip}
				</Button>
				{sheet.isOpen(PICKER_SHEET) ? (
					<SheetFrame onClose={sheet.close} title={t("search")}>
						{body}
					</SheetFrame>
				) : null}
			</>
		);
	}
	return (
		<Popover.Root onOpenChange={setOpen} open={open}>
			<Popover.Trigger
				data-providers-picker="chip"
				render={<Button className={styles.chip} density="compact" hierarchy="secondary" />}
			>
				{chip}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" sideOffset={4}>
					<Popover.Popup className={styles.popup} data-providers-picker-popup>
						{body}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The search field, the groups and, after a reasoning model is picked, its thinking levels. */
function PickerBody({
	models,
	value,
	onChoose,
}: {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly onChoose: (choice: ModelChoice) => void;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [reasoning, setReasoning] = useState<{ readonly provider: ProviderId; readonly model: ModelId } | undefined>(
		undefined,
	);
	// The rows come nearest last (one direction for lists by nearness); the picker shows the nearest group on top.
	const shown = filtered(models, query).reverse();
	const pick = (provider: ProviderId, info: ModelInfo) => {
		if (!info.reasoning) return onChoose({ provider, model: info.model, thinking: "off" });
		setReasoning({ provider, model: info.model });
	};
	const level =
		reasoning !== undefined && value?.provider === reasoning.provider && value.model === reasoning.model
			? value.thinking
			: DEFAULT_LEVEL;
	return (
		<Stack className={styles.body} gap="small">
			<Search
				aria-label={t("search")}
				autoFocus
				data-providers-search
				onChange={(event) => setQuery(event.currentTarget.value)}
				placeholder={t("search")}
				value={query}
			/>
			{shown.length === 0 ? <Text>{t("noneFound")}</Text> : null}
			<div className={styles.groups}>
				{shown.map((row) => (
					<section className={styles.group} data-providers-group={row.provider} key={row.provider}>
						<Text className={styles.groupName}>{row.providerName}</Text>
						{row.models.map((info) => {
							const isChosen = value?.provider === row.provider && value.model === info.model;
							const isPicked = reasoning?.provider === row.provider && reasoning.model === info.model;
							return (
								<button
									aria-pressed={isChosen || isPicked}
									className={styles.row}
									data-providers-model={info.model}
									key={info.model}
									onClick={() => pick(row.provider, info)}
									type="button"
								>
									<span>{info.name}</span>
									<span className={styles.note}>{t("contextWindow", tokens(info.contextWindow))}</span>
								</button>
							);
						})}
					</section>
				))}
			</div>
			{reasoning === undefined ? null : (
				<Stack data-providers-thinking gap="xSmall">
					<Text className={styles.groupName}>{t("thinking")}</Text>
					<Stack direction="row" gap="xSmall" wrap="wrap">
						{THINKING_LEVELS.map((each) => (
							<Button
								aria-pressed={each === level}
								data-providers-level={each}
								density="compact"
								hierarchy={each === level ? "primary" : "secondary"}
								key={each}
								onClick={() => onChoose({ ...reasoning, thinking: each })}
							>
								{each}
							</Button>
						))}
					</Stack>
				</Stack>
			)}
		</Stack>
	);
}

/** The model `choice` names among `models`, with its provider's rows; `undefined`: not offered. */
function find(
	models: readonly ProviderRows[],
	choice: ModelChoice,
): { readonly row: ProviderRows; readonly model: ModelInfo } | undefined {
	const row = models.find(({ provider }) => provider === choice.provider);
	const model = row?.models.find((info) => info.model === choice.model);
	return row === undefined || model === undefined ? undefined : { row, model };
}

/** The chip's text: provider, model and (reasoning) thinking level; the choice's own ids when it is not offered. */
function chipLabel(
	value: ModelChoice | null,
	chosen: { readonly row: ProviderRows; readonly model: ModelInfo } | undefined,
): string | undefined {
	if (value === null) return undefined;
	if (chosen === undefined) return value.model;
	const parts = [chosen.row.providerName, chosen.model.name];
	if (chosen.model.reasoning) parts.push(value.thinking);
	return parts.join(" · ");
}

/** A token count, short: 200000 as "200k", 1000000 as "1M". */
function tokens(count: number): string {
	if (count >= 1_000_000) return `${Math.round(count / 100_000) / 10}M`;
	if (count >= 1_000) return `${Math.round(count / 1_000)}k`;
	return String(count);
}
