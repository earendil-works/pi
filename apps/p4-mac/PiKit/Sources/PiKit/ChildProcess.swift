// A program the app runs to its end within a deadline: the start's steps (the copy's Node, `p4 start`), the login
// shell that gives the Pi's environment, and the move's `ditto`. Its output is read as it comes (a pipe never fills),
// at most `ChildProcess.outputLimit` per stream; what is read once the program exited is kept, and a descendant that
// still holds the program's output (a daemon a shell's profile starts) delays the result by a short grace at most.
// Past the deadline the program gets SIGTERM, and SIGKILL a moment later.
import Darwin
import Foundation

/// How a program ended, and what it wrote.
struct ChildOutcome: Sendable {
	/// How it ended.
	let end: ChildEnd
	/// Its standard output, if asked for (`run(… keepOutput: true)`), else empty.
	let output: Data
	/// Its standard error.
	let errors: Data

	/// Its last line on standard error that is not empty, if any.
	var lastErrorLine: String? {
		String(decoding: errors, as: UTF8.self).split(whereSeparator: \.isNewline)
			.map { $0.trimmingCharacters(in: .whitespaces) }.last { !$0.isEmpty }
	}
}

/// How a program ended.
enum ChildEnd: Equatable, Sendable {
	/// It exited with this status.
	case exited(Int32)
	/// A signal ended it.
	case signalled(Int32)
	/// It ran past its deadline and was ended.
	case timedOut
}

enum ChildProcess {
	/// The most of each stream kept: what the app reads is a line or an environment.
	static let outputLimit = 1 << 20

	/// How long the output is still read after the program exited, for what it wrote just before.
	static let grace = Duration.milliseconds(500)

	/// Runs `executable` with `arguments` to its end, at most `deadline`: in `environment` (the app's own when nil), in
	/// `directory`, with no input; its standard output read only if `keepOutput`, else to `/dev/null`. Throws when it
	/// cannot start.
	static func run(
		_ executable: URL, _ arguments: [String], environment: [String: String]? = nil, directory: URL? = nil,
		keepOutput: Bool = false, deadline: Duration
	) async throws -> ChildOutcome {
		let process = Process()
		process.executableURL = executable
		process.arguments = arguments
		if let environment { process.environment = environment }
		if let directory { process.currentDirectoryURL = directory }
		process.standardInput = FileHandle.nullDevice
		let output = keepOutput ? Collected() : nil
		let errors = Collected()
		process.standardOutput = output?.pipe ?? FileHandle.nullDevice
		process.standardError = errors.pipe
		let exited = Latch<ChildEnd>()
		process.terminationHandler = { exited.set(end(of: $0)) }
		try process.run()
		let pid = process.processIdentifier
		var end = await exited.value(within: deadline)
		if end == nil {
			// Ended by force: SIGTERM, then SIGKILL; the outcome is the deadline's either way.
			kill(pid, SIGTERM)
			if await exited.value(within: .seconds(2)) == nil { kill(pid, SIGKILL) }
			_ = await exited.value(within: nil)
			end = .timedOut
		}
		return ChildOutcome(
			end: end ?? .timedOut, output: await output?.taken(within: grace) ?? Data(),
			errors: await errors.taken(within: grace))
	}

	/// How `process`, terminated, ended.
	private static func end(of process: Process) -> ChildEnd {
		switch process.terminationReason {
		case .exit: .exited(process.terminationStatus)
		case .uncaughtSignal: .signalled(process.terminationStatus)
		@unknown default: .exited(process.terminationStatus)
		}
	}
}

/// A pipe's data as it comes, at most `ChildProcess.outputLimit`.
private final class Collected: @unchecked Sendable {
	let pipe = Pipe()
	private let lock = NSLock()
	private var data = Data()
	private let closed = Latch<Void>()

	init() {
		pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
			let piece = handle.availableData
			self?.append(piece)
		}
	}

	private func append(_ piece: Data) {
		guard !piece.isEmpty else {
			pipe.fileHandleForReading.readabilityHandler = nil
			closed.set(())
			return
		}
		lock.lock()
		if data.count < ChildProcess.outputLimit { data.append(piece.prefix(ChildProcess.outputLimit - data.count)) }
		lock.unlock()
	}

	/// What was read, once the pipe closed or after `grace`, whichever comes first; nothing is read after it.
	func taken(within grace: Duration) async -> Data {
		_ = await closed.value(within: grace)
		pipe.fileHandleForReading.readabilityHandler = nil
		return lock.withLock { data }
	}
}

/// A value set once, which waiters get as it comes.
final class Latch<Value: Sendable>: @unchecked Sendable {
	private let lock = NSLock()
	private var stored: Value?
	private var waiters: [UUID: CheckedContinuation<Value?, Never>] = [:]
	/// Waits given up before they registered.
	private var gaveUp: Set<UUID> = []

	/// Sets the value, once: a later one is dropped.
	func set(_ value: Value) {
		lock.lock()
		guard stored == nil else {
			lock.unlock()
			return
		}
		stored = value
		let waiting = waiters.values
		waiters = [:]
		lock.unlock()
		for waiter in waiting { waiter.resume(returning: value) }
	}

	/// The value once it is set, or nil after `limit` (no limit: no time limit) or when the task is cancelled.
	func value(within limit: Duration?) async -> Value? {
		guard let limit else { return await value() }
		return await withTaskGroup(of: Value?.self) { group in
			group.addTask { await self.value() }
			group.addTask {
				try? await Task.sleep(for: limit)
				return nil
			}
			let first = await group.next() ?? nil
			group.cancelAll()
			return first
		}
	}

	/// The value once it is set, or nil when the task is cancelled.
	private func value() async -> Value? {
		let id = UUID()
		return await withTaskCancellationHandler {
			await withCheckedContinuation { continuation in
				lock.lock()
				if let stored {
					lock.unlock()
					continuation.resume(returning: stored)
				} else if gaveUp.remove(id) != nil {
					lock.unlock()
					continuation.resume(returning: nil)
				} else {
					waiters[id] = continuation
					lock.unlock()
				}
			}
		} onCancel: {
			lock.lock()
			let waiter = waiters.removeValue(forKey: id)
			if waiter == nil, stored == nil { gaveUp.insert(id) }
			lock.unlock()
			waiter?.resume(returning: nil)
		}
	}
}
