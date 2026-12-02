// The first values as a document-created script (HostBridge.FirstValues), kept current in one web view: WebView2 adds a
// script asynchronously, so one installer runs while the script in place is not the current values' for the trusted
// origin, and puts the latest values in place each round, skipping values a later change replaced meanwhile, and
// removes the script each add replaced before it adds the next, so a sustained resize leaves one script registered, not
// one per round. A failed run is decided by the load that waits for it, if any (PageModel); the next change, or the
// next wait, runs again. While signed out (signing in again) the script in place stays: it gives values only to the
// origin trusted before, and after the page's process ended WebView2 adds no script until a document loads, so the
// owner link of the same Pi loads with the script in place (PageModel.LoadAsync; measured: the window never showed the
// page again when the sign-in removed it). A sign-in to another origin replaces it.
namespace Pi.Core;

/// <summary>The first values' document-created script in one web view.</summary>
/// <param name="add">Adds a document-created script; its id.</param>
/// <param name="remove">Removes the document-created script with this id.</param>
public sealed class FirstValuesInstaller(Func<string, Task<string>> add, Action<string> remove)
{
	SafeAreas? areas;
	Uri? origin;
	/// <summary>The script in place: the values it gives, to which origin, and its id.</summary>
	(SafeAreas Areas, Uri Origin, string Id)? installed;
	/// <summary>The installer under way, or the last one.</summary>
	Task installing = Task.CompletedTask;
	/// <summary>
	/// The script the one in place replaced, while its removal is owed: one that failed is tried again by the next run,
	/// before it adds anything.
	/// </summary>
	string? replaced;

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
		// Idle with the current values in place: an earlier run's failure is no failure of these.
		return installing.IsCompleted && Done ? Task.CompletedTask : installing;
	}

	/// <summary>Whether the script in place gives values to documents on <paramref name="trusted"/>.</summary>
	public bool Serves(Uri trusted) => installed?.Origin == trusted;

	/// <summary>Whether the script in place has the current values and no removal is owed.</summary>
	bool Done => replaced is null && installed is { } now && now.Areas.Equals(areas) && now.Origin == origin;

	/// <summary>Starts the installer unless it runs, or nothing is to be installed.</summary>
	void Install()
	{
		if (!installing.IsCompleted || areas is null || origin is null || Done) return;
		installing = InstallAsync();
	}

	/// <summary>
	/// Removes the script replaced last and puts the latest values in place, round by round, until the script there
	/// has them. A removal that fails fails the run, and the script stays owed: never lost while still registered. An
	/// add that fails fails it too, unless a later change replaced its values meanwhile.
	/// </summary>
	async Task InstallAsync()
	{
		while (true)
		{
			if (replaced is { } before)
			{
				remove(before);
				replaced = null;
			}
			if (areas is not { } values || origin is not { } trusted || Done) return;
			string id;
			try
			{
				id = await add(HostBridge.FirstValues(values, trusted));
			}
			catch (Exception) when (Done || !values.Equals(areas) || trusted != origin)
			{
				// Values or an origin a later change replaced: an add no longer needed fails nothing; the next round puts
				// the current ones in place (or finds them there), and its own failure fails the run.
				continue;
			}
			replaced = installed?.Id;
			installed = (values, trusted, id);
		}
	}
}
