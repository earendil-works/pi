// Uploads into a folder of the Files pane: an Upload button (the device's file picker) and a drop on the folder, each
// file a row with its name and Cancel from its selection on. First its name is checked in the folder (its last
// component not followed): confirmed absent, it is sent at once; there already (a link too), it asks first (Replace or
// Cancel); a failed check shows the failure. Then it goes to the address `Files.upload` answers, sent with
// `XMLHttpRequest` (its upload progress, its abort). Each upload has its own abort from its selection on: Cancel at any
// step ends it, and every step after an await checks it, so a cancelled upload never lands. A landing tells the folder
// to read itself again; a refusal stays on its row until dismissed.

import { Button, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useRef, useState } from "react";
import type { Files } from "./contract.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";

/** One file's upload as its row shows it. */
type Upload = {
	readonly id: number;
	readonly name: string;
	readonly state:
		| { readonly kind: "checking" }
		| { readonly kind: "asking" }
		| { readonly kind: "sending"; readonly sent: number; readonly total: number }
		| { readonly kind: "failed"; readonly error: string };
};

/** One upload under way: its file and its abort (Cancel). */
type Job = { readonly file: File; readonly cancelled: AbortController };

/**
 * Folder `folder`'s uploads around its listing (`children`, the drop target): the Upload button, a row per file, and
 * `onLanded` after each landing.
 */
export function Uploads({
	files,
	folder,
	onLanded,
	children,
}: {
	readonly files: Reference<typeof Files>;
	readonly folder: string;
	readonly onLanded: () => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [uploads, setUploads] = useState<readonly Upload[]>([]);
	const picker = useRef<HTMLInputElement>(null);
	// The uploads under way, by id: what Replace sends and Cancel aborts.
	const jobs = useRef(new Map<number, Job>());
	const next = useRef(0);
	const update = useCallback((id: number, state: Upload["state"] | undefined) => {
		if (state === undefined || state.kind === "failed") jobs.current.delete(id);
		setUploads((shown) =>
			state === undefined
				? shown.filter((upload) => upload.id !== id)
				: shown.map((upload) => (upload.id === id ? { ...upload, state } : upload)),
		);
	}, []);
	const send = useCallback(
		async (id: number, { file, cancelled }: Job) => {
			const { signal } = cancelled;
			update(id, { kind: "sending", sent: 0, total: file.size });
			try {
				const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
				const { url } = await files.upload({ folder, name: file.name }, ctx);
				if (signal.aborted) return;
				const progress = (done: number) => update(id, { kind: "sending", sent: done, total: file.size });
				const status = await sent(url, file, progress, signal);
				if (status === "aborted") return;
				if (status !== 200)
					return update(id, { kind: "failed", error: t(status === 403 ? "uploadRefused" : "uploadFailed") });
				update(id, undefined);
				onLanded();
			} catch (error) {
				if (!signal.aborted) update(id, { kind: "failed", error: errorText(error) });
			}
		},
		[files, folder, update, onLanded, t, errorText],
	);
	const check = useCallback(
		async (id: number, job: Job) => {
			const { signal } = job.cancelled;
			try {
				const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
				const found = await files.entry({ folder, name: job.file.name }, ctx);
				if (signal.aborted) return;
				// Only a confirmed absence sends without asking.
				if (found.kind === "absent") await send(id, job);
				else update(id, { kind: "asking" });
			} catch (error) {
				if (!signal.aborted) update(id, { kind: "failed", error: errorText(error) });
			}
		},
		[files, folder, send, update, errorText],
	);
	const start = useCallback(
		(picked: readonly File[]) => {
			for (const file of picked) {
				const id = next.current++;
				const job = { file, cancelled: new AbortController() };
				jobs.current.set(id, job);
				setUploads((shown) => [...shown, { id, name: file.name, state: { kind: "checking" } }]);
				void check(id, job);
			}
		},
		[check],
	);
	const replace = (id: number) => {
		const job = jobs.current.get(id);
		if (job !== undefined && !job.cancelled.signal.aborted) void send(id, job);
	};
	const cancel = (id: number) => {
		jobs.current.get(id)?.cancelled.abort();
		update(id, undefined);
	};
	return (
		<section
			aria-label={t("folder")}
			className={styles.drop}
			data-files-drop=""
			onDragOver={(event) => event.preventDefault()}
			onDrop={(event) => {
				event.preventDefault();
				start([...event.dataTransfer.files]);
			}}
		>
			<div className={styles.fileBar}>
				<Button
					data-files-upload=""
					density="compact"
					hierarchy="secondary"
					onClick={() => picker.current?.click()}
				>
					{t("upload")}
				</Button>
				<input
					className={styles.picker}
					data-files-picker=""
					multiple
					onChange={(event) => {
						start([...(event.target.files ?? [])]);
						event.target.value = "";
					}}
					ref={picker}
					type="file"
				/>
			</div>
			{uploads.length > 0 && (
				<ul className={styles.rows} data-files-uploads="">
					{uploads.map((upload) => (
						<UploadRow key={upload.id} onCancel={cancel} onReplace={replace} upload={upload} />
					))}
				</ul>
			)}
			{children}
		</section>
	);
}

/** One upload: its name and progress, or its question, or its failure; and Cancel. */
function UploadRow({
	upload,
	onReplace,
	onCancel,
}: {
	readonly upload: Upload;
	readonly onReplace: (id: number) => void;
	readonly onCancel: (id: number) => void;
}) {
	const { t } = useMessages(messages);
	const { id, name, state } = upload;
	return (
		<li className={styles.upload} data-files-upload-row={name} data-files-upload-state={state.kind}>
			<Text className={styles.name}>
				{state.kind === "asking"
					? t("replace", name)
					: state.kind === "sending"
						? t("uploading", name, state.total === 0 ? 100 : Math.floor((state.sent / state.total) * 100))
						: name}
			</Text>
			{state.kind === "failed" && (
				<Text className={styles.error} role="alert">
					{state.error}
				</Text>
			)}
			{state.kind === "asking" && (
				<Button data-files-replace="" density="compact" hierarchy="secondary" onClick={() => onReplace(id)}>
					{t("replaceYes")}
				</Button>
			)}
			<Button data-files-cancel="" density="compact" hierarchy="tertiary" onClick={() => onCancel(id)}>
				{t(state.kind === "failed" ? "dismiss" : "cancel")}
			</Button>
		</li>
	);
}

/**
 * Sends `file` to `url` (`PUT`), reporting the bytes sent (`progress`), until `cancelled` aborts it (also before it is
 * sent); its status, or `aborted`. A network failure answers 0.
 */
function sent(
	url: string,
	file: File,
	progress: (sent: number) => void,
	cancelled: AbortSignal,
): Promise<number | "aborted"> {
	return new Promise((resolve) => {
		if (cancelled.aborted) return resolve("aborted");
		const request = new XMLHttpRequest();
		request.upload.onprogress = (event) => progress(event.loaded);
		request.onload = () => resolve(request.status);
		request.onerror = () => resolve(0);
		request.onabort = () => resolve("aborted");
		cancelled.addEventListener("abort", () => request.abort(), { once: true });
		request.open("PUT", url);
		request.send(file);
	});
}
