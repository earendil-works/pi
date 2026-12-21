// How the window hears how a script it sent into the page ended (it ran, or it failed): on a later turn of the thread
// that sent it, also when the script failed before its call returned (WebView2 may refuse at once, or return a task
// already failed). The window's model relies on it: it is never told of a failure in the middle of the event that sent
// the script, so it needs no check after a send for what the failure may have changed (PageModel,
// `IPageView.SendHello`). A script is heard of either way: the model reads a `hello` that ran too (`Delivered`).
namespace Pi.Core;

/// <summary>A script's end, heard on a later turn.</summary>
public static class ScriptEnd
{
	/// <summary>
	/// Calls <paramref name="ran"/> if <paramref name="sent"/> ran, <paramref name="failed"/> if it failed, on a later
	/// turn of the calling thread's synchronization context: never inside this call.
	/// </summary>
	public static async Task ObserveAsync(Task sent, Action ran, Action failed)
	{
		try
		{
			await sent.ConfigureAwait(
				ConfigureAwaitOptions.ContinueOnCapturedContext | ConfigureAwaitOptions.ForceYielding);
		}
		catch (Exception)
		{
			failed();
			return;
		}
		ran();
	}
}
