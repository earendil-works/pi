// A test's own thread for the work the code under test goes on with later (an await's continuation, `Task.Yield`):
// queued here, never on the thread pool, and run on the test's thread only when the test lets it, so a test knows when
// that work ran instead of guessing with a sleep. `Run` runs a test body and the queued work until the body is done,
// then what is still queued; `Drain` runs what is queued, so a test can check that nothing more happens. Both end with
// a failure 10 s after the test started, also when the work keeps queueing more.
using System.Diagnostics;

namespace Pi.Core.Tests;

/// <summary>The test's thread, as the synchronization context of the code it runs.</summary>
sealed class TestThread : SynchronizationContext
{
	readonly Queue<(SendOrPostCallback Callback, object? State)> queued = [];
	readonly SemaphoreSlim posted = new(0);
	/// <summary>When the test started: it fails 10 s later.</summary>
	readonly Stopwatch clock = Stopwatch.StartNew();
	static readonly TimeSpan Limit = TimeSpan.FromSeconds(10);

	/// <summary>
	/// Runs <paramref name="body"/> on this thread with the work it queues until it is done, then the work still
	/// queued; fails 10 s after it started.
	/// </summary>
	public static void Run(Func<TestThread, Task> body)
	{
		var before = Current;
		var thread = new TestThread();
		SetSynchronizationContext(thread);
		try
		{
			var done = body(thread);
			while (!done.IsCompleted)
			{
				// Work from other threads (a timer's) is posted here too: waited for, as long as the test has time left
				// (the next look fails once it has none).
				if (!thread.RunOne()) thread.posted.Wait(thread.Left());
			}
			done.GetAwaiter().GetResult();
			thread.Drain();
		}
		finally
		{
			SetSynchronizationContext(before);
		}
	}

	/// <summary>Runs <paramref name="body"/> on this thread with the work it queues.</summary>
	public static void Run(Action<TestThread> body) => Run(thread =>
	{
		body(thread);
		return Task.CompletedTask;
	});

	/// <summary>Runs the work queued now, and the work that queues, until none is left.</summary>
	public void Drain()
	{
		while (RunOne())
		{
		}
	}

	/// <summary>The time the test has left; throws once it has none.</summary>
	TimeSpan Left()
	{
		var left = Limit - clock.Elapsed;
		if (left <= TimeSpan.Zero) throw new TimeoutException($"the test was not done within {Limit.TotalSeconds} s");
		return left;
	}

	/// <summary>Runs one piece of queued work, if any, while the test has time left.</summary>
	bool RunOne()
	{
		Left();
		(SendOrPostCallback Callback, object? State) next;
		lock (queued)
		{
			if (!queued.TryDequeue(out next)) return false;
		}
		next.Callback(next.State);
		return true;
	}

	/// <inheritdoc/>
	public override void Post(SendOrPostCallback d, object? state)
	{
		lock (queued) queued.Enqueue((d, state));
		posted.Release();
	}

	/// <inheritdoc/>
	public override void Send(SendOrPostCallback d, object? state) =>
		throw new NotSupportedException("the code under test never waits for the test's thread");

	/// <inheritdoc/>
	public override SynchronizationContext CreateCopy() => this;
}
