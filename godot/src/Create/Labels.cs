using System;
using System.Collections.Generic;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Create;

/** How a word on the map looks. */
public enum LabelLook { WayIn, Home, Name, Picked, Light, Bubble, Kind, Steep }

/** A word on the map: a point's name, a link's picture, a slope warning, the height bubble. */
public sealed record MapLabel(string Key, Vector3 At, string Text, LabelLook Look, float Dy = 0, Action? Press = null, string Kind = "");

/**
 * Labels pinned to points in the world (create/labels.ts), drawn over the view in the game's own
 * type. The editor sets the list when the level changes; positions follow the camera every frame.
 * The pieces are pooled by key, so nothing is rebuilt (or allocated) while the camera moves.
 */
public sealed class Labels
{
	readonly Control _root;
	readonly Camera3D _cam;
	readonly Dictionary<string, (Control c, string text, LabelLook look)> _pool = [];
	readonly List<(Control c, Vector3 at, float dy)> _shown = [];

	public Labels(CanvasLayer layer, Camera3D cam)
	{
		_cam = cam;
		_root = new Control { MouseFilter = Control.MouseFilterEnum.Ignore, Name = "Labels" };
		_root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		layer.AddChild(_root);
		layer.MoveChild(_root, 0);
	}

	public bool Visible
	{
		get => _root.Visible;
		set => _root.Visible = value;
	}

	static (string felt, Color ink, int size) Style(LabelLook look) => look switch
	{
		LabelLook.WayIn => ("lilac", new Color("#fffaf0"), 14),
		LabelLook.Home => ("gold", UiKit.InkStrong, 14),
		LabelLook.Picked => ("butter", UiKit.InkStrong, 13),
		LabelLook.Light => ("lilac", new Color("#fffaf0"), 13),
		LabelLook.Bubble => ("slate", new Color("#fff4dc"), 14),
		LabelLook.Steep => ("rose", new Color("#fffaf0"), 14),
		_ => ("cream", UiKit.InkStrong, 13),
	};

	Control Make(MapLabel l)
	{
		if (l.Look == LabelLook.Kind)
		{
			var disc = UiKit.Picture("disc_cream", 34);
			disc.Modulate = new Color(1, 1, 1, 0.95f);
			var ic = new TextureRect { Texture = Art.KindIcon(l.Kind, 22, Art.Kind(l.Kind).Color), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, Size = new Vector2(22, 22), Position = new Vector2(6, 6), MouseFilter = Control.MouseFilterEnum.Ignore };
			disc.AddChild(ic);
			disc.Size = new Vector2(34, 34);
			return disc;
		}
		var (felt, ink, size) = Style(l.Look);
		if (l.Press != null)
		{
			var b = UiKit.PillButton(l.Text, felt, null, 40, fontSize: size);
			b.Pressed += l.Press;
			return b;
		}
		var p = UiKit.Panel(UiKit.Pill(felt, 30, 12, 3));
		p.MouseFilter = Control.MouseFilterEnum.Ignore;
		var t = UiKit.Text(l.Text, size, ink, "title", 600);
		if (felt is not ("cream" or "gold" or "butter"))
		{
			t.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.5f));
			t.AddThemeConstantOverride("outline_size", 3);
		}
		p.AddChild(t);
		return p;
	}

	/** The words on the map now. */
	public void Set(List<MapLabel> items)
	{
		var keep = new HashSet<string>();
		foreach (var l in items) keep.Add(l.Key);
		var gone = new List<string>();
		foreach (var (k, v) in _pool) if (!keep.Contains(k)) gone.Add(k);
		foreach (var k in gone)
		{
			_pool[k].c.QueueFree();
			_pool.Remove(k);
		}
		_shown.Clear();
		foreach (var l in items)
		{
			// (Pressable labels carry their action: made afresh each time.)
			if (!_pool.TryGetValue(l.Key, out var e) || e.text != l.Text || e.look != l.Look || l.Press != null)
			{
				if (_pool.TryGetValue(l.Key, out var old)) old.c.QueueFree();
				e = (Make(l), l.Text, l.Look);
				_root.AddChild(e.c);
				_pool[l.Key] = e;
			}
			_shown.Add((e.c, l.At, l.Dy));
		}
		Place();
	}

	/** Follow the camera. */
	public void Place()
	{
		var view = _root.GetViewportRect().Size;
		foreach (var (c, at, dy) in _shown)
		{
			if (!GodotObject.IsInstanceValid(c)) continue;
			var front = !_cam.IsPositionBehind(at);
			var p = _cam.UnprojectPosition(at);
			var on = front && p.X > -0.1f * view.X && p.X < 1.1f * view.X && p.Y > -0.1f * view.Y && p.Y < 1.1f * view.Y;
			c.Visible = on;
			if (!on) continue;
			var size = c.Size;
			c.Position = new Vector2(p.X - size.X / 2, p.Y - dy - size.Y / 2);
		}
	}
}
