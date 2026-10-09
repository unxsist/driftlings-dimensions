using System.Collections.Generic;
using Driftlings.World;
using Godot;

namespace Driftlings.Create;

/**
 * Pictures of the catalogue's parts for Dress's shelves (create/ui/thumbs.ts): each part stood in
 * a little studio of its own (a SubViewport with its own world, a warm key light and a soft sky),
 * drawn once, a part a frame, after the island is up, and kept for as long as the game runs.
 */
public partial class Thumbs : Node
{
	const int Size = 112;
	static readonly Dictionary<string, Texture2D> Made = [];
	readonly Queue<Catalog> _todo = [];
	SubViewport _vp = null!;
	Camera3D _cam = null!;
	Node3D? _part;
	Catalog? _now;
	int _wait;
	/** A picture arrived (the shelf can show it). */
	public static event System.Action? Arrived;

	/** A part's picture, if it has been drawn. */
	public static Texture2D? Of(Catalog p) => Made.GetValueOrDefault($"{p.Kit}/{p.Part}");

	public static void Release() => Made.Clear();

	public static Thumbs Start(Node parent, IEnumerable<Catalog> parts)
	{
		var t = new Thumbs { Name = "Thumbs" };
		foreach (var p in parts) if (!Made.ContainsKey($"{p.Kit}/{p.Part}")) t._todo.Enqueue(p);
		parent.AddChild(t);
		return t;
	}

	public override void _Ready()
	{
		_vp = new SubViewport { Size = new Vector2I(Size, Size), OwnWorld3D = true, TransparentBg = true, RenderTargetUpdateMode = SubViewport.UpdateMode.Disabled, Msaa3D = Viewport.Msaa.Msaa4X };
		AddChild(_vp);
		var env = new Godot.Environment { BackgroundMode = Godot.Environment.BGMode.ClearColor, AmbientLightSource = Godot.Environment.AmbientSource.Color, AmbientLightColor = new Color("#f3dcc8"), AmbientLightEnergy = 0.7f, TonemapMode = Godot.Environment.ToneMapper.Agx };
		_vp.AddChild(new WorldEnvironment { Environment = env });
		var sun = new DirectionalLight3D { LightColor = new Color("#fff0d8"), LightEnergy = 1.6f };
		_vp.AddChild(sun);
		sun.LookAtFromPosition(new Vector3(3, 5, 4), Vector3.Zero);
		_cam = new Camera3D { Fov = 30, Current = true };
		_vp.AddChild(_cam);
	}

	public override void _Process(double delta)
	{
		using var probe = new Driftlings.Tools.AllocProbe("Thumbs");
		if (_now != null)
		{
			// (The frame asked for has been drawn by now: keep it.)
			if (--_wait > 0) return;
			Made[$"{_now.Kit}/{_now.Part}"] = ImageTexture.CreateFromImage(_vp.GetTexture().GetImage());
			_part?.QueueFree();
			_part = null;
			_now = null;
			Arrived?.Invoke();
		}
		if (_todo.Count == 0)
		{
			if (_part == null) SetProcess(false);
			return;
		}
		var p = _todo.Dequeue();
		if (Props.KitOf(p.Kit) is not { } kit || Props.Assemble(kit, p.Part) is not { } o) return;
		_part = o;
		_now = p;
		_vp.AddChild(o);
		// Frame it: its box, from a little above and in front.
		var box = Box(o);
		var r = Mathf.Max(0.4f, box.Size.Length() / 2);
		var c = box.GetCenter();
		var d = r / Mathf.Sin(Mathf.DegToRad(15)) * 1.05f;
		_cam.LookAtFromPosition(c + new Vector3(0.55f, 0.45f, 0.7f).Normalized() * d, c);
		_vp.RenderTargetUpdateMode = SubViewport.UpdateMode.Once;
		_wait = 2;
	}

	static Aabb Box(Node3D o)
	{
		var box = new Aabb();
		var first = true;
		void Walk(Node n, Transform3D t)
		{
			if (n is Node3D n3) t *= n3.Transform;
			if (n is MeshInstance3D mi && mi.Mesh != null)
			{
				var b = t * mi.Mesh.GetAabb();
				box = first ? b : box.Merge(b);
				first = false;
			}
			foreach (var ch in n.GetChildren()) Walk(ch, t);
		}
		Walk(o, Transform3D.Identity);
		return first ? new Aabb(new Vector3(-0.5f, 0, -0.5f), Vector3.One) : box;
	}
}
