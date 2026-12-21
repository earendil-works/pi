// The person's data folder of an installed variant (`%LocalAppData%\<its package's Name>`), moved aside while a test
// needs a PC where the variant never ran, and put back. It waits under one name per suite (`<data>.<suite>`), so a run
// killed meanwhile leaves it where the next run of the suite puts it back from. A data folder found in its place is
// never deleted: it is kept under a name of its own, said in the test's output.
namespace Pi.UITests;

/// <summary>
/// The data folder of the package <paramref name="name"/>, moved aside by the suite <paramref name="suite"/>.
/// </summary>
sealed class DataAside(string name, string suite)
{
	/// <summary>The data folder: <c>%LocalAppData%\&lt;name&gt;</c>.</summary>
	public string Data { get; } =
		Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), name);

	/// <summary>Where the person's data folder waits.</summary>
	string Aside => $"{Data}.{suite}";

	/// <summary>Moves the person's data folder aside, if there is one.</summary>
	public void MoveAside()
	{
		if (Directory.Exists(Data)) Directory.Move(Data, Aside);
	}

	/// <summary>
	/// Puts the person's data folder back, if it waits aside; a data folder in its place (the test's, which WebView2
	/// still held or a killed run left, or one the app made since) is kept as <c>&lt;aside&gt;-&lt;time&gt;</c>.
	/// </summary>
	public void PutBack()
	{
		if (!Directory.Exists(Aside)) return;
		if (Directory.Exists(Data))
		{
			var kept = $"{Aside}-{DateTime.UtcNow:yyyyMMddHHmmss}";
			Directory.Move(Data, kept);
			Console.WriteLine($"{Data} was in the way of the person's data folder: kept as {kept}");
		}
		Directory.Move(Aside, Data);
	}
}
