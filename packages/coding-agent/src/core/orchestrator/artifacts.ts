/**
 * Content-addressed storage for orchestrator artifacts: command output,
 * contract responses, diffs, and evidence records.
 *
 * State entries reference artifacts by id; the full content stays on disk so
 * the orchestrator context only carries ids and summaries.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtifactId } from "./types.ts";

const ARTIFACT_ID = /^sha256-[0-9a-f]{64}$/;

/**
 * One directory of content-addressed files. Writing the same bytes twice
 * reuses the same id and does not rewrite the file.
 */
export class ArtifactStore {
	readonly dir: string;

	private constructor(dir: string) {
		this.dir = dir;
	}

	/** Open or create the artifact directory. */
	static open(dir: string): ArtifactStore {
		mkdirSync(dir, { recursive: true });
		return new ArtifactStore(dir);
	}

	/** Store UTF-8 text or bytes and return its id. */
	put(content: string | Uint8Array): ArtifactId {
		const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content);
		const id = `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
		const path = this.path(id);
		if (!existsSync(path)) writeFileSync(path, bytes);
		return id;
	}

	/** Store a JSON value and return its id. */
	putJson(value: unknown): ArtifactId {
		return this.put(JSON.stringify(value));
	}

	/** Read an artifact as UTF-8 text. Throws when the id is unknown. */
	get(id: ArtifactId): string {
		return readFileSync(this.path(id), "utf8");
	}

	/** The file path of an artifact id. Ids come from stored state, so validate them. */
	path(id: ArtifactId): string {
		if (!ARTIFACT_ID.test(id)) throw new Error(`invalid artifact id: ${id}`);
		return join(this.dir, id);
	}
}
