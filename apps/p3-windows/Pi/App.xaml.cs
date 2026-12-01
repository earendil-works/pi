// The application: one window showing the Pi (PiWindow.xaml.cs). A failure nobody handles ends the app (Run in
// Pi.Core): its one line goes to `crash.log` in the app's data folder first, so a crash leaves a trace.
using Microsoft.UI.Xaml;

namespace Pi;

/// <summary>The application.</summary>
public partial class App : Application
{
	/// <summary>
	/// The app's name for its data under <c>%LocalAppData%</c>: a development build never shares an installed app's
	/// (<c>Earendil.Pi</c>, which the release build takes with the installer, ERNDL-732).
	/// </summary>
	public const string DataName = "Earendil.Pi.Dev";

	PiWindow? window;

	/// <summary>The application, its resources loaded.</summary>
	public App()
	{
		InitializeComponent();
		UnhandledException += (_, args) => Log(args.Exception);
	}

	/// <inheritdoc/>
	protected override void OnLaunched(LaunchActivatedEventArgs args)
	{
		window = new PiWindow();
		window.Activate();
	}

	/// <summary>
	/// Appends one line on <paramref name="error"/> to the crash log: when, its type, its HRESULT and where it was
	/// thrown; not its message, which may quote an address the app loaded (an owner link signs a browser in).
	/// </summary>
	static void Log(Exception error)
	{
		var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), DataName);
		Directory.CreateDirectory(folder);
		string where = error.StackTrace?.Split('\n')[0].Trim() ?? "no stack";
		var line = $"{DateTimeOffset.Now:O} {error.GetType().FullName} 0x{error.HResult:X8} {where}";
		File.AppendAllText(Path.Combine(folder, "crash.log"), line + Environment.NewLine);
	}
}
