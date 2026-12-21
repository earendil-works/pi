// `ConfirmPopover`, behind `/v1/web`'s token: a row's act asked in place (target §18). A popover from the row's act
// button at every width, beside it at its start (the acts stand at the rows' ends, so it covers its own row's words and
// never another row's act), `/v1/web`'s wrapper (closed when the page traverses, a modal command scope), the focus kept
// in it, Cancel focused as it opens, the act in the danger colour. While the act is out only its outcome closes it: Cancel
// waits, and Escape, a press outside and the focus leaving are refused. Back can't wait (the history moved): the popover
// closes and the act's context is aborted, so the code after its call does nothing off-screen; the popover gone with its
// row (the act took the row away) aborts nothing. Refused, it says why and stays open; done, it closes. Each opening
// asks afresh, with no refusal of an earlier one. Closed, the focus goes back to the trigger, unless the act took the
// row away or the owner moved the focus on (to the next row's act): then the focus is the owner's. The return skips
// the trigger's own Base UI focus handlers, so its tooltip stays closed. Tab and hover still open it.

import { Button } from "@earendil-works/elanor-react";
import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { Popover, type Popup, useAction, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { ConfirmPopoverProps } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import styles from "./confirm-popover.module.css";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";

/** A row's act asked in place (see the file's head). */
export function ConfirmPopover({ trigger, title, text, act, onConfirm, data }: ConfirmPopoverProps) {
	const popup = usePopup();
	// The act's own abort while it is out (`undefined`: none is), for every opening's question.
	const running = useRef<AbortController | undefined>(undefined);
	const anchor = useRef<HTMLButtonElement>(null);
	// Returning focus must not open the trigger's tooltip: it would take the next Escape from the enclosing dialog.
	const returning = useRef(false);
	const frame = useRef<HTMLDivElement>(null);
	const finalFocus = (): HTMLElement | false => {
		const target = backTo(anchor.current, frame.current);
		if (target === false) return false;
		// Base UI queues its focus microtask just after finalFocus returns. Bracket that job so even a skipped
		// return (a disabled trigger, a cancelled job) leaves the person's next Tab alone.
		queueMicrotask(() => {
			returning.current = true;
			queueMicrotask(() => {
				returning.current = false;
			});
		});
		return target;
	};
	const cancel = useRef<HTMLButtonElement>(null);
	// Each opening's question is keyed by it: one reopened while its last close still fades asks afresh.
	const [opening, setOpening] = useState(0);
	const { open, onOpenChange } = popup;
	const asked = useMemo<Popup>(
		() => ({
			...popup,
			onOpenChange: (next: boolean) => {
				if (next || running.current === undefined) onOpenChange(next);
			},
		}),
		[popup, onOpenChange],
	);
	// Closed while the act is out: by Back, which closes every popup when the page traverses and can't wait.
	useEffect(() => {
		if (!open) running.current?.abort();
	}, [open]);
	return (
		<Popover.Root modal="trap-focus" popup={asked}>
			<Popover.Trigger
				onClick={() => setOpening((count) => count + 1)}
				onFocus={(event) => {
					if (returning.current) event.preventBaseUIHandler();
					returning.current = false;
				}}
				ref={anchor}
				render={trigger}
			/>
			<Popover.Portal>
				<Popover.Positioner side="inline-start" sideOffset={4}>
					<Popover.Popup
						className={styles.popup}
						data-things-confirm-popover=""
						finalFocus={finalFocus}
						initialFocus={cancel}
						key={opening}
						ref={frame}
						{...data}
					>
						<Question
							act={act}
							cancel={cancel}
							close={() => onOpenChange(false)}
							onConfirm={onConfirm}
							running={running}
							text={text}
							title={title}
						/>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * Where the focus goes as the popover closes: back to `trigger`, unless it went with its row (the act took it away) or
 * the focus moved on out of `frame` (its owner put it on the next row): then nowhere, the owner's.
 */
function backTo(trigger: HTMLElement | null, frame: HTMLElement | null): HTMLElement | false {
	// The DOM's own state: a trigger detached in this commit may still be in its ref.
	if (trigger === null || !trigger.isConnected) return false;
	const { activeElement, body } = trigger.ownerDocument;
	const movedOn = activeElement !== null && activeElement !== body && frame?.contains(activeElement) !== true;
	return movedOn ? false : trigger;
}

/**
 * One opening's question: its title, what happens, a refusal, Cancel (`cancel`, its initial focus) and the act;
 * `running` the act's abort while it is out, `close` the popover's close once it is done.
 */
function Question({
	title,
	text,
	act,
	onConfirm,
	cancel,
	running,
	close,
}: {
	readonly title: string;
	readonly text: ReactNode;
	readonly act: string;
	readonly onConfirm: (ctx: Context) => Promise<void>;
	readonly cancel: RefObject<HTMLButtonElement | null>;
	readonly running: RefObject<AbortController | undefined>;
	readonly close: () => void;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const go = () => {
		// One act per opening: a second press before the button shows the first one out runs nothing.
		if (running.current !== undefined) return;
		const abort = new AbortController();
		running.current = abort;
		action.run(async (ctx) => {
			try {
				await onConfirm(withAbortSignal(abort.signal, ctx));
			} finally {
				running.current = undefined;
			}
			close();
		});
	};
	return (
		<>
			<Popover.Title className={styles.title}>{title}</Popover.Title>
			<Popover.Description>{text}</Popover.Description>
			<ErrorLine text={action.error} />
			<div className={styles.buttons}>
				<Popover.Close
					render={
						<Button data-things-confirm-cancel="" disabled={action.pending} hierarchy="secondary" ref={cancel} />
					}
				>
					{t("cancel")}
				</Popover.Close>
				<Button data-things-confirm-go="" onClick={go} pending={action.pending} semantic="negative">
					{act}
				</Button>
			</div>
		</>
	);
}
