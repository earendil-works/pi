// A clock whose timers go off only when a test fires them (`Fire`), for the model's waits (PageTimes): a test says
// which wait ends, and when, instead of racing a short real one. Its timers are told apart by how long they were set
// for.
namespace Pi.Core.Tests;

/// <summary>A clock whose timers go off when the test fires them.</summary>
sealed class TestClock : TimeProvider
{
	readonly List<Timer> pending = [];

	/// <summary>How many timers set for <paramref name="due"/> wait.</summary>
	public int Waiting(TimeSpan due) => pending.Count(timer => timer.Due == due);

	/// <summary>
	/// The oldest timer set for <paramref name="due"/> goes off (its callback runs now: the model's continuation is
	/// queued on the test's thread); fails when none waits.
	/// </summary>
	public void Fire(TimeSpan due)
	{
		var timer = pending.FirstOrDefault(timer => timer.Due == due)
			?? throw new AssertFailedException($"no timer of {due} waits");
		pending.Remove(timer);
		timer.Callback(timer.State);
	}

	/// <inheritdoc/>
	public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
	{
		var timer = new Timer(this, callback, state, dueTime);
		pending.Add(timer);
		return timer;
	}

	/// <summary>A timer of this clock: forgotten once changed or disposed (a cancelled wait).</summary>
	sealed class Timer(TestClock clock, TimerCallback callback, object? state, TimeSpan due) : ITimer
	{
		public TimeSpan Due => due;

		public TimerCallback Callback => callback;

		public object? State => state;

		public bool Change(TimeSpan dueTime, TimeSpan period)
		{
			clock.pending.Remove(this);
			return true;
		}

		public void Dispose() => clock.pending.Remove(this);

		public ValueTask DisposeAsync()
		{
			Dispose();
			return ValueTask.CompletedTask;
		}
	}
}
