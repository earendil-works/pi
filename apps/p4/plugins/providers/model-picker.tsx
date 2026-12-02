// The model picker (target §18; its token `ModelPicker` in `/v1/web`): a chip with the model provider's name, the model's name and, for a
// reasoning model, its thinking level ("Anthropic · claude-sonnet-4 · medium"). A click opens the picker: a popover on
// a wide viewport, a sheet on a phone (Back closes it first). On top a search field (by model and provider name, each
// word a prefix), then one group per model provider, each model a row with its name and context window, the chosen
// one marked; a reasoning model shows the thinking levels under the rows and closes on that second choice, a model
// without reasoning closes at once. Without `onChange` the chip is plain text. While `models` is `undefined`: "Loading
// models", disabled; a `value` no longer offered shows with a warning mark; no models: the no-models line.

import { Button, Popover, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/p4/v1";
import { SheetFrame, useMessages, useNarrowViewport, useSheet, WarningIcon } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { ModelInfo, ProviderRows } from "./contract.ts";
import type { ModelPickerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./model-picker.module.css";
import { filtered } from "./search.ts";

/** A thinking level (the harness's). */
type ThinkingLevel = ModelChoice["thinking"];

/** Every thinking level, in order (the harness clamps a level to the model at each request). */
const LEVELS: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The level a reasoning model starts with when the choice had none for it. */
const DEFAULT_LEVEL: ThinkingLevel = "medium";

/** The picker's sheet on a phone. */
const PICKER_SHEET = "model-picker";

/** The picker: see the file's head (the component behind `ModelPicker`'s token). */
export function ModelPickerView({ models, value, onChange }: ModelPickerProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const [open, setOpen] = useState(false);
	if (models === undefined) {
		return (
			<Button data-providers-picker="loading" density="compact" disabled hierarchy="secondary">
				{t("loadingModels")}
			</Button>
		);
	}
	if (models.length === 0) return <Text data-providers-picker="none">{t("noProviders")}</Text>;
	const chosen = value === null ? undefined : find(models, value);
	const label = chipLabel(value, chosen);
	const unavailable = value !== null && chosen === undefined;
	const chip = (
		<>
			{unavailable ? <WarningIcon aria-label={t("notAvailable")} /> : null}
			<span>{label ?? t("chooseModel")}</span>
			{unavailable ? <span className={styles.note}>{t("notAvailable")}</span> : null}
		</>
	);
	if (onChange === undefined) {
		return (
			<Text className={styles.chip} data-providers-picker="read">
				{chip}
			</Text>
		);
	}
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
	const [reasoning, setReasoning] = useState<{ readonly provider: string; readonly model: string } | undefined>(
		undefined,
	);
	// The rows come nearest last (one direction for lists by nearness); the picker shows the nearest group on top.
	const shown = filtered(models, query).reverse();
	const pick = (provider: string, model: ModelInfo) => {
		if (!model.reasoning) return onChoose({ provider, model: model.id, thinking: "off" });
		setReasoning({ provider, model: model.id });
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
					<section className={styles.group} data-providers-group={row.id} key={row.id}>
						<Text className={styles.groupName}>{row.providerName}</Text>
						{row.models.map((model) => {
							const isChosen = value?.provider === row.id && value.model === model.id;
							const isPicked = reasoning?.provider === row.id && reasoning.model === model.id;
							return (
								<button
									aria-pressed={isChosen || isPicked}
									className={styles.row}
									data-providers-model={model.id}
									key={model.id}
									onClick={() => pick(row.id, model)}
									type="button"
								>
									<span>{model.name}</span>
									<span className={styles.note}>{t("contextWindow", tokens(model.contextWindow))}</span>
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
						{LEVELS.map((each) => (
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
	const row = models.find(({ id }) => id === choice.provider);
	const model = row?.models.find(({ id }) => id === choice.model);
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
