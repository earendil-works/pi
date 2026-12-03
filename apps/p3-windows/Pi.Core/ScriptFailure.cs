// How the window hears that a script it sent into the page failed: on a later turn of the thread that sent it, also
// when the script failed before its call returned (WebView2 may refuse at once, or return a task already failed). The
// window's model relies on it: it is never told of a failure in the middle of the event that sent the script, so it
// needs no check after a send for what the failure may have changed (PageModel, `IPageView.SendHello`). A failure is
// heard only while it still counts on that turn (a pointer a newer one replaced meanwhile fails no one).
namespace Pi.Core;

/// <summary>A script's failure, heard on a later turn.</summary>
public static class ScriptFailure
{
	/// <summary>
	/// Calls <paramref name="failed"/> with <paramref name="sent"/>'s failure, if it fails and still
	/// <paramref name="counts"/> then (a pointer a newer one replaced meanwhile fails no one: WebViewBridge), on a later
	/// turn of the calling thread's synchronization context: never inside this call.
	/// </summary>
	public static async Task ObserveAsync(Task sent, Func<bool> counts, Action<Exception> failed)
	{
		try
		{
			await sent.ConfigureAwait(
				ConfigureAwaitOptions.ContinueOnCapturedContext | ConfigureAwaitOptions.ForceYielding);
		}
		catch (Exception error) when (counts())
		{
			failed(error);
		}
		catch (Exception)
		{
			// No one's failure.
		}
	}
}
