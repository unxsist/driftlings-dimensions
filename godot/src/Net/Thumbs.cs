using System.Collections.Generic;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.Net;

/**
 * Islands' pictures (`/api/thumbs/<key>`, WebP or PNG): fetched and decoded off the main thread,
 * kept for the rest of the run (the most recent few dozen), released as the game quits.
 */
public static class Thumbs
{
	const int Keep = 64;
	static readonly Dictionary<string, Task<Texture2D?>> Made = [];
	static readonly Queue<string> Order = new();

	/** An island's picture, or null if it has none (or it won't come). */
	public static Task<Texture2D?> Get(string? thumb)
	{
		if (thumb == null || !thumb.StartsWith("/api/thumbs/")) return Task.FromResult<Texture2D?>(null);
		if (Made.TryGetValue(thumb, out var t)) return t;
		Order.Enqueue(thumb);
		while (Order.Count > Keep) Made.Remove(Order.Dequeue());
		return Made[thumb] = Fetch(thumb);
	}

	static async Task<Texture2D?> Fetch(string path)
	{
		var bytes = await Api.Bytes(path);
		if (bytes == null || bytes.Length < 12) return null;
		var img = await Task.Run(() =>
		{
			var i = new Image();
			// (WebP starts "RIFF….WEBP", PNG with its own eight bytes.)
			var webp = bytes[0] == 'R' && bytes[1] == 'I' && bytes[8] == 'W' && bytes[9] == 'E';
			var err = webp ? i.LoadWebpFromBuffer(bytes) : i.LoadPngFromBuffer(bytes);
			return err == Error.Ok ? i : null;
		});
		return img != null ? ImageTexture.CreateFromImage(img) : null;
	}

	/** Let them go (at exit, so nothing outlives the engine). */
	public static void Release()
	{
		Made.Clear();
		Order.Clear();
	}
}
