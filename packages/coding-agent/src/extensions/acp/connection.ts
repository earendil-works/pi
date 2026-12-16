/** One ACPv2 connection per live Pi/agent conversation. The SDK owns RPC framing and correlation. */
import { spawn } from "node:child_process";
import { Readable, Writable } from "node:stream";
import {
	type ActiveSession,
	type ClientConnection,
	client,
	type IdleStateUpdate,
	ndJsonStream,
	PROTOCOL_VERSION,
	SessionUpdate,
	StateUpdate,
} from "@agentclientprotocol/sdk/experimental/v2";
import { VERSION } from "../../config.ts";

export interface Launch {
	command: string;
	args: string[];
	cwd: string;
}

export class AcpConnection {
	private readonly connection: ClientConnection;
	private readonly child;
	private readonly cwd: string;
	private session?: ActiveSession;

	constructor(launch: Launch) {
		const child = spawn(launch.command, launch.args, { stdio: ["pipe", "pipe", "inherit"] });
		this.child = child;
		this.cwd = launch.cwd;
		const app = client({ name: "pi" }).onRequest("session/request_permission", () => ({
			outcome: { outcome: "cancelled" },
		}));
		// Node's web stream declarations differ from the DOM's BYOB signatures. With
		// no encoding set, stdout emits Buffer (Uint8Array) chunks.
		const input = Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>;
		this.connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), input));
		child.on("error", (error) => this.connection.close(error));
		child.stdin.on("error", (error) => this.connection.close(error));
	}

	private async start(signal?: AbortSignal): Promise<ActiveSession> {
		const { agent } = this.connection;
		const deadline = AbortSignal.timeout(30_000);
		const options = {
			cancellationSignal: signal ? AbortSignal.any([signal, deadline]) : deadline,
			stopWaitingOnCancel: true,
		};
		const result = await agent.request(
			"initialize",
			{
				protocolVersion: PROTOCOL_VERSION,
				info: { name: "pi", version: VERSION },
				capabilities: {},
			},
			options,
		);
		if (result.protocolVersion !== PROTOCOL_VERSION) throw new Error("The peer does not support ACPv2");
		return agent.buildSession(this.cwd).start(options);
	}

	async prompt(text: string, update: (event: SessionUpdate) => void, signal?: AbortSignal): Promise<IdleStateUpdate> {
		signal?.throwIfAborted();
		this.session ??= await this.start(signal);
		const session = this.session;
		signal?.throwIfAborted();
		let cancelDeadline: NodeJS.Timeout | undefined;
		const cancel = () => {
			// Even after insertion, cancellation is a notification, not a prompt RPC abort.
			void this.connection.agent
				.notify("session/cancel", { sessionId: session.sessionId })
				.catch(() => this.close());
			cancelDeadline = setTimeout(() => this.close(), 1500);
		};
		signal?.addEventListener("abort", cancel, { once: true });
		try {
			// The reply acknowledges insertion only. The SDK queues updates even when the
			// echo or the final idle transition arrives before the reply.
			const { messageId } = await session.prompt(text);
			let inserted = false;
			let active = false;
			for (;;) {
				const { update: event } = await session.nextUpdate();
				if (SessionUpdate.isUserMessage(event) || SessionUpdate.isUserMessageChunk(event)) {
					if (event.messageId === messageId) inserted = true;
					continue;
				}
				// Running can precede insertion. A repeated idle snapshot may include
				// the previous turn's stop reason, even after this turn's user echo.
				if (SessionUpdate.isStateUpdate(event)) {
					if (StateUpdate.isIdle(event)) {
						if (inserted && active) return event;
						active = false;
					} else if (StateUpdate.isRunning(event) || StateUpdate.isRequiresAction(event)) {
						active = true;
					}
				}
				if (inserted) update(event);
			}
		} finally {
			clearTimeout(cancelDeadline);
			signal?.removeEventListener("abort", cancel);
		}
	}

	close(): void {
		this.session?.dispose();
		this.connection.close();
		if (this.child.killed || this.child.exitCode !== null || !this.child.pid) return;
		this.child.kill();
		const timeout = setTimeout(() => this.child.kill("SIGKILL"), 1500);
		timeout.unref();
		this.child.once("exit", () => clearTimeout(timeout));
	}
}
