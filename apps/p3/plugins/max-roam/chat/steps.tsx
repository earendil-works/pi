// The steps view: one run of the agent's work, step by step on a timeline. Each step is a line (what was done) and a
// quieter line (what it was given or made); pressed, it opens: a thought shows in full, a call shows its input and
// output as code. The tools' words and their input and output come from the plugins that own them
// (`ToolActivities`).

import { CopyButton, Image, Text } from "@earendil-works/elanor-react";
import { AutoAwesomeIcon } from "@earendil-works/p3/v1/web";
import { memo, useLayoutEffect, useRef, useState } from "react";
import {
	type ChatItem,
	describe,
	firstLine,
	live,
	plainText,
	type Step,
	type StepCode,
	stepInput,
	stepOutput,
	type ToolActivityTable,
	type WheelEntry,
} from "../model/index.ts";
import { CodeSnippet, Markdown, Timeline } from "../ui/index.ts";
import { ICONS, Words } from "./activity.tsx";
import styles from "./chat.module.css";
import { imageSrc } from "./images.ts";

type Activity = Extract<ChatItem, { type: "activity" }>;

/** Code in a step's detail, with a button that copies it. Long code scrolls within its place. */
function Code({ code }: { code: StepCode }) {
	return (
		<CodeSnippet
			className={styles.stepCode}
			language={code.language}
			actions={<CopyButton value={code.code} aria-label="Copy" />}
		>
			{code.code}
		</CodeSnippet>
	);
}

function CallStep({ step, tools }: { step: Step; tools: ToolActivityTable }) {
	const described = describe(step, tools);
	const label = step.status === "running" ? live(step, tools) : described.label;
	const input = stepInput(step.tool, tools);
	const output = stepOutput(step.tool, tools);
	// The second line: what the tool says about it (its result, why it failed), or what it was given.
	const second = described.description ?? (input ? firstLine(input.code) : undefined);
	return (
		<Timeline.Item
			value={step.id}
			data-step={step.id}
			status={step.status === "running" ? "running" : step.status === "error" ? "failed" : "done"}
		>
			<Timeline.Trigger icon={ICONS[label.kind]()}>
				<Timeline.Title>
					<Words label={label} />
				</Timeline.Title>
				{second && <Timeline.Description>{second}</Timeline.Description>}
			</Timeline.Trigger>
			<Timeline.Panel>
				{input && (
					<Timeline.Section label="Input">
						<Code code={input} />
					</Timeline.Section>
				)}
				{step.tool.images.length > 0 && (
					<Timeline.Section label={step.tool.images.length === 1 ? "Image" : "Images"}>
						{step.tool.images.map((image, index) => (
							<Image
								// biome-ignore lint/suspicious/noArrayIndexKey: a result's images never change.
								key={index}
								className={styles.stepImage}
								src={imageSrc(image)}
								loading="lazy"
								alt={`Image ${index + 1} of the result`}
							/>
						))}
					</Timeline.Section>
				)}
				{/* A result that is an image is the image; its text only says so. */}
				{step.tool.images.length > 0 && step.status !== "error" ? null : output ? (
					<Timeline.Section label={step.status === "error" ? "Error" : "Output"}>
						<Code code={output} />
					</Timeline.Section>
				) : (
					<Text className={styles.muted}>{step.status === "running" ? "Running…" : "No output."}</Text>
				)}
			</Timeline.Panel>
		</Timeline.Item>
	);
}

function ThoughtStep({
	id,
	kind,
	text,
	live: thinking,
}: {
	id: string;
	kind: "thought" | "text";
	text: string;
	live: boolean;
}) {
	return (
		<Timeline.Item value={id} data-step={id} status={thinking ? "running" : "done"}>
			<Timeline.Trigger icon={<AutoAwesomeIcon />}>
				<Timeline.Title>{kind === "text" ? "Wrote" : thinking ? "Thinking…" : "Thought"}</Timeline.Title>
				{text.trim() && <Timeline.Description>{plainText(firstLine(text))}</Timeline.Description>}
			</Timeline.Trigger>
			<Timeline.Panel>
				<Markdown text={text} breaks />
			</Timeline.Panel>
		</Timeline.Item>
	);
}

/** Within this distance (px) of its end, the view is at its end, and stays there as steps come. */
const END_SLACK = 24;

/**
 * The steps of the run `item` (a run of the agent's work), or a line saying which to choose. It opens at `step` (the
 * one the pressed wheel showed), else at its end: the newest step, which a finished run's reader looks for. Each
 * press (`press`) goes there again. At its end, it stays there as steps come in.
 */
export const StepsView = memo(function StepsView({
	item,
	tools,
	step,
	press,
}: {
	item: Activity | undefined;
	tools: ToolActivityTable;
	step: string | undefined;
	press: number;
}) {
	const scroller = useRef<HTMLDivElement>(null);
	const spacer = useRef<HTMLDivElement>(null);
	// The steps open: the reader's, and the one a press on the wheel went to.
	const [open, setOpen] = useState<string[]>(() => (step === undefined ? [] : [step]));
	const [pressed, setPressed] = useState(press);
	if (pressed !== press) {
		setPressed(press);
		if (step !== undefined && !open.includes(step)) setOpen([...open, step]);
	}
	const atEnd = useRef(true);
	const count = item ? (item.entries ?? item.steps).length : 0;
	/**
	 * The room a closed step left below the steps (`spacer`) goes as the reader scrolls up: only as much stays as
	 * keeps the scroll position where it is, so the steps never jump down while they close, and no empty room is left.
	 */
	const reclaim = (): void => {
		const element = scroller.current;
		const space = spacer.current;
		if (!element || !space) return;
		const room = Number.parseFloat(space.style.blockSize || "0");
		if (!room) return;
		const needed = element.scrollTop + element.clientHeight - (element.scrollHeight - room);
		space.style.blockSize = `${Math.max(0, Math.min(room, needed))}px`;
	};
	// To the step pressed, or to the end, as the view opens and at every press.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a press is when to go.
	useLayoutEffect(() => {
		const element = scroller.current;
		if (!element) return;
		const target =
			step === undefined ? undefined : element.querySelector<HTMLElement>(`[data-step="${CSS.escape(step)}"]`);
		if (target) {
			// The step at the view's top, a little below its edge: it opens below, into the view.
			const box = element.getBoundingClientRect();
			element.scrollTop += target.getBoundingClientRect().top - box.top - box.height / 8;
		} else element.scrollTop = element.scrollHeight;
		atEnd.current = element.scrollHeight - element.clientHeight - element.scrollTop <= END_SLACK;
	}, [press]);
	// New steps: a reader at the end sees them come.
	// biome-ignore lint/correctness/useExhaustiveDependencies: when steps come.
	useLayoutEffect(() => {
		const element = scroller.current;
		if (element && atEnd.current) element.scrollTop = element.scrollHeight;
	}, [count]);
	if (!item)
		return (
			<div className={styles.stepsEmpty}>
				<Text className={styles.muted}>Press a run of the agent's work in the transcript to see its steps.</Text>
			</div>
		);
	const entries: readonly WheelEntry[] = item.entries ?? item.steps.map((step) => ({ kind: "call", step }));
	return (
		<div
			ref={scroller}
			className={styles.stepsView}
			onScroll={(event) => {
				const element = event.currentTarget;
				atEnd.current = element.scrollHeight - element.clientHeight - element.scrollTop <= END_SLACK;
				reclaim();
			}}
		>
			<Timeline.Root
				value={open}
				onValueChange={(value, details) => {
					setOpen(value.map(String));
					// A step closing near the end: the room it took stays below the steps for now, so nothing moves.
					const source =
						details.trigger ?? (details.event.target instanceof Element ? details.event.target : undefined);
					const opened = source?.closest("[data-step]");
					const panel = opened?.querySelector<HTMLElement>("[role=region]");
					if (!opened?.hasAttribute("data-open") || !panel || !spacer.current) return;
					const room = Number.parseFloat(spacer.current.style.blockSize || "0") + panel.offsetHeight;
					spacer.current.style.blockSize = `${room}px`;
				}}
			>
				{entries.map((entry) =>
					entry.kind === "call" ? (
						<CallStep key={entry.step.id} step={entry.step} tools={tools} />
					) : (
						<ThoughtStep key={entry.id} id={entry.id} kind={entry.kind} text={entry.text} live={entry.live} />
					),
				)}
			</Timeline.Root>
			<div ref={spacer} aria-hidden="true" />
		</div>
	);
});
