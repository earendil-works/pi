// The application: one window showing the Pi (PiWindow.xaml.cs). A failure nobody handles ends the app (`End`, Run.cs):
// its one line goes to `crash.log` in the app's data folder first, so a crash leaves a trace; one WinUI raises as
// unhandled is logged the same way before WinUI ends the app.
using Microsoft.UI.Xaml;
using Pi.Core;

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
	/// Ends the app at once with <paramref name="error"/>: its line in the crash log, then the process ends (Windows
	/// Error Reporting records it), never thrown into whatever called (a WebView2 event handler takes a throw as an
	/// error code and goes on).
	/// </summary>
	public static void End(Exception error)
	{
		try
		{
			Log(error);
		}
		finally
		{
			// Also when the log cannot be written (Opus, the Polish re-review).
			Environment.FailFast($"Pi ended: {error.GetType().FullName} 0x{error.HResult:X8}");
		}
	}

	/// <summary>
	/// Appends one line on <paramref name="error"/> to the crash log: when, its type, its HRESULT and where it was
	/// thrown; not its message, which may quote an address the app loaded (an owner link signs a browser in), unless it
	/// is one of the app's own reasons (AppEndException).
	/// </summary>
	static void Log(Exception error)
	{
		var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), DataName);
		Directory.CreateDirectory(folder);
		// The app's own reasons in words (AppEndException); anything else by where it was thrown.
		string where = error is AppEndException ? error.Message : error.StackTrace?.Split('\n')[0].Trim() ?? "no stack";
		var line = $"{DateTimeOffset.Now:O} {error.GetType().FullName} 0x{error.HResult:X8} {where}";
		File.AppendAllText(Path.Combine(folder, "crash.log"), line + Environment.NewLine);
	}
}
