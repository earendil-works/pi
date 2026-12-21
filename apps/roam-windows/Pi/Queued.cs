// The app's rule for work it queues on a window's dispatcher (a measure after the text scale changed, a web view's
// replacement, F11's toggle): it runs on a later turn, and a failure ends the app with its line logged (App.End). Left
// to WinUI, a failure thrown from a queued callback ends the process as a stowed exception (0xc000027b in
// CoreMessagingXP.dll) without that line, as an `async void`'s rethrow does (Unawaited in Pi.Core, measured).
using Microsoft.UI.Dispatching;

namespace Pi;

/// <summary>Work queued on a dispatcher.</summary>
static class Queued
{
	/// <summary>Runs <paramref name="work"/> on <paramref name="queue"/>'s next turn; a failure ends the app.</summary>
	public static void Run(DispatcherQueue queue, Action work) => queue.TryEnqueue(() =>
	{
		try
		{
			work();
		}
		catch (Exception error)
		{
			App.End(error);
		}
	});
}
