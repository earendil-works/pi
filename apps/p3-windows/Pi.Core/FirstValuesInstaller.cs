// The first values as a document-created script (HostBridge.FirstValues), kept current in one web view: WebView2 adds
// a script asynchronously, so one installer runs while the script in place is not the current values' for the trusted
// origin, and puts the latest values in place each round, skipping values a later change replaced meanwhile (Astra,
// review round 1: every change chained an install). While signed out (signing in again) the script in place stays: it
// gives values only to the origin trusted before, and after the page's process ended WebView2 adds no script until a
// document loads, so the owner link of the same Pi loads with the script in place (PageModel.LoadAsync; measured: the
// window never showed the page again when the sign-in removed it). A sign-in to another origin replaces it.
namespace Pi.Core;

/// <summary>The first values' document-created script in one web view.</summary>
/// <param name="add">Adds a document-created script; its id.</param>
/// <param name="remove">Removes the document-created script with this id.</param>
/// <param name="observe">Observes each installer run (its failure is the web view's).</param>
public sealed class FirstValuesInstaller(Func<string, Task<string>> add, Action<string> remove, Action<Task> observe)
{
	SafeAreas? areas;
	Uri? origin;
	/// <summary>The script in place: the values it gives, to which origin, and its id.</summary>
	(SafeAreas Areas, Uri Origin, string Id)? installed;
	/// <summary>The installer under way, or the last one.</summary>
	Task installing = Task.CompletedTask;
	/// <summary>Scripts replaced whose removal is still owed: one that failed is tried again by the next run.</summary>
	readonly List<string> replaced = [];

	/// <summary>The values documents that start from now on get.</summary>
	public void Update(SafeAreas next)
	{
		areas = next;
		Install();
	}

	/// <summary>
	/// The origin whose documents get the values; none while signed out (nothing is installed then; the script in place
	/// stays).
	/// </summary>
	public void Trust(Uri? trusted)
	{
		origin = trusted;
		Install();
	}

	/// <summary>
	/// Done once the script in place gives the current values to the trusted origin (at once while either is unknown);
	/// fails as the installer did.
	/// </summary>
	public Task InstalledAsync()
	{
		if (areas is null || origin is null) return Task.CompletedTask;
		Install();
		// Idle with the current values in place: an earlier run's failure is no failure of these (Astra, the Polish
		// re-review).
		return installing.IsCompleted && UpToDate && replaced.Count == 0 ? Task.CompletedTask : installing;
	}

	/// <summary>Whether the script in place gives values to documents on <paramref name="trusted"/>.</summary>
	public bool Serves(Uri trusted) => installed?.Origin == trusted;

	bool UpToDate => installed is { } now && now.Areas.Equals(areas) && now.Origin == origin;

	/// <summary>Starts the installer unless it runs, or nothing is to be installed.</summary>
	void Install()
	{
		if (!installing.IsCompleted || areas is null || origin is null || (UpToDate && replaced.Count == 0)) return;
		installing = InstallAsync();
		observe(installing);
	}

	/// <summary>
	/// Puts the latest values in place until the script there has them, then removes the scripts it replaced. A removal
	/// that fails fails the run, and the script stays owed: never lost while still registered.
	/// </summary>
	async Task InstallAsync()
	{
		while (areas is { } values && origin is { } trusted && !UpToDate)
		{
			var id = await add(HostBridge.FirstValues(values, trusted));
			if (installed is { } before) replaced.Add(before.Id);
			installed = (values, trusted, id);
		}
		while (replaced.Count > 0)
		{
			remove(replaced[0]);
			replaced.RemoveAt(0);
		}
	}
}
