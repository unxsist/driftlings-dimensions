using Driftlings.Field;
using Driftlings.Levels;
using Driftlings.Sim;

namespace Driftlings.Levels.Gen;

/// <summary>Everything a written level becomes (levels3's <c>Generated</c>): the graph to play, the island to bake, the scenery.</summary>
public sealed record Generated(LevelSpec Spec, Compiled Compiled, PathLevel Level, TerrainGen Terrain, ISdfScene Scene, Decor Decor);

/// <summary>Turning a written level into everything the game needs (levels3's <c>generate()</c>).</summary>
public static class LevelGen
{
    /// <summary>Compile a level, grow its island and place its scenery.</summary>
    public static Generated Generate(LevelSpec spec)
    {
        var compiled = Compiler.Compile(spec);
        var terrain = new TerrainGen(compiled);
        return new Generated(spec, compiled, compiled.Level, terrain, terrain, DecorPlacer.PlaceDecor(compiled, terrain));
    }

    /// <summary>The same, from a level's JSON5 text.</summary>
    public static Generated Generate(string specText) => Generate(LevelSpec.Parse(specText));

    /// <summary>The island's SDF scene (levels3's <c>sceneOf</c>): the terrain itself, with its size, floor and fine band.</summary>
    public static ISdfScene SceneOf(TerrainGen t) => t;

    /// <summary>Bake a generated level's island (in parallel), ready to mesh or save.</summary>
    public static DensityField Bake(Generated g, bool parallel = true) => Baker.Bake(g.Scene, parallel: parallel);
}
