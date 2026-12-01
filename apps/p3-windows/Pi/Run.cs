// The app's rule for work it starts and nobody awaits (a web view's start, a replacement): a failure ends the app, one
// line logged first (App.End), rather than leaving a covered window that says nothing. Not through WinUI's unhandled
// exception: a failure an `async void` rethrows on the UI thread's dispatcher ends the process as a stowed exception
// (0xc000027b in CoreMessagingXP.dll) without raising it, so nothing was logged (measured, Opus's Polish re-review).
namespace Pi;

/// <summary>Work the app starts and nobody awaits.</summary>
static class Run
{
	/// <summary>Runs <paramref name="task"/> to its end; a failure ends the app (<see cref="App.End"/>).</summary>
	public static async void Unawaited(Task task)
	{
		try
		{
			await task;
		}
		catch (Exception error)
		{
			App.End(error);
		}
	}
}
