// The keys editor's recording field (target §21, "Commands and keys"): a text field a key is recorded in by pressing
// it (`recording.ts`: a step holding a modifier or a function key, a second step within a second), or typed by name. A
// press it records is its own: it prevents the press's default in its `keydown`, and the page's dispatcher leaves a
// press whose default an element prevented alone, so no command runs while recording. Escape cancels, Enter takes the
// key. `KeyField` is the field a new key is recorded in; `recordingKeyDown` is its press handling, which the search by
// key shares.

import { parseKey } from "@earendil-works/pi-roam/v1";
import { InputRow, RowList, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { KeyboardEvent } from "react";
import { KeyCaps } from "./key-caps.tsx";
import styles from "./keys-editor.module.css";
import { messages } from "./messages.ts";
import { type Recording, recordPress } from "./recording.ts";

/** What a recording field does with its presses. */
export type RecordingHandlers = {
	readonly recording: Recording;
	readonly onRecording: (recording: Recording) => void;
	readonly onCommit: () => void;
	readonly onCancel: () => void;
	readonly apple: boolean;
};

/**
 * The `keydown` handler of a recording field (see the file's head), for its element's capture phase, so it runs
 * before the field's own keys.
 */
export function recordingKeyDown(handlers: RecordingHandlers): (event: KeyboardEvent) => void {
	return (event) => {
		const { recording, onRecording, onCommit, onCancel, apple } = handlers;
		const step = recordPress(recording, event.nativeEvent, apple, event.timeStamp);
		if (step.kind === "leave") return;
		// The press is the field's: the dispatcher leaves a prevented press alone, the field's own keys never see it.
		event.preventDefault();
		event.stopPropagation();
		if (step.kind === "recorded") onRecording(step.recording);
		else if (step.kind === "commit") onCommit();
		else onCancel();
	};
}

/** The field a new key is recorded in, focused as it shows, its key's caps beside it once the text reads as one. */
export function KeyField(props: RecordingHandlers) {
	const { recording, onRecording, apple } = props;
	const { t } = useMessages(messages);
	const onKeyDownCapture = recordingKeyDown(props);
	const parsed = recording.text.trim() === "" ? undefined : parseKey(recording.text);
	return (
		<div data-key-field="" onKeyDownCapture={onKeyDownCapture}>
			<RowList>
				<InputRow
					autoFocus
					data={{ "data-key-input": "" }}
					description={t("editorRecordHint")}
					end={
						parsed?.kind === "key" ? (
							<KeyCaps apple={apple} className={styles.keyCaps} steps={parsed.steps} />
						) : undefined
					}
					label={t("editorNewKey")}
					onChange={(text) => onRecording({ text, first: undefined })}
					placeholder={t("editorPressKeys")}
					value={recording.text}
				/>
			</RowList>
		</div>
	);
}
