using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * Picking a file to bring in, and where files the game writes out go. On a desktop: the system's
 * own file dialog, and a folder shown in the file manager. On an iPad: the game's documents folder,
 * which the Files app shows under On My iPad › Driftlings; a card lists what's there to bring in.
 * (`--files-list` shows the card on a desktop, for captures.)
 */
public static class FilePick
{
	/** The system's own file dialog is there to use (a desktop). */
	public static bool Native => OS.HasFeature("pc") && !Main.Args.ContainsKey("files-list");

	/** Where the game writes files out for the player (an island as a .level.json5). */
	public const string OutDir = "user://create/files";

	/** The folders a card looks in: the documents folder itself, what the game wrote out, and what other apps handed over. */
	static readonly string[] Folders = ["user://", OutDir, "user://Inbox"];

	/**
	 * Ask for a file ending in one of `exts` (".json", ".level.json5"); `kind` names them in the
	 * system's dialog. `picked` gets its full path.
	 */
	public static void Open(Node parent, string[] exts, string kind, Action<string> picked)
	{
		if (!Native)
		{
			List(parent, exts, picked);
			return;
		}
		var filter = string.Join(", ", Array.ConvertAll(exts, e => "*" + e)) + " ; " + kind;
		var d = new FileDialog { FileMode = FileDialog.FileModeEnum.OpenFile, Access = FileDialog.AccessEnum.Filesystem, UseNativeDialog = true, Filters = [filter] };
		parent.AddChild(d);
		d.FileSelected += path =>
		{
			d.QueueFree();
			picked(path);
		};
		d.Canceled += d.QueueFree;
		d.PopupCentered(new Vector2I(800, 600));
	}

	/** The documents folder's files to bring in, newest first, on a card. */
	static void List(Node parent, string[] exts, Action<string> picked)
	{
		var c = Card.Open(parent, Words.T("files.title"), 560, 21);
		c.Line(Words.T("files.where"), 15, UiKit.Ink2);
		var found = Find(exts);
		if (found.Count == 0) c.Line(Words.T("files.none"), 16, UiKit.InkStrong, "title", 600);
		var list = new VBoxContainer();
		list.AddThemeConstantOverride("separation", 6);
		c.Body.AddChild(list);
		foreach (var (path, shown) in found)
		{
			var b = c.Button(shown, "cream", "book", () => picked(ProjectSettings.GlobalizePath(path)), into: list);
			b.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
			b.ClipText = true;
			b.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
		}
		c.Button(Words.T("settings.back"), "stone", "back", () => { });
		c.OnKey(Key.Escape, () => { });
	}

	/** Files ending in one of `exts` in the folders a card looks in: their paths and how they're shown. */
	static List<(string path, string shown)> Find(string[] exts)
	{
		var found = new List<(string path, string shown, ulong at)>();
		foreach (var folder in Folders)
		{
			using var d = DirAccess.Open(folder);
			if (d == null) continue;
			foreach (var f in d.GetFiles())
			{
				if (!Array.Exists(exts, e => f.EndsWith(e, StringComparison.OrdinalIgnoreCase))) continue;
				// (The game's own saves sit in the documents folder too: not files to bring in.)
				if (folder == "user://" && f is "progress.json" or "settings.json" or "net.json") continue;
				var path = folder.EndsWith('/') ? folder + f : $"{folder}/{f}";
				found.Add((path, folder == "user://" ? f : $"{folder["user://".Length..]}/{f}", FileAccess.GetModifiedTime(path)));
			}
		}
		found.Sort((a, b) => b.at.CompareTo(a.at));
		return found.ConvertAll(x => (x.path, x.shown));
	}

	/** Tell the player where a file written out is: shown in the file manager, or (an iPad) where the Files app has it. */
	public static void Show(string userPath, Action<string> say)
	{
		var full = ProjectSettings.GlobalizePath(userPath);
		if (OS.HasFeature("pc"))
		{
			say(full);
			OS.ShellShowInFileManager(full);
		}
		else say(Words.T("files.savedIn", ("path", userPath.StartsWith("user://") ? userPath["user://".Length..] : userPath)));
	}
}
