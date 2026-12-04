// The rule for work started and never awaited (a sign-in, a load, a web view's start, a replacement, a script's
// observer): it runs to its end, and a failure goes to whoever started it, which ends the app (the window's model
// through its view, `PageModel.End`; the app through `App.End`), rather than leaving a covered window that says
// nothing. Never rethrown: a failure an `async void` rethrows on WinUI's dispatcher ends the process as a stowed
// exception (0xc000027b in CoreMessagingXP.dll) without the app's log line (measured).
namespace Pi.Core;

/// <summary>Work started and never awaited.</summary>
public static class Unawaited
{
	/// <summary>Runs <paramref name="task"/> to its end; a failure goes to <paramref name="failed"/>.</summary>
	public static async void Run(Task task, Action<Exception> failed)
	{
		try
		{
			await task;
		}
		catch (Exception error)
		{
			failed(error);
		}
	}
}
