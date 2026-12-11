// Unity Sentis example for the Team Tanky macro policy (story 12): loads rts_bot.onnx, builds the observation in the order of
// ai/ai_schema.json (the same vector src/sim/bot_brain.js builds), masks invalid actions and samples one with a temperature.
// Written against Unity Sentis 2.x (com.unity.sentis; in Unity 6.2+ the package is called Inference Engine, namespace
// Unity.InferenceEngine: same calls). Import rts_bot.onnx into Assets and assign it to `modelAsset`.
// Your game fills a BotFacts each macro tick (every 1.5 s) from what the bot's side sees; Decide() returns the action index.
// Keep the constants below equal to the game's RULES (src/sim/rules.js) the model was trained with. Schema version 2 (story 01): the
// Scorpion's actions (BuyScorpion, FireVolley) and inputs come after the version-1 ones; FireVolley means: order your ready Scorpion to
// fire at its target (src/sim/bot.js artyTarget: the largest seen enemy group, else the enemy HQ). Schema version 3 (issue #139): the
// Beetle (mortar truck) after them: the action BuyMortar and the inputs own_mortar, enemy_mortar, afford_mortar, enemy_badger_seen; your game drives it
// (src/sim/bot.js beetleStep: flee what is inside its minRange + 10 m, escort a Mule, shell a seen Badger from 50-58 m, never within a Hornet's reach).
// Schema version 4 (issue #140): the Lynx (light long-range tank) after them: the action BuyLynx and the inputs own_lynx, afford_lynx; your
// game fights it as a light tank and holds it 46-47 m from a seen Badger's footprint (src/sim/bot.js lynxHold).
using System;
using System.Linq;
using Unity.Sentis;
using UnityEngine;

public enum BotAction { Wait, BuyLight, BuyHeavy, BuySalvage, BuyBuggy, PlaceWorkshop, UpgradeWorkshop, PlaceGunTurret, PlaceRocketTurret, DefendBase, AttackEnemy, Scout, BuyScorpion, FireVolley, BuyMortar, BuyLynx }

/// <summary>What the bot's side knows this tick (src/sim/bot.js macroFacts). Times in match seconds; never seen = float.NegativeInfinity.</summary>
public class BotFacts
{
    public static readonly string[] Kinds = { "light", "heavy", "salvage", "buggy" }; // kinds.js UNIT_KINDS order
    public float now, money, owed, hqHp = 1, foeHqHp = 1;          // hp as shares 0..1
    public int[] own = new int[4], foe = new int[4];               // live own units per kind (also in a door); enemies seen or remembered
    public int pending, live, combat, fighting, foeGuns, turrets, foeBuildingsSeen, wrecks, idleScouts;
    public float hp, foeHp;                                        // summed health of own gun units / seen enemy non-scouts
    public bool hasWorkshop; public float wsBuilt; public int wsLevel; public bool wsUpgrading;
    public float wsHadAt = float.NegativeInfinity, threatAt = float.NegativeInfinity, hqHurtAt = float.NegativeInfinity, wsHurtAt = float.NegativeInfinity;
    public float lastMacroAt = float.NegativeInfinity, defendUntil = float.NegativeInfinity, heavySeenAt = float.NegativeInfinity, buggyAt = float.NegativeInfinity;
    public float placeAt = float.NegativeInfinity, upgradeAt = float.NegativeInfinity;
    public bool placing, siteless, foeWsSeen, raiderNear, striking, strikeable = true, everSalvage, needsLevel2;
    // Version 2 (story 01): the Scorpion.
    public int ownArtillery, foeArtillery;                         // own live Scorpions; enemy Scorpions seen or remembered
    public int artyReady;                                          // own Scorpions loaded, idle, safe and with a target in range
    public bool artyGroup, noArtillery;                            // a ready one's target is a seen group; the bot plays without the Scorpion
    // Version 3 (issue #139): the Beetle.
    public int ownMortar, foeMortar;                               // own Beetles live or queued; enemy Beetles seen or remembered
    public bool foeBadgerSeen;                                     // a standing enemy gun turret (Badger) was seen
    // Version 4 (issue #140): the Lynx.
    public int ownLynx;                                            // own Lynxes live or queued
}

public class UnityBotController : MonoBehaviour
{
    public ModelAsset modelAsset;
    [Range(0.05f, 3f)] public float temperature = 0.5f; // RULES.bot: easy 1.2, normal 0.5, hard 0.2
    public int seed = 1;

    // RULES the model was trained with (src/sim/rules.js) and the brain's constants (src/sim/bot_brain.js).
    const float CountScale = 10, MatchTime = 900, UnitCap = 20, TurretCap = 4, Spare = 50000, ThreatFor = 20, Recent = 60, SaveHold = 120, DefendFor = 15, BuggyMax = 2, SalvageMax = 2;
    static readonly float[] Phases = { 20, 60, 240, 300 };
    static readonly float[] Cost = { 100000, 250000, 150000, 60000 }; // light, heavy, salvage, buggy (issue #32: money x1000)
    static readonly bool[] AtWorkshop = { false, true, false, false };
    const float WorkshopCost = 300000, UpgradeCost = 200000, GunTurretCost = 150000, RocketTurretCost = 200000;
    const float ArtilleryCost = 450000, RackCost = 200000, ArtyMax = 1, UpgradeFrom = 240; // story 01
    const float MortarCost = 80000, MortarScale = 4; // issue #139
    const float LynxCost = 90000, LynxScale = 4; // issue #140

    Worker worker;
    System.Random rng;

    void Start()
    {
        worker = new Worker(ModelLoader.Load(modelAsset), BackendType.CPU);
        rng = new System.Random(seed);
    }

    void OnDestroy() => worker?.Dispose();

    static float Clamp(float v) => float.IsNaN(v) ? 0 : Mathf.Clamp01(v);
    static float Recently(float now, float at, float win) => Clamp(1 - (now - at) / win);
    static float B(bool v) => v ? 1 : 0;
    static bool Afford(float money, float cost) => money >= cost; // money is a whole number

    /// <summary>The observation vector, ai/ai_schema.json order: 68 facts, then the 15 valid_* bits (Mask without Wait): 83 values.</summary>
    public static float[] Observe(BotFacts f, bool[] mask)
    {
        var v = new System.Collections.Generic.List<float> { f.money / 1000000, f.now / MatchTime };
        foreach (var s in Phases) v.Add(B(f.now >= s));
        v.Add(f.hqHp); v.Add(f.foeHqHp);
        for (int k = 0; k < 4; k++) v.Add(f.own[k] / CountScale);
        for (int k = 0; k < 4; k++) v.Add(f.foe[k] / CountScale);
        v.Add(B(f.pending > 0)); v.Add((UnitCap - f.live - f.pending) / UnitCap);
        v.Add(f.fighting / CountScale); v.Add(f.combat / CountScale);
        v.Add(f.hp + f.foeHp > 0 ? f.hp / (f.hp + f.foeHp) : 0.5f); v.Add(B(f.foeGuns > f.combat));
        v.Add(!f.hasWorkshop ? 0 : f.wsBuilt >= 1 ? 1 : 0.5f); v.Add(f.hasWorkshop ? f.wsLevel / 2f : 0); v.Add(B(f.hasWorkshop && f.wsUpgrading));
        v.Add(B(!f.hasWorkshop && !float.IsNegativeInfinity(f.wsHadAt) && f.now - f.wsHadAt > SaveHold)); v.Add(B(f.siteless));
        v.Add(f.turrets / TurretCap); v.Add(B(f.foeWsSeen)); v.Add(f.foeBuildingsSeen / 5f);
        v.Add(Recently(f.now, f.threatAt, ThreatFor)); v.Add(B(f.raiderNear)); v.Add(Recently(f.now, f.hqHurtAt, Recent));
        v.Add(B(Mathf.Max(f.hqHurtAt, f.wsHurtAt) > f.lastMacroAt)); v.Add((f.defendUntil - f.now) / DefendFor); v.Add(B(f.striking));
        v.Add(Recently(f.now, f.heavySeenAt, Recent)); v.Add(B(f.everSalvage)); v.Add(f.wrecks / 5f); v.Add(B(f.now >= f.buggyAt)); v.Add(f.idleScouts / BuggyMax);
        float free = f.money - f.owed;
        for (int k = 0; k < 4; k++) v.Add(B(Afford(free, Cost[k])));
        for (int k = 0; k < 4; k++) v.Add(B(Afford(free - Spare, Cost[k])));
        v.Add(B(f.money >= WorkshopCost)); v.Add(B(free - Spare >= UpgradeCost)); v.Add(B(free - Spare >= GunTurretCost)); v.Add(B(free - Spare >= RocketTurretCost));
        v.Add(f.ownArtillery / ArtyMax); v.Add(f.foeArtillery / 2f); v.Add(B(f.artyReady > 0)); v.Add(B(Afford(free, ArtilleryCost)));
        v.Add(B(free >= UpgradeCost + ArtilleryCost)); v.Add(B(free - Spare >= RackCost)); v.Add(B(f.hasWorkshop && f.wsLevel >= 3)); v.Add(Recently(f.now, f.threatAt, Recent)); v.Add(B(f.artyGroup));
        v.Add(f.ownMortar / MortarScale); v.Add(f.foeMortar / MortarScale); v.Add(B(Afford(free, MortarCost))); v.Add(B(f.foeBadgerSeen));
        v.Add(f.ownLynx / LynxScale); v.Add(B(Afford(free, LynxCost)));
        for (int i = 1; i < mask.Length; i++) v.Add(B(mask[i]));
        return v.Select(Clamp).ToArray();
    }

    /// <summary>Which actions are valid now (BotAction order); Wait always is. Same rules as bot_brain.js maskOf.</summary>
    public static bool[] Mask(BotFacts f)
    {
        float free = f.money - f.owed;
        bool room = f.pending == 0 && f.live + f.pending < UnitCap;
        bool Buy(int k) => room && Afford(free, Cost[k]) && (AtWorkshop[k] ? (f.hasWorkshop && f.wsBuilt >= 1 ? f.wsLevel : 0) >= 1 : f.hqHp > 0)
            && !(k == 2 && f.own[2] >= SalvageMax) && !(k == 3 && (f.own[3] >= BuggyMax || f.now < f.buggyAt));
        bool upgradable = f.hasWorkshop && f.wsBuilt >= 1 && !f.wsUpgrading && f.now >= f.upgradeAt && f.now >= UpgradeFrom;
        bool Turret(float cost) => f.hqHp > 0 && f.turrets < TurretCap && free >= cost && f.now >= f.placeAt && !f.placing;
        return new[] {
            true, Buy(0), Buy(1), Buy(2), Buy(3),
            !f.hasWorkshop && f.hqHp > 0 && free >= WorkshopCost && f.now >= f.placeAt && !f.placing,
            upgradable && (f.wsLevel == 1 ? f.needsLevel2 && free >= UpgradeCost : f.wsLevel == 2 && f.ownArtillery > 0 && free >= RackCost), // level 2, or the Rocket rack
            Turret(GunTurretCost), Turret(RocketTurretCost),
            f.fighting > 0 && f.raiderNear && f.now < Mathf.Max(f.hqHurtAt, f.wsHurtAt) + DefendFor && f.now >= f.defendUntil,
            !f.striking && f.fighting >= 2 && f.strikeable,
            f.idleScouts > 0,
            room && Afford(free, ArtilleryCost) && (f.hasWorkshop && f.wsBuilt >= 1 ? f.wsLevel : 0) >= 2 && !f.noArtillery && f.ownArtillery < ArtyMax,
            !f.noArtillery && f.artyReady > 0,
            room && Afford(free, MortarCost) && f.hqHp > 0, // the Beetle, bought at the HQ
            room && Afford(free, LynxCost) && f.hqHp > 0, // the Lynx, bought at the HQ (issue #140)
        };
    }

    /// <summary>One macro decision: run the model, mask, sample with the temperature (log p / T, renormalised).</summary>
    public BotAction Decide(BotFacts f)
    {
        bool[] mask = Mask(f);
        float[] obs = Observe(f, mask);
        using var input = new Tensor<float>(new TensorShape(1, obs.Length), obs);
        worker.Schedule(input);
        using var output = (worker.PeekOutput("action_probs") as Tensor<float>).ReadbackAndClone();
        float[] p = output.DownloadToArray();
        double max = double.NegativeInfinity, sum = 0;
        var w = new double[p.Length];
        for (int i = 0; i < p.Length; i++) if (mask[i]) max = Math.Max(max, Math.Log(Math.Max(p[i], 1e-30)) / temperature);
        for (int i = 0; i < p.Length; i++) if (mask[i]) sum += w[i] = Math.Exp(Math.Log(Math.Max(p[i], 1e-30)) / temperature - max);
        double r = rng.NextDouble() * sum;
        for (int i = 0; i < p.Length; i++) if (mask[i] && (r -= w[i]) < 0) return (BotAction)i;
        return BotAction.Wait;
    }
}
