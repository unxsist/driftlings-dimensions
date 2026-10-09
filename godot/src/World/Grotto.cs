using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.World;

/**
 * The Crystal Caverns' hollow (apps/game/src/v2/world/grotto.ts): the island sits inside a grotto.
 * The kit's cave shell (a half dome, open toward +Z, its faces turned inward) stands behind the
 * island as the opening camera sees it, so the island reads as lying deep in a cavern; stalactites
 * hang from its roof, great gem clusters glow on its walls and crystal shards drift in the air round
 * the island. The shell is single-sided, so wherever the camera goes round behind it, the wall
 * between it and the island simply isn't drawn; stalactites on the camera's side draw up into the
 * roof and wall gems there shrink into the wall, in their shader (shaders/kit/cavern_moved.gdshader),
 * which reads the camera itself: nothing to do per frame.
 */
public partial class Grotto : Node3D
{
	/** The way the play page first looks at an island (Main sets the rig's yaw to this). */
	const double OpeningYaw = 0.8;

	public static Grotto? Build(Node parent, LevelWorld w)
	{
		var parts = Kits.Load("crystal");
		if (!parts.ContainsKey("cave_shell")) return null;
		var g = new Grotto { Name = "Grotto" };
		parent.AddChild(g);
		g.Make(w, parts);
		return g;
	}

	/** JavaScript's Math.round (halves up; C#'s rounds them to even). */
	public static double JsRound(double v) => Math.Floor(v + 0.5);

	/** A direction (x, z) turned about +Y by `a` (three's applyAxisAngle). */
	static (double x, double z) Turn(double x, double z, double a) => (x * Math.Cos(a) + z * Math.Sin(a), -x * Math.Sin(a) + z * Math.Cos(a));

	void Make(LevelWorld w, Dictionary<string, Node3D> parts)
	{
		var isl = w.Scenery.Island;
		double cx = isl.Cx, cz = isl.Cz, R = Math.Max(isl.Rx, isl.Rz);
		double ground = w.GroundAt((float)cx, (float)cz);
		double bx = -Math.Sin(OpeningYaw), bz = -Math.Cos(OpeningYaw);
		long seed = (long)JsRound(cx * 31 + cz * 17) + 3;
		double Rnd() => (seed = seed * 16807 % 2147483647) / 2147483647.0;
		var moves = new CavernMoves(new Vector2((float)cx, (float)cz));

		// ─── The shell: big enough to hold the island's back half, low enough to fill the view below ──
		var shell = Kits.Part("crystal", "cave_shell")!;
		var box = new Aabb();
		var first = true;
		foreach (var (mesh, local, _) in Kits.MeshesOf(shell))
		{
			var b = local * mesh.GetAabb();
			box = first ? b : box.Merge(b);
			first = false;
		}
		var s = 2.5 * R / Math.Max(1, box.Size.X);
		// Taller than the kit's (so its walls rise behind the island and its foot is out of sight).
		var shellXf = new Transform3D(new Basis(Vector3.Up, (float)OpeningYaw) * Basis.FromScale(new Vector3((float)s, (float)(s * 1.5), (float)s)),
			new Vector3((float)(cx + bx * 0.1 * R), (float)(ground - 0.55 * R), (float)(cz + bz * 0.1 * R)));
		shell.Transform = shellXf;
		// A cave wall doesn't shade the island from the sun (it would put the whole level in shadow).
		Props.NoShadows(shell);
		AddChild(shell);
		var roof = new MeshRay();
		foreach (var (mesh, local, _) in Kits.MeshesOf(shell)) roof.AddMesh(mesh, shellXf * local);

		// ─── Stalactites: hung where the roof is, in the back half (from inside, looking up) ─────────
		string[] names = ["stalactite_a", "stalactite_b", "stalactite_c", "stalactite_b"];
		var roots = new List<(double x, double y, double z)>();
		var hang = new Dictionary<string, (List<Transform3D> at, List<Color> root)>();
		for (var tries = 0; roots.Count < 24 && tries < 600; tries++)
		{
			double a = (Rnd() - 0.5) * Math.PI * 1.5, d = (0.55 + Rnd() * 0.75) * R * 1.2;
			var (dx, dz) = Turn(bx, bz, a);
			double x = cx + dx * d, z = cz + dz * d;
			var hit = roof.Cast(new Vector3((float)x, (float)(ground + 2), (float)z), Vector3.Up);
			// Where the roof comes down toward the walls: in sight from the play camera, above the play.
			if (hit is not { } h || h.point.Y < ground + 9 || h.point.Y > ground + 34) continue;
			if (roots.Exists(r => Math.Sqrt((r.x - x) * (r.x - x) + (r.z - z) * (r.z - z)) < 3.6)) continue;
			var name = names[roots.Count % names.Length];
			if (!parts.ContainsKey(name)) continue;
			var y = h.point.Y + 0.6;
			var yaw = Rnd() * Math.PI * 2;
			var sc = 2.4 + Rnd() * 2.6;
			if (!hang.TryGetValue(name, out var list)) hang[name] = list = ([], []);
			list.at.Add(new Transform3D(new Basis(Vector3.Up, (float)yaw).Scaled(Vector3.One * (float)sc), new Vector3((float)x, (float)y, (float)z)));
			list.root.Add(new Color((float)x, (float)y, (float)z, 0));
			roots.Add((x, h.point.Y, z));
		}
		foreach (var (name, (at, root)) in hang) AddChild(moves.Copies(parts[name], at, root, CavernMoves.Motion.Hang));

		// ─── Great gem clusters glowing on the walls behind (the concept's crystal-lit cavern) ─────
		// Like the stalactites, those on the camera's side shrink into the wall, out of the way.
		var gems = Kits.Load("caverns");
		string[] wall = ["amethyst_cluster", "aquamarine_cluster", "rose_quartz_cluster", "amethyst_cluster", "citrine_cluster", "aquamarine_cluster", "crystal_spire"];
		var studs = new List<Vector3>();
		var sunk = new Dictionary<string, (List<Transform3D> at, List<Color> root)>();
		for (var tries = 0; gems.Count > 0 && studs.Count < 14 && tries < 300; tries++)
		{
			double a = (Rnd() - 0.5) * Math.PI * 1.45, el = -0.12 + Rnd() * 0.62;
			var (dx, dz) = Turn(bx, bz, a);
			var dir = new Vector3((float)(dx * Math.Cos(el)), (float)Math.Sin(el), (float)(dz * Math.Cos(el)));
			var hit = roof.Cast(new Vector3((float)cx, (float)(ground + 3), (float)cz), dir);
			if (hit is not { } h || h.point.Y < ground - 3) continue;
			if (studs.Exists(p => p.DistanceTo(h.point) < 5.5f)) continue;
			var name = wall[studs.Count % wall.Length];
			if (!gems.ContainsKey(name)) continue;
			var n = h.normal;
			if (n.Dot(dir) > 0) n = -n;
			// (As the web's does, the normal itself is tipped up: the cluster sits back along it.)
			n = (n + new Vector3(0, 0.35f, 0)).Normalized();
			var q = CavernMoves.FromUnitVectors(Vector3.Up, n) * new Quaternion(Vector3.Up, (float)(Rnd() * Math.PI * 2));
			var sc = name == "crystal_spire" ? 1.3 + Rnd() * 0.4 : 3 + Rnd() * 2.2;
			if (!sunk.TryGetValue(name, out var list)) sunk[name] = list = ([], []);
			list.at.Add(new Transform3D(new Basis(q).Scaled(Vector3.One * (float)sc), h.point - n * 0.5f));
			list.root.Add(new Color(h.point.X, h.point.Y, h.point.Z, 0));
			studs.Add(h.point);
		}
		foreach (var (name, (at, root)) in sunk) AddChild(moves.Copies(gems[name], at, root, CavernMoves.Motion.Sink));

		// ─── Floating shards: round the island's back and sides, drifting slowly ───────────────────
		string[] shardNames = ["floating_shard_a", "floating_shard_b"];
		var placed = new List<Vector3>();
		var drift = new Dictionary<string, (List<Transform3D> at, List<Color> phase)>();
		for (var tries = 0; placed.Count < 7 && tries < 200; tries++)
		{
			double a = (Rnd() - 0.5) * Math.PI * 1.7, d = (0.95 + Rnd() * 0.35) * R;
			var (dx, dz) = Turn(bx, bz, a);
			var p = new Vector3((float)(cx + dx * d), (float)(ground + 3 + Rnd() * 9), (float)(cz + dz * d));
			if (placed.Exists(o => o.DistanceTo(p) < 7)) continue;
			var name = shardNames[placed.Count % 2];
			if (!parts.TryGetValue(name, out var proto)) continue;
			var size = SizeOf(proto);
			var sc = (2.2 + Rnd() * 2.2) / Math.Max(0.1, Math.Max(size.X, Math.Max(size.Y, size.Z)));
			double rx = (Rnd() - 0.5) * 0.4, ry = Rnd() * Math.PI * 2, rz = (Rnd() - 0.5) * 0.4;
			// (three's Euler XYZ: X, then Y, then Z, outermost first.)
			var basis = new Basis(Vector3.Right, (float)rx) * new Basis(Vector3.Up, (float)ry) * new Basis(Vector3.Back, (float)rz);
			var phase = Rnd() * Math.PI * 2;
			if (!drift.TryGetValue(name, out var list)) drift[name] = list = ([], []);
			list.at.Add(new Transform3D(basis.Scaled(Vector3.One * (float)sc), p));
			list.phase.Add(new Color((float)phase, 0, 0, 0));
			placed.Add(p);
		}
		var air = new Aabb(new Vector3((float)(cx - 2 * R), (float)(ground - 20), (float)(cz - 2 * R)), new Vector3((float)(4 * R), 60, (float)(4 * R)));
		foreach (var (name, (at, phase)) in drift) AddChild(moves.Copies(parts[name], at, phase, CavernMoves.Motion.Drift, air));

		// Crystal glow pooling on the walls behind the island (violet, cyan, rose): three small lights.
		string[] hexes = ["#8f6bff", "#45e0f0", "#ff7ac8"];
		for (var k = 0; k < 3; k++)
		{
			var (dx, dz) = Turn(bx, bz, (k - 1) * 0.75);
			AddChild(new OmniLight3D
			{
				LightColor = new Color(hexes[k]), LightEnergy = 9 / MathF.PI, OmniRange = 16, OmniAttenuation = 1.4f,
				Position = new Vector3((float)(cx + dx * R * 1.05), (float)(ground + 4 + k * 3), (float)(cz + dz * R * 1.05)),
			});
		}
		GD.Print($"[grotto] shell ×{s:0.00}, {roots.Count} stalactites, {studs.Count} wall gems, {placed.Count} shards");
	}

	/** A part's size (its meshes' bounds). */
	public static Vector3 SizeOf(Node3D proto)
	{
		Aabb? box = null;
		foreach (var (mesh, local, _) in Kits.MeshesOf(proto))
		{
			var b = local * mesh.GetAabb();
			box = box is { } had ? had.Merge(b) : b;
		}
		return box?.Size ?? Vector3.Zero;
	}
}
