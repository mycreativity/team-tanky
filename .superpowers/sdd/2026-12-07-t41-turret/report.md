# t41 Hornet turret

- Damage 20 (RULES.hq.defence.damage), reload unchanged (2.5). New rule `arc` 0.3 (apex = arc * horizontal distance), with admin text and limit.
- Sim: fireShell takes `rule.arc`; shell `arc` (apex m), flight = arcLength / shellSpeed (combat.js shellAt/arcLength, 32 chords). Shot event and protocol shell tuple carry `arc` (10th element, old tuples decode as 0).
- View: tracerAt follows the parabola; rockets shed smoke puffs and a small flame (combat_view.js rocketTrail).
- Turret: procedural pedestal + head with six tubes in base_view.js (side paint, accent stripe), yaw 6 rad/s, pitch from the launch slope, 0.45 m recoil on launch; the model's old launcher part is no longer drawn. Same path online (shot events).
- Shots: turret.png (idle), rocket_arc.png (rocket about half way, smoke trail).
- Balance (`--bots 30`, island_03): before wins 9/20, base 15, damage 14, draw 1; after wins 11/17, base 8, damage 20, draw 2.
