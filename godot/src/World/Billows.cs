using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Godot;

namespace Driftlings.World;

/**
 * Cumulus billows for any sky (apps/game/src/v2/world/billows.ts): each a camera-facing quad cut
 * from a baked atlas of cumulus shapes, lit from the sun in the shader (shaders/fx/billow.gdshader).
 * All of a set are one MultiMesh, sorted back to front a few times a second as the camera moves.
 * Each billow's numbers ride in its instance transform (the shader reads them back).
 */
public partial class Billows : MultiMeshInstance3D
{
	/** One billow (or wisp of mist). */
	public record struct Billow(float X, float Y, float Z, float R, float Aspect, float Alpha, float Mist, float Ph, float Amp, float Swell);

	const int Tiles = 4;
	const int Lumps = 12;
	/** How fast the banks drift to and fro (the shader moves them; the sort follows the same sway). */
	static readonly Vector3 Drift = new(0.05f, 0.07f, 0.04f);

	static ImageTexture? _atlas;
	readonly ShaderMaterial _mat;
	Billow[] _billows = [];
	float[] _seeds = [], _tiles = [], _depth = [];
	int[] _order = [];
	double _lastSort = -1;
	static readonly StringName SunView = "sun_view", ClearView = "clear_view";

	/** The rows of lumps (base up) of the two shapes: heaps (even tiles) and banks (odd). */
	static readonly (int n, float span, float y, float r0, float r1)[] Heap = [(4, 0.55f, -0.52f, 0.16f, 0.21f), (4, 0.4f, -0.2f, 0.2f, 0.27f), (3, 0.24f, 0.14f, 0.18f, 0.24f), (1, 0.08f, 0.44f, 0.14f, 0.19f)];
	static readonly (int n, float span, float y, float r0, float r1)[] Bank = [(5, 0.66f, -0.4f, 0.13f, 0.19f), (4, 0.48f, -0.15f, 0.18f, 0.24f), (3, 0.32f, 0.1f, 0.14f, 0.2f)];
	static bool IsHeap(int tile) => tile % 2 == 0;

	/**
	 * The cumulus atlas, baked once (on the GPU, through an off-screen viewport) and kept: a frame
	 * goes by while it's drawn.
	 */
	public static async Task<ImageTexture> Atlas(Node host)
	{
		if (_atlas != null) return _atlas;
		long s = 31;
		float Rnd() => (s = s * 16807 % 2147483647) / 2147483647f;
		var lumps = new List<Vector4>();
		for (var t = 0; t < Tiles * Tiles; t++)
		{
			var rows = IsHeap(t) ? Heap : Bank;
			var lean = (Rnd() - 0.5f) * 0.2f;
			foreach (var (n, span, y, r0, r1) in rows)
				for (var k = 0; k < n; k++)
				{
					var r = r0 + Rnd() * (r1 - r0);
					var x = (n == 1 ? 0 : -span + k / (float)(n - 1) * span * 2) + (Rnd() - 0.5f) * 0.14f + lean * (y + 0.5f);
					lumps.Add(new Vector4(x, y + (Rnd() - 0.5f) * 0.08f, r, 0));
				}
			while (lumps.Count % Lumps != 0) lumps.Add(new Vector4(0, -5, 0.01f, 0));
		}
		var vp = new SubViewport { Size = new Vector2I(1024, 1024), TransparentBg = true, RenderTargetUpdateMode = SubViewport.UpdateMode.Once, Disable3D = true };
		var mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/billow_atlas.gdshader") };
		mat.SetShaderParameter("lumps", lumps.ToArray());
		vp.AddChild(new ColorRect { Size = new Vector2(1024, 1024), Material = mat });
		host.AddChild(vp);
		await host.ToSignal(RenderingServer.Singleton, RenderingServer.SignalName.FramePostDraw);
		var img = vp.GetTexture().GetImage();
		img.GenerateMipmaps();
		_atlas = ImageTexture.CreateFromImage(img);
		vp.QueueFree();
		return _atlas;
	}

	/** Let go of the atlas (when the game closes). */
	public static void Release() => _atlas = null;

	public Billows(ImageTexture atlas, string name)
	{
		Name = name;
		_mat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/billow.gdshader") };
		_mat.SetShaderParameter("shapes", atlas);
		MaterialOverride = _mat;
		CastShadow = ShadowCastingSetting.Off;
		Multimesh = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, Mesh = new QuadMesh { Size = Vector2.One } };
		CustomAabb = new Aabb(new Vector3(-1e5f, -1e5f, -1e5f), new Vector3(2e5f, 2e5f, 2e5f));
		// Early among the see-through things: it lies behind nearly all of them.
		_mat.RenderPriority = -1;
	}

	/** Another set of billows (the same material: nothing compiles again). */
	public void Reset(Billow[] billows)
	{
		_billows = billows;
		var n = billows.Length;
		long s = 77;
		float Rnd() => (s = s * 16807 % 2147483647) / 2147483647f;
		_seeds = new float[n];
		for (var i = 0; i < n; i++) _seeds[i] = Rnd();
		// A tile per billow (a heap for the tall ones, a bank for the long), half of them mirrored.
		_tiles = new float[n];
		for (var i = 0; i < n; i++)
		{
			var heap = billows[i].Aspect < 1.6f;
			var t = (int)MathF.Floor(Rnd() * Tiles * Tiles);
			if (IsHeap(t) != heap) t = (t + 1) % (Tiles * Tiles);
			_tiles[i] = t + (Rnd() < 0.5f ? 16 : 0);
		}
		_order = new int[n];
		for (var i = 0; i < n; i++) _order[i] = i;
		_depth = new float[n];
		Multimesh.InstanceCount = n;
		_lastSort = -1;
		Write();
	}

	/** The billows, in this order, into the instances. */
	void Write()
	{
		var mm = Multimesh;
		for (var k = 0; k < _order.Length; k++)
		{
			var i = _order[k];
			var b = _billows[i];
			var basis = new Basis(new Vector3(b.R, b.Aspect, b.Alpha), new Vector3(_tiles[i], b.Mist, b.Ph), new Vector3(b.Amp, b.Swell, _seeds[i]));
			mm.SetInstanceTransform(k, new Transform3D(basis, new Vector3(b.X, b.Y, b.Z)));
		}
	}

	/** What to keep clear, in the camera's view (xyz its middle, w its radius; 0: nothing). */
	public void SetClear(Vector4 view) => _mat.SetShaderParameter(ClearView, view);

	/**
	 * Each frame: the sun in the camera's view, and the billows back to front (they blend), where
	 * they've drifted to by `t` (the life clock). Re-sorted a few times a second, only if the order changed.
	 */
	public void Step(Camera3D camera, Vector3 sun, float t)
	{
		var view = camera.GlobalTransform.AffineInverse();
		_mat.SetShaderParameter(SunView, (view.Basis * sun.Normalized()).Normalized());
		var now = Time.GetTicksMsec();
		if (now - _lastSort < 120) return;
		_lastSort = now;
		for (var i = 0; i < _billows.Length; i++)
		{
			var b = _billows[i];
			var p = new Vector3(b.X + MathF.Sin(t * Drift.X + b.Ph) * b.Amp, b.Y + MathF.Sin(t * Drift.Y + b.Ph * 1.3f) * b.Swell, b.Z + MathF.Cos(t * Drift.Z + b.Ph * 0.7f) * b.Amp * 0.5f);
			_depth[i] = (view * p).Z;
		}
		var changed = false;
		// Insertion sort: the order barely changes from one sort to the next (and makes no garbage).
		for (var k = 1; k < _order.Length; k++)
		{
			var v = _order[k];
			var j = k - 1;
			while (j >= 0 && _depth[_order[j]] > _depth[v])
			{
				_order[j + 1] = _order[j];
				j--;
				changed = true;
			}
			_order[j + 1] = v;
		}
		if (changed) Write();
	}
}

/**
 * The air between a level and its far isles (apps/game/src/v2/world/farMist.ts): soft billows of
 * each world's own cloud hugging the far isles' feet, so their undersides sink into mist, spray
 * where the near isles' waterfalls thin out, and long banks of mist drifting in the band between
 * the level and the backdrop (the cave has its violet haze pooled round the island instead).
 */
public partial class FarMist : Node3D
{
	/** A far isle as the mist sees it: its rim's middle, how wide and deep, its layer, its waterfalls' ends. */
	public sealed record Isle(Vector3 At, float Half, float Depth, int Layer, List<Vector3> Falls, float FallWidth);

	/** Per world: how thick, how many banks at what height, how cloudy, which layers get billows at their feet, pairs, a band of its own. */
	sealed record Air(float K, int Banks, float Y0, float Y1, float Cumulus, int Feet, bool Pairs, (float, float)? Band = null);

	static readonly Dictionary<string, Air> Airs = new()
	{
		// Soft daylight cumulus.
		["meadow"] = new(0.9f, 14, -18, -7, 0.45f, 2, false),
		// Violet cave haze (no far isles: only the banks, pooled round and under the island).
		["crystal"] = new(0.55f, 16, -18, -6, 0.05f, -1, false, (0.55f, 0.95f)),
		// The cloud sea itself: the isles rise out of it.
		["cloud"] = new(1.05f, 20, -20, -9, 0.85f, 2, true),
		// Moonlit blue mist, calm and thin.
		["mushroom"] = new(0.5f, 12, -18, -8, 0.15f, 1, false),
		// Sea mist at sunset.
		["cove"] = new(0.85f, 14, -18, -8, 0.3f, 2, false),
	};

	Billows _banks = null!;
	Vector4 _clear;
	float _t;
	Camera3D? _camera;
	Func<Vector3> _sun = () => Vector3.Up;

	public static async Task<FarMist> Build(Node parent, string world, IReadOnlyList<Isle> isles, Vector3 centre, float reach)
	{
		var m = new FarMist { Name = "FarMist" };
		parent.AddChild(m);
		m._banks = new Billows(await Billows.Atlas(m), "Mist");
		m.AddChild(m._banks);
		m.Lay(world, isles, centre, reach);
		return m;
	}

	/** Where the camera and the sun are (the mist lights and sorts itself by them). */
	public void Watch(Camera3D camera, Func<Vector3> sun)
	{
		_camera = camera;
		_sun = sun;
	}

	/** The playable island (its middle, and how far it and its root reach): kept clear. */
	public void SetIsland(Vector3 at, float radius) => _clear = new Vector4(at.X, at.Y, at.Z, radius);

	void Lay(string world, IReadOnlyList<Isle> isles, Vector3 centre, float reach)
	{
		var air = Airs.TryGetValue(world, out var a) ? a : Airs["meadow"];
		long seed = 517;
		float Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647f;
		var o = new List<Billows.Billow>();
		bool ClearOf(float x, float z, float wide) => MathF.Sqrt((x - centre.X) * (x - centre.X) + (z - centre.Z) * (z - centre.Z)) - wide * 0.5f > reach * 0.85f;
		// Spray where the near isles' waterfalls thin out (the far ones' are lost in the haze).
		foreach (var i in isles)
		{
			if (i.Layer > 1) continue;
			foreach (var f in i.Falls)
			{
				if (!ClearOf(f.X, f.Z, i.FallWidth * 3)) continue;
				o.Add(new(f.X, f.Y, f.Z, MathF.Max(1.5f, i.FallWidth * 1.4f), 1.5f + Rnd() * 0.4f, 0.6f * air.K, 0.75f, Rnd() * 6, 0.3f, 0.3f));
			}
		}
		foreach (var i in isles)
		{
			if (i.Layer > air.Feet) continue;
			var n = air.Pairs && i.Layer <= 0 ? 2 : 1;
			for (var j = 0; j < n; j++)
			{
				var r = MathF.Min(34, MathF.Max(3, i.Half * (0.55f + Rnd() * 0.2f)));
				var aspect = 1.8f + Rnd() * 0.5f;
				var x = i.At.X + (j > 0 ? (Rnd() - 0.5f) * i.Half : 0);
				var z = i.At.Z + (j > 0 ? (Rnd() - 0.5f) * i.Half : 0);
				if (!ClearOf(x, z, r * aspect * 0.6f)) continue;
				var y = i.At.Y - i.Depth * (0.42f + Rnd() * 0.12f);
				var ph = Rnd() * 6;
				o.Add(new(x, y, z, r, aspect, 0.85f * air.K, 1 - air.Cumulus, ph, 1 + Rnd(), 0.6f));
			}
		}
		var banks = air.Banks;
		for (int b = 0, tries = 0; b < banks && tries < banks * 20; tries++)
		{
			var (b0, b1) = air.Band is { } band ? (reach * band.Item1, reach * band.Item2) : (reach + 34, reach + 254);
			var ang = b / (float)banks * MathF.PI * 2 + Rnd() * 0.4f;
			var d = b0 + Rnd() * (b1 - b0);
			var r = (air.Band != null ? 5 : 8) + Rnd() * (air.Band != null ? 5 : 9);
			var aspect = 3 + Rnd() * 1.6f;
			float x = centre.X + MathF.Cos(ang) * d, z = centre.Z + MathF.Sin(ang) * d;
			if (air.Band == null && !ClearOf(x, z, r * aspect * 0.5f)) continue;
			var y = centre.Y + air.Y0 + Rnd() * (air.Y1 - air.Y0);
			var alpha = (0.38f + Rnd() * 0.18f) * air.K;
			var amp = 4 + Rnd() * 4;
			o.Add(new(x, y, z, r, aspect, alpha, 0.85f - air.Cumulus * 0.6f, b * 1.3f, amp, 1));
			b++;
		}
		_banks.Reset([.. o]);
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Billows");
		if (_camera == null) return;
		_t += MathF.Min((float)delta, 0.1f);
		var v = _camera.GlobalTransform.AffineInverse() * new Vector3(_clear.X, _clear.Y, _clear.Z);
		_banks.SetClear(new Vector4(v.X, v.Y, v.Z, _clear.W));
		_banks.Step(_camera, _sun(), _t);
	}
}
