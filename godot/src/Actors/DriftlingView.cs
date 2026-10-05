using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Actors;

/** What the renderer needs of one Driftling this frame (from the sim, interpolated). */
public struct ActorPose
{
	public bool Shown;
	public Vector3 Pos;
	/** Radians, 0 = +z. */
	public float Heading;
	/** The sim's state (pathsim LState). */
	public int State;
	/** Walking speed (Q10 units a tick). */
	public float Speed;
	/** A floater (umbrella) or a climber, and so on: pathsim's FLAG_* bits. */
	public int Flags;
	/** Ticks left on its timer (going in at the home counts it down). */
	public int Timer;
	/** Standing still a moment (a pause on the path). */
	public bool Paused;
}

/**
 * The Driftlings as felt plush characters (apps/game/src/v2/actors/simDriftlings.ts): positions
 * from the sim, the yaw eased toward its heading, a clip per state with the walk's rate tied to
 * the stride so the feet stay planted, and the whisk-up into the home's door.
 */
public partial class DriftlingView : Node3D
{
	/** Half the distance the feet cover per walk cycle (STRIDE_BY_MODEL.driftling). */
	const float Stride = 0.21f;
	const float Q = 1024;
	/** A guide standing at its signpost, waving the crowd on (not a sim state: the session's). */
	public const int STANDS = 200;
	public const int WALK = 1, GUIDE = 2, BUILD = 3, BASH = 4, DIG = 5, FALL = 6, FLOAT = 7, LIFT = 8, CLIMB = 9, EXITING = 10, SAVED = 11, DEAD = 12;
	const int FlagFloater = 1;

	sealed class Actor
	{
		public Node3D Root = null!;
		public AnimationPlayer Player = null!;
		public string Clip = "";
		public float Yaw;
		public bool Shown;
		public float Scale = 1;
		public Vector3? ExitFrom;
		public float PickedUntil;
	}

	PackedScene _scene = null!;
	readonly List<Actor> _actors = [];
	readonly Dictionary<string, Material> _felt = [];
	/** The home's door: those who make it are whisked up into it. */
	public Vector3? ExitHub;
	/** A touch bigger when the camera is far out, so they stay easy to spot. */
	public float ZoomScale = 1;
	/** The hover ring under the Driftling the pointer is on (-1: none). */
	public int Hovered = -1;
	MeshInstance3D _ring = null!;
	public bool Still;

	public static DriftlingView Create(Node parent)
	{
		var v = new DriftlingView { Name = "Driftlings" };
		v._scene = GD.Load<PackedScene>("res://assets/models/driftling.glb");
		var ringMat = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color(1, 0.92f, 0.6f, 0.85f), Transparency = BaseMaterial3D.TransparencyEnum.Alpha, NoDepthTest = false, EmissionEnabled = true, Emission = new Color(1, 0.8f, 0.4f) };
		v._ring = new MeshInstance3D { Mesh = new TorusMesh { InnerRadius = 0.36f, OuterRadius = 0.44f, Rings = 32, RingSegments = 6 }, MaterialOverride = ringMat, Visible = false, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		v._ring.Scale = new Vector3(1, 0.15f, 1);
		v.AddChild(v._ring);
		parent.AddChild(v);
		return v;
	}

	Material Felt(StandardMaterial3D src)
	{
		var key = src.ResourceName;
		if (_felt.TryGetValue(key, out var m)) return m;
		if (!key.StartsWith("felt") && key != "thread") return _felt[key] = src;
		var f = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/felt.gdshader") };
		f.SetShaderParameter("tint", src.AlbedoColor);
		return _felt[key] = f;
	}

	void Restyle(Node n)
	{
		if (n is MeshInstance3D mi && mi.Mesh != null)
		{
			mi.CastShadow = GeometryInstance3D.ShadowCastingSetting.On;
			for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
				if (mi.Mesh.SurfaceGetMaterial(s) is StandardMaterial3D sm) mi.SetSurfaceOverrideMaterial(s, Felt(sm));
		}
		foreach (var c in n.GetChildren()) Restyle(c);
	}

	Actor ActorAt(int i)
	{
		while (_actors.Count <= i)
		{
			var root = _scene.Instantiate<Node3D>();
			Restyle(root);
			var player = root.FindChild("AnimationPlayer", true, false) as AnimationPlayer ?? new AnimationPlayer();
			foreach (var name in player.GetAnimationList())
			{
				var a = player.GetAnimation(name);
				a.LoopMode = name is "land" or "cheer" or "poof" or "shrug" ? Animation.LoopModeEnum.None : Animation.LoopModeEnum.Linear;
			}
			root.Visible = false;
			AddChild(root);
			var actor = new Actor { Root = root, Player = player };
			Play(actor, "walk", 0);
			_actors.Add(actor);
		}
		return _actors[i];
	}

	static void Play(Actor a, string name, float fade)
	{
		if (a.Clip == name || !a.Player.HasAnimation(name)) return;
		a.Player.Play(name, fade);
		a.Clip = name;
	}

	/** Given a skill: a quick happy wave (while it's walking along). */
	public void Picked(int i, float now)
	{
		if (i < _actors.Count) _actors[i].PickedUntil = now + 0.9f;
	}

	/** Hide everyone (a restart). */
	public void Reset()
	{
		foreach (var a in _actors)
		{
			a.Root.Visible = false;
			a.Shown = false;
			a.ExitFrom = null;
			a.Scale = 1;
		}
	}

	public Vector3? PositionOf(int i) => i >= 0 && i < _actors.Count && _actors[i].Shown ? _actors[i].Root.Position : null;

	public void Update(IReadOnlyList<ActorPose> poses, float now, float dt, float speedMul)
	{
		for (var i = 0; i < poses.Count; i++)
		{
			var p = poses[i];
			var a = ActorAt(i);
			if (!p.Shown || p.State is DEAD or SAVED)
			{
				a.Root.Visible = false;
				a.Shown = false;
				continue;
			}
			if (!a.Shown) a.Yaw = p.Heading;
			a.Shown = true;
			a.Root.Visible = true;
			var d = p.Heading - a.Yaw;
			d = MathF.Atan2(MathF.Sin(d), MathF.Cos(d));
			a.Yaw += d * (1 - MathF.Exp(-dt * 10));
			a.Root.Position = p.Pos;
			a.Root.Rotation = new Vector3(0, a.Yaw, 0);
			var clip = p.State switch
			{
				FALL => (p.Flags & FlagFloater) != 0 ? "float" : "fall",
				CLIMB => "climb",
				BUILD => "build",
				BASH => "bash",
				DIG => "dig",
				EXITING => "cheer",
				STANDS => "wave",
				_ => "walk",
			};
			if (clip == "walk" && now < a.PickedUntil) clip = "wave";
			if (clip == "walk" && p.Paused) clip = "idle";
			Play(a, clip, clip == "fall" ? 0.12f : 0.25f);
			a.Player.SpeedScale = clip == "walk" ? p.Speed * 60 / Q / Stride * 0.5f * speedMul : speedMul;
			// Home: whisked up in a spiral into the door, shrinking as it goes.
			var target = 1f;
			if (p.State == EXITING && ExitHub is { } hub)
			{
				a.ExitFrom ??= p.Pos;
				var k = 1 - MathF.Max(0, p.Timer / 30f);
				var e = k * k * (3 - 2 * k);
				var swirl = (1 - e) * 0.45f;
				var ang = k * MathF.PI * 5 + i;
				a.Root.Position = a.ExitFrom.Value.Lerp(hub, e) + new Vector3(MathF.Cos(ang) * swirl, MathF.Sin(k * MathF.PI) * 0.6f, MathF.Sin(ang) * swirl);
				a.Root.Rotation = new Vector3(0, a.Yaw + now * 14, 0);
				target = MathF.Max(0.05f, 1 - e * 0.95f);
			}
			else a.ExitFrom = null;
			a.Scale += (target - a.Scale) * MathF.Min(1, dt * 12);
			a.Root.Scale = Vector3.One * MathF.Max(0.001f, a.Scale * ZoomScale);
		}
		for (var i = poses.Count; i < _actors.Count; i++) _actors[i].Root.Visible = false;
		var hp = PositionOf(Hovered);
		_ring.Visible = hp != null;
		if (hp is { } h)
		{
			_ring.Position = h + new Vector3(0, 0.04f, 0);
			var s = 1 + MathF.Sin(now * 6) * 0.08f;
			_ring.Scale = new Vector3(s, 0.15f, s);
		}
	}
}
