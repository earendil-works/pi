// A test's own thread for the work the code under test goes on with later (an await's continuation, `Task.Yield`):
// queued here, never on the thread pool, and run on the test's thread only when the test lets it, so a test knows when
// that work ran instead of guessing with a sleep. `Run` runs a test body and the queued work until the body is done;
// `Drain` runs what is queued now, so a test can check that nothing more happens.
namespace Pi.Core.Tests;

/// <summary>The test's thread, as the synchronization context of the code it runs.</summary>
sealed class TestThread : SynchronizationContext
{
	readonly Queue<(SendOrPostCallback Callback, object? State)> queued = [];
	readonly SemaphoreSlim posted = new(0);

	/// <summary>
	/// Runs <paramref name="body"/> on this thread with the work it queues, until it is done; fails after 10 s.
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
				// Work from other threads (a timer's) is posted here too: waited for.
				if (!thread.RunOne() && !thread.posted.Wait(TimeSpan.FromSeconds(10)))
					throw new TimeoutException("the test was not done within 10 s");
			}
			done.GetAwaiter().GetResult();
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

	bool RunOne()
	{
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
