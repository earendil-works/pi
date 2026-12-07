// The sign-in's calls into the page's process (its scripts through DevTools: PageScript) and that process's end. A
// DevTools call that waits on the page's process may outlive it (DevTools may hold it for a next document), and a
// sign-in's check or redemption starts no navigation while it waits for its script, so without this the step would wait
// for good: a call waiting when the process ends fails then, and one asked for while the process is gone fails at once,
// without being made, until a document commits that a navigation started since the end brought (a new process). A
// late commit of a navigation from before the end, which WebView2 may tell after the end, opens nothing, nor does a
// redirect, which WebView2 tells as a start with the navigation's own id (the model tells only new navigations). The
// model also asks it whether the page has a process (`Live`): a document such a late commit brought is none of the
// Pi's. PageModel holds one per web view and tells it the navigations it takes.
namespace Pi.Core;

/// <summary>The sign-in's calls into the page's process, failed by its end.</summary>
public sealed class RendererCalls
{
	/// <summary>
	/// Done once the page's process ended, until a document of a navigation since commits. Its waiters go on where the
	/// end is told (the model's thread), so a step it fails is heard there, in order.
	/// </summary>
	TaskCompletionSource ended = new();

	/// <summary>The navigations started since the process ended: one of their commits brings a new process.</summary>
	readonly HashSet<ulong> since = [];

	/// <summary>
	/// Whether the page has a process: none from its end until a document of a navigation since commits.
	/// </summary>
	public bool Live => !ended.Task.IsCompleted;

	/// <summary>
	/// What <paramref name="call"/> answers; throws when the page's process is gone (the call never made) or ends
	/// while it waits.
	/// </summary>
	public async Task<T> RunAsync<T>(Func<Task<T>> call)
	{
		var gone = ended.Task;
		if (gone.IsCompleted) throw new InvalidOperationException("the page's process is gone");
		var made = call();
		if (await Task.WhenAny(made, gone) != made) throw new InvalidOperationException("the page's process ended");
		return await made;
	}

	/// <summary>The page's process ended: every call waiting fails, none made until a new document commits.</summary>
	public void ProcessEnded()
	{
		ended.TrySetResult();
		since.Clear();
	}

	/// <summary>
	/// The navigation <paramref name="id"/> of the top-level document started (a new one, no redirect).
	/// </summary>
	public void NavigationStarted(ulong id)
	{
		if (ended.Task.IsCompleted) since.Add(id);
	}

	/// <summary>The navigation <paramref name="id"/> ended: its commit, if any, came before.</summary>
	public void NavigationEnded(ulong id) => since.Remove(id);

	/// <summary>
	/// The navigation <paramref name="id"/> committed a document: if it started since the process ended, the page has a
	/// process again.
	/// </summary>
	public void DocumentCommitted(ulong id)
	{
		if (!ended.Task.IsCompleted || !since.Contains(id)) return;
		ended = new TaskCompletionSource();
		since.Clear();
	}
}
