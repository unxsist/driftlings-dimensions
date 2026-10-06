using Godot;

namespace Driftlings.Ui;

/**
 * The loading screen (ui/loading.ts): the menu's sunset over everything while a level is grown,
 * built and its shaders warmed, with the stage it's at. It stays up until the first frames of the
 * level have been drawn, then fades.
 */
public partial class LoadingCard : CanvasLayer
{
	Label _stage = null!;
	Control _root = null!;

	public static LoadingCard Show(Node parent, string level)
	{
		var c = new LoadingCard { Name = "Loading", Layer = 40 };
		parent.AddChild(c);
		c._root = new Control { MouseFilter = Control.MouseFilterEnum.Stop };
		c._root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		c.AddChild(c._root);
		var grad = new TextureRect { Texture = new GradientTexture2D { Gradient = new Gradient { Colors = [new Color("#8a74c8"), new Color("#f2b48f"), new Color("#ffe2b0")], Offsets = [0, 0.65f, 1] }, FillFrom = new Vector2(0, 0), FillTo = new Vector2(0, 1) }, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = Control.MouseFilterEnum.Ignore };
		grad.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		c._root.AddChild(grad);
		var col = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = Control.MouseFilterEnum.Ignore };
		col.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		col.AddThemeConstantOverride("separation", 10);
		c._root.AddChild(col);
		var name = UiKit.Text(level, 40, UiKit.Cream, "title", 600);
		name.HorizontalAlignment = HorizontalAlignment.Center;
		name.AddThemeColorOverride("font_outline_color", UiKit.InkStrong);
		name.AddThemeConstantOverride("outline_size", 10);
		col.AddChild(name);
		c._stage = UiKit.Text("Planting the island…", 20, UiKit.InkStrong, "body", 800);
		c._stage.HorizontalAlignment = HorizontalAlignment.Center;
		col.AddChild(c._stage);
		return c;
	}

	/** What it's doing now ("Planting the island…"). */
	public void Stage(string text) => _stage.Text = text;

	/** Fade out and go. */
	public void Close()
	{
		var t = CreateTween();
		t.TweenProperty(_root, "modulate:a", 0f, 0.35);
		t.TweenCallback(Callable.From(QueueFree));
	}
}
