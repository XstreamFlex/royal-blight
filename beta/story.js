// Evermarch v24 — STORY MODE foundation: save system, region map, data-driven mission engine, Chapter 1.
// Loaded after the main game script; talks to it through the shared globals (state, Unit, startMatch, ...)
// and a handful of hooks guarded by `window.Story && Story.active` in index.html.
(function () {
  'use strict';
  // ------------------------------------------------------------------ SAVE (localStorage, versioned)
  const SAVE_KEY = 'royalBlight.story', SAVE_V = 2;   // v27: v2 = illustrated map + new color rules (mapV)
  const freshSave = () => ({ rc: cleanRc({}),  v: SAVE_V, gold: 0, xp: 0, missions: {}, unlocks: ['pawn:sword', 'archer:short', 'worker', 'turret'], seen: [], created: Date.now(), mapV: 2, diff: 'normal', up: {}, power: null, replayStory: false, a3v: 5 });
  function cleanUp(u) {   // v31 region upgrades { region: { mines, walls, barracks, hall } }, 0..3 each
    const o = {}; if (!u || typeof u !== 'object') return o;
    for (const [r, t] of Object.entries(u)) { if (!/^[a-z]{3,12}$/.test(r) || !t) continue; o[r] = {}; for (const k of ['mines', 'walls', 'barracks', 'hall']) o[r][k] = Math.max(0, Math.min(3, t[k] | 0)); }
    return o;
  }
  function migrate(s) {
    if (!s || typeof s !== 'object') return freshSave();
    const f = freshSave();
    const out = { v: SAVE_V, gold: Math.max(0, Math.floor(+s.gold || 0)), xp: Math.max(0, Math.floor(+s.xp || 0)),
      missions: {}, unlocks: Array.isArray(s.unlocks) ? [...new Set(s.unlocks.filter(x => typeof x === 'string').map(x => x === 'hero:bram' ? 'hero:torvald' : x))].slice(0, 500) : f.unlocks,   /* v39.20 Bram -> Torvald */ heroPick: ['default', 'archer', 'brute', 'magic'].includes(s.heroPick) ? s.heroPick : 'default',
      seen: Array.isArray(s.seen) ? s.seen.filter(x => typeof x === 'string').slice(0, 500) : [], created: +s.created || Date.now(),
      diff: ['easy', 'normal', 'hard', 'veryhard'].includes(s.diff) ? s.diff : 'normal', vh: Array.isArray(s.vh) ? s.vh.filter(n => n > 0 && n < 10) : [], mapV: 2, replayStory: !!s.replayStory, cineAll: !!s.cineAll, power: typeof s.power === 'string' ? s.power : null, up: cleanUp(s.up), migratedFrom: (s.v | 0) < 2 ? (s.v | 0) || 1 : (s.migratedFrom || 0) };   // v1 -> v2: progress is derived from wins, so nothing is lost
    f.unlocks.forEach(u => { if (!out.unlocks.includes(u)) out.unlocks.push(u); });
    if (s.missions && typeof s.missions === 'object') for (const [id, m] of Object.entries(s.missions)) {
      if (!/^[A-Z0-9_]{2,8}$/.test(id) || !m) continue;
      out.missions[id] = { stars: Math.max(0, Math.min(3, m.stars | 0)), wins: Math.max(0, m.wins | 0), plays: Math.max(0, m.plays | 0), best: +m.best || 0, starSet: Array.isArray(m.starSet) ? m.starSet.slice(0, 3).map(Boolean) : [false, false, false] };
    }
    // v39.13 Act 3 v5 migration: the 8 placeholder Northcrag missions became 5. Old records are kept in legacyA3 (never deleted),
    // progress is carried to the matching new mission (best of), and M22-M24 are freed for Act 4.
    if (s.a3v === 5) { out.a3v = 5; if (s.legacyA3 && typeof s.legacyA3 === 'object') out.legacyA3 = s.legacyA3; }
    else { const OLD2NEW = { M17: 'M17', M18: 'M17', M19: 'M18', M20: 'M19', M21: 'M20', M22: 'M20', M23: 'M20', M24: 'M21' }, old = {};
      for (const k of Object.keys(OLD2NEW)) if (out.missions[k]) { old[k] = out.missions[k]; delete out.missions[k]; }
      for (const [k, r] of Object.entries(old)) { const n = OLD2NEW[k], t = out.missions[n] || { stars: 0, wins: 0, plays: 0, best: 0, starSet: [false, false, false] };
        out.missions[n] = { stars: Math.max(t.stars, r.stars), wins: Math.max(t.wins, r.wins), plays: t.plays + r.plays, best: Math.max(t.best, r.best), starSet: t.starSet.map((b, i) => b || !!r.starSet[i]) }; }
      if (Object.keys(old).length) out.legacyA3 = old; out.a3v = 5; }
    out.rc = cleanRc(s.rc, out);
    return out;
  }
  // v39 Reclamation: SAVE.rc (backwards-compatible; old saves get grain/wood/metal back-paid from their wins at Normal rates)
  const RC_RES = ['grain', 'wood', 'metal'], RC_DM = { easy: 1, normal: 2, hard: 3, veryhard: 4 };
  const rcActRes = id => { const n = +(/^M(\d\d)$/.exec(id) || [])[1]; return !n ? null : n <= 7 ? 'grain' : n <= 16 ? 'wood' : n <= 24 ? 'metal' : null; };
  function cleanRc(r, sv) {
    const n = (v, hi) => Math.max(0, Math.min(hi, Math.floor(+v || 0)));
    const o = { res: { grain: 0, wood: 0, metal: 0 }, br: { ram: 0, siege: 0, arcane: 0, army: 0 }, up: { caps: 0, hp: 0, atk: 0, cd: 0 }, forts: {}, abil: [], perks: [], seen: [], wounded: { inf: 0, archer: 0, brute: 0, wiz: 0 } };
    if (!r || typeof r !== 'object') {   // first load on v39: back-pay story wins (first clear 20 + 10 per star, Normal rates)
      for (const [id, m] of Object.entries((sv && sv.missions) || {})) { const k = rcActRes(id); if (k && m.wins) o.res[k] += 20 + 10 * (m.stars | 0); }
      return o;
    }
    if (r.res) RC_RES.forEach(k => o.res[k] = n(r.res[k], 1e6));
    if (r.br) for (const k in o.br) o.br[k] = n(r.br[k], 9);
    if (r.up) for (const k in o.up) o.up[k] = n(r.up[k], 3);
    if (r.forts && typeof r.forts === 'object') for (const [k, f] of Object.entries(r.forts)) if (/^[1-9]$/.test(k) && f) o.forts[k] = { clears: n(f.clears, 1e4), best: n(f.best, 999), stars: n(f.stars, 3) };
    if (r.wounded) for (const k in o.wounded) o.wounded[k] = n(r.wounded[k], 99);   // v39.6 fallen draftees
    ['abil', 'perks', 'seen'].forEach(k => { if (Array.isArray(r[k])) o[k] = r[k].filter(x => typeof x === 'string' && x.length < 24).slice(0, 50); });
    return o;
  }
  let SAVE = (() => { try { return migrate(JSON.parse(localStorage.getItem(SAVE_KEY))); } catch (e) { return freshSave(); } })();
  function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch (e) {} }
  function exportSave() { return 'RB1.' + btoa(unescape(encodeURIComponent(JSON.stringify(SAVE)))); }
  function importSave(str) {
    try {
      str = String(str || '').trim(); if (!str.startsWith('RB1.')) throw new Error('not a ' + (window.RB_TITLE || 'Paradale: Dark March') + ' save');
      const obj = JSON.parse(decodeURIComponent(escape(atob(str.slice(4)))));
      if (!obj || obj.v > SAVE_V) throw new Error('save from a newer version');
      SAVE = migrate(obj); persist(); return true;
    } catch (e) { return e.message || 'invalid save'; }
  }
  const vhOpen = act => (SAVE.vh || []).includes(act);   // v38 Very Hard: unlocked per act by beating its final mission on Hard
  const level = () => 1 + Math.floor(Math.sqrt(SAVE.xp / 60));          // XP level (shop gating later)

  // ------------------------------------------------------------------ WORLD DATA (from STORY_BIBLE.md)
  const G = { G1: 100, G2: 150, G3: 250, G4: 400, G5: 600 }, X = { X1: 50, X2: 80, X3: 120 };
  const REGIONS = {
    paradale:  { name: 'Paradale',  ruler: 'King Rufus', dir: 'center', pos: [50, 47], missions: ['P0'], hub: true, cards: [] },
    eastmarch: { name: 'Eastmarch', ruler: 'King Felix', dir: 'east', pos: [84, 52], missions: ['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07'],
                 cards: [['map:farmland', '\u{1F33E}', 'Burning Farmland map'], ['pawn:shield', '\u{1F6E1}', 'Sword & Shield pawn'], ['army:green', '\u{1F49A}', 'Green Army + King Felix'], ['archer:flame', '\u{1F525}', 'Flame Arrow archer'], ['hero:cavalier', '\u{1F40E}', 'The Cavalier']] },
    westreach: { name: 'Westreach', ruler: 'King Glade', dir: 'west', pos: [16, 50], act: 2, missions: ['M08', 'M09', 'M10', 'M11', 'M12', 'M13', 'M14', 'M15', 'M16'],
                 cards: [['power:fallback', '\u{1F4EF}', 'Fall Back order'], ['wizard:priest', '\u271A', 'Priest Wizard'], ['pawn:shield', '\u{1F6E1}', 'Sword & Shield pawn'], ['brute:light', '\u{1F4A8}', 'Light Armor brute'], ['archer:long', '\u{1F3F9}', 'Longbow'], ['power:shieldwall', '\u{1F6E1}', 'Shield Wall order'], ['army:yellow', '\u{1F49B}', 'Yellow Army + King Glade']] },
    northcrag: { name: 'Northcrag', ruler: 'Light Keeper Cline', dir: 'north', pos: [50, 15], act: 3, missions: ['M17', 'M18', 'M19', 'M20', 'M21', 'M22', 'M23', 'M24'], skeleton: true, cards: [['map:pass', '\u26F0', '?']] },
    southmire: { name: 'Southmire', ruler: 'General Drevlar', dir: 'south', pos: [50, 83], missions: [], count: 8, soon: true, cards: [['map:swamp', '\u{1F480}', '?']] }
  };
  // Mission definitions. Engine keys:
  //  ai {level, strat, income, think}, gold (start), cards (allowed player cards), cap (max player army), map,
  //  objectives: [{k:'nexus'} | {k:'hold', zones:[{y,h,name}], secs, mode:'sequence'} | {k:'defend', zone, secs, maxEnemy}
  //   | {k:'gold', target} | {k:'survive', secs, reinforce} | {k:'deadline', secs} | {k:'rescue', cages:[{y, unit, n, name}]}
  //   | {k:'evac', count, every, lossMax} | {k:'intercept', count, need, every} | {k:'escort', count, need, every}
  //   | {k:'protect', structs:[{x,y,hp,name}], lossMax} | {k:'beacons', ys} | {k:'vip', hp, name}],
  //  hazards: [{k:'fireline', every, warn, dur, dps}], boss {...}, stars: [desc,desc,desc] + starFns.
  // v35.9 per-mission unit restriction. Entries: 'worker', 'turret', 'pawn:<variant>', 'archer:<variant>', 'brute:<variant>',
  //  'wizard:<variant>', 'hero:<type>'. Card bar + story loadout only allow what is listed. Act 1 = BASIC units only
  //  (base variant of each slot, Royal Blue only, no Necromancer faction, no alternate armor/weapon units).
  const A1_BASIC = ['worker', 'turret', 'pawn:sword', 'archer:short', 'brute:base', 'wizard:battle', 'hero:cavalier'];
  const A1 = {   // v35.9 Act 1 teaching order (data only: reorder/redesign missions by editing these lists)
    P0:  ['worker', 'turret', 'pawn:sword', 'archer:short'],                         // controls
    // v36.4 Ian's roster order (Cut's tut_mXX_roster lines). Free pawn waves still march in every mission (no card).
    M01: ['worker', 'archer:short'],                                                  // v38.3 Ian: miners + archer training (gold + kill a miner)
    M02: ['worker', 'pawn:sword', 'archer:short', 'wizard:battle', 'brute:base'],    // v38.3 Ian: main tutorial: batching, combos, counters
    M03: ['worker', 'wizard:battle', 'archer:short'],                                 // wizards + archers
    M04: ['worker', 'brute:base', 'archer:short', 'wizard:battle', 'hero:cavalier'],  // brutes + archers + wizards + Outrider
    M05: ['worker', 'brute:base', 'archer:short', 'wizard:battle', 'turret'],   // v37.4 no Outrider hero in M05   // M04 + turrets
    M06: A1_BASIC, M07: A1_BASIC                                                      // all basic units
  };
  const M01_GOLD = 450;   // v37.4 Ian: 450 (was 900)
  const M01_GOLD_OLD = 900;   // v36.4 tuned by bot run (see report)
  const M = {
    P0: { region: 'paradale', allowedUnits: A1.P0, act: 1, name: 'Festival of Lanterns', type: 'STD + LIM', map: 'arena', gold: 150, reward: ['G1', 'X1'],
      ai: { level: 'easy', strat: 'balanced', income: 0.55 }, cards: ['worker', 'archers', 'turret'], enemy: 'drill',
      brief: 'The Festival of Lanterns: a thousand years since the clans of light marched together. The crowd wants a show. General Garrow\u2019s practice squad holds the far end of the Royal Arena. March past the three pact lanterns to light them (Eastmarch, Westreach, Northcrag), then break the practice nexus. Nobody gets hurt. Garrow promised.',
      tips: ['Pawns march every 15s for free.', 'Tap ARCHER to add archers to every 2nd wave.', 'Workers mine gold. SAFE pays little, FAR pays most but sits near the enemy.', 'A TURRET (250g) taunts nearby enemies.'],
      objectives: [{ k: 'nexus' }, { k: 'beacons', ys: [1560, 1110, 660], name: 'Lanterns' }],
      stars: ['Win the drill', 'Nexus above 50%', 'Light all 3 lanterns'],
      before: [['Ruphene', 'Three lanterns, lit from mine. Like the clans did. Make it pretty, brother.'], ['Rufus', 'Felix brought wheat, Glade brought books. Cline\u2019s on the wall at Highwatch again. He\u2019s the Light Keeper, Ru. Somebody has to watch the pass.'], ['Ruphene', 'I married him, Rufus. I know where he is.'], ['Vesper', 'General Garrow\u2019s squad is ready, Majesty. Give them a show.'], ['Garrow', 'My soldiers are instructed to lose gracefully. Within reason.'], ['Garrow', 'A thousand years of peace, and they made me a drill captain.']],
      after: [['Vesper', 'A fine show, Majesty. The crowd\u2019s still cheering, and the feast is just starting. King Felix is saving you a seat at the high table.'], ['Rufus', 'Then let\u2019s not keep him waiting. Bring the gifts!'], ['Garrow', 'Enjoy the lanterns, lad. Something\u2019s off with Felix\u2019s birds. I\u2019ll check the Loft at dawn.']],
      cut: ['prologue_lanterns', 'prologue_contact_lost'] },
    M01: { region: 'eastmarch', allowedUnits: A1.M01, act: 1, name: 'Smoke on the Horizon', type: 'STD', map: 'farmland', gold: 120, reward: ['G1', 'X1'], par: 420,
      ai: { level: 'easy', strat: 'balanced', income: 0.45 },
      brief: 'Felix\u2019s threat came true. Three days\u2019 ride east, at dawn. Felix\u2019s Green Army is burning the haystacks of Eastmarch. Mine the gold, train archers, and take out at least one of Felix\u2019s miners. Gold wins wars.',
      // v36.4 miners-only: win by banking gold. Garrow's free pawn waves hold the lane; nexusFloor keeps the mission from being lost unfairly.
      objectives: [{ k: 'gold', target: M01_GOLD, solo: true }, { k: 'minerKill', count: 1 }], noNexusWin: true, nexusFloor: 0.4, redFloor: 0.3,   // v38.3: no free ally waves (off autopilot)
      stars: ['Bank the gold', 'Nexus above 50%', 'Win under 7:00 (par)'],
      before: [['Vesper', 'He\u2019ll start with the western rows, Majesty. His father did, in the border fires. I pulled the old war letters last night.'], ['Garrow', 'Aye. Burned west to east, with the wind behind him.'], ['Rufus', 'Felix planted half those rows himself. Why burn them?']],
      after: [['Rufus', 'Felix\u2026 the letter. Tell me someone forged it.'], ['Felix', 'I wrote every word.'], ['Rufus', 'Why? I forgave your tithe!'], ['Felix', 'In front of every king at that table. Like a beggar. Never again, Rufus.']], cut: ['ch1_m01_briefing', 'ch1_m01_red_eyes'] },
    M02: { region: 'eastmarch', allowedUnits: A1.M02, act: 1, name: 'Save the Harvest', type: 'EVAC', map: 'farmland', gold: 150, reward: ['G1', 'X1'], unlock: [],
      ai: { level: 'normal', strat: 'balanced', income: 0.6 },
      brief: 'Noon. Smoke over the rows. Farmers are running toward your lines with what they could carry. Bring them home; lose no more than 3. Pawns shield them, archers cover them.',
      objectives: [{ k: 'evac', count: 10, every: 8, lossMax: 3, fromY: 1180, name: 'Farmers' }], noNexusWin: true,
      stars: ['Evacuate the farmers', 'Lose at most 1 farmer', 'Lose zero farmers'],
      before: [['Rufus', 'Farmers first. Fields can wait.'], ['Garrow', 'Fields can\u2019t run, Majesty. Farmers can. Cover them.']], after: [['Tam', 'I\u2019m Tam. My shield\u2019s yours. The fire took the rest.'], ['Rufus', 'Then I\u2019ll carry it until you want it back.']], cut: ['ch1_m02_farmers'] },
    M03: { region: 'eastmarch', allowedUnits: A1.M03, act: 1, name: 'Fire-Oil Wagons', type: 'INT', map: 'farmland', gold: 180, reward: ['G2', 'X1'], unlock: [],
      ai: { level: 'normal', strat: 'balanced', income: 0.7 },
      brief: 'Dusk. Garrow\u2019s outriders say the oil wagons come up the east road when the light goes. Eight are hauling fire-oil to Felix\u2019s archers. Stop at least 6. Wizard fire bursts wagons and anything bunched around them.',
      objectives: [{ k: 'intercept', count: 8, need: 6, every: 20, name: 'Wagons' }], noNexusWin: true,
      stars: ['Destroy 6 wagons', 'Destroy 7 wagons', 'Destroy all 8'],
      before: [['Garrow', 'Eight wagons at dusk. My riders counted them three nights running.']], after: [['Rufus', 'No more fire for his arrows tonight.'], ['Garrow', 'Or ever, ideally.']], cut: ['ch1_m03_wagons'] },
    M04: { region: 'eastmarch', allowedUnits: A1.M04, act: 1, name: 'Recapture the Farms', type: 'ATK + CUR', map: 'farmland', gold: 180, reward: ['G2', 'X1'], unlock: ['hero:cavalier', 'bonus:worker_east'], heroTrial: true,
      ai: { level: 'normal', strat: 'turtle', income: 0.85 },
      brief: 'Next morning. Ash where the wheat was. Take back the farmsteads one at a time. Watch the fire-lines.',
      objectives: [{ k: 'hold', name: 'Farmsteads', guards: true, secs: 14, mode: 'sequence', pay: 60, zones: [{ y: 1420, h: 80, name: 'South farm' }, { y: 1110, h: 80, name: 'Mill farm' }, { y: 800, h: 80, name: 'East farm' }] }],
      hazards: [{ k: 'fireline', every: 16, warn: 2.2, dur: 4, dps: 14, h: 46 }], noNexusWin: true, timeLimit: 900,
      stars: ['Recapture all 3 farms', 'Nexus above 50%', 'No farm lost, under 4:00'],
      before: [['Garrow', 'South farm\u2019s barely guarded.'], ['Vesper', 'Then start there, Majesty.'], ['Garrow', 'Take my best rider. I\u2019ll find Felix\u2019s camp at first light.']], after: [['Rufus', 'One field at a time.']], cut: ['ch1_m04_fields_reclaimed'] },
    M05: { region: 'eastmarch', allowedUnits: A1.M05, act: 1, name: 'Windmill Ridge', type: 'DEF', map: 'farmland', gold: 260, reward: ['G2', 'X2'], unlock: [],
      ai: { level: 'normal', strat: 'push', income: 1.0 },
      brief: 'Night wind from the east. Garrow rode out at first light and hasn\u2019t come back. The windmill on the ridge is Eastmarch\u2019s signal beacon. Hold it until the wind turns and the fire is lit.',
      objectives: [{ k: 'defend', zone: { y: 1460, h: 110, name: 'Windmill' }, secs: 240, maxEnemy: 25 }], hazards: [{ k: 'fireline', every: 22, warn: 2.2, dur: 3, dps: 10, h: 40, minY: 1250, maxY: 1700 }],
      noNexusWin: true, stars: ['Hold the windmill', 'Enemy holds it under 10s', 'Lose no turrets'],
      before: [['Rufus', 'If the windmill burns, the whole valley starves.'], ['Vesper', 'And Garrow, Majesty?'], ['Rufus', 'Garrow can take care of himself. The mill can\u2019t.']], after: [['Farmer', 'Fire\u2019s out. Mill\u2019s still turning.'], ['Rufus', 'Good. Now let\u2019s find my general.'], ['Vesper', 'The beacon is burning, Majesty. Paradale will see it by morning.']], cut: ['ch1_m05_windmill'] },
    M06: { region: 'eastmarch', allowedUnits: A1.M06, act: 1, name: 'The Cavalier\u2019s Charge', type: 'RSC', map: 'farmland', gold: 220, reward: ['G2', 'X2'], unlock: [],
      ai: { level: 'normal', strat: 'pulse', income: 1.0 },
      brief: 'Day four. As usual, General Garrow rode ahead to scout Felix\u2019s camp. He didn\u2019t ride back. Push to his jail-wagon, free him, then break the nexus.',
      objectives: [{ k: 'rescue', cages: [{ y: 760, hero: true, name: 'General Garrow' }] }, { k: 'nexus' }],
      stars: ['Win', 'Free Garrow', 'The Cavalier lands 3 jousts'],
      before: [['Vesper', 'Garrow always did ride too far ahead.'], ['Rufus', 'So nobody else has to.'], ['Vesper', 'I\u2019d trust him with my life.']], after: [['Garrow', 'I meant to get captured. Tactically. \u2026Mostly.'], ['Garrow', 'I went alone. One of Felix\u2019s own riders swore he wanted to talk. I believed him.', 'M06_a1_garrow'], ['Garrow', 'Felix cries in his tent. Every night. Holds that amulet like it\u2019s choking him.']], cut: ['ch1_m06_garrow'] },
    M07: { region: 'eastmarch', allowedUnits: A1.M07, act: 1, name: 'BOSS: The Scorched King', type: 'BOSS + CUR', map: 'farmland', gold: 260, reward: ['G3', 'X2'], unlock: ['region:eastmarch', 'pawn:shield', 'army:green', 'archer:flame'], final: true,
      ai: { level: 'normal', strat: 'balanced', income: 1.1 },
      brief: 'The fourth night. Felix takes the field himself. His nexus is shielded while he stands; break him three times as he falls back to his fortress. Free him. Don\u2019t kill him.',
      objectives: [{ k: 'boss', name: 'King Felix' }, { k: 'nexus' }],
      boss: { hp: 1000, atk: 30, range: 170, interval: 1.2, speed: 24, y: 300 },
      stars: ['Defeat Felix', 'Nexus above 50%', 'Nexus never below 75%'],
      before: [['Felix', 'You want my fields? Come and take the ashes.'], ['Rufus', 'I don\u2019t want your fields, Felix. I want my friend.']],
      after: [['Felix', 'Rufus\u2026 I wrote it. I meant it, while I wrote it. And I burned everything.'], ['Rufus', 'Fields grow back. You\u2019re home now.'], ['Vesper', 'He\u2019s home, Majesty. You brought him home.'], ['Garrow', 'I\u2019ll send word to the Loft. They can pin Eastmarch green.'], ['Felix', 'Send a bird home for me, Chancellor.'], ['Vesper', 'Tonight, Your Majesty. First bird out.']],
      cut: ['ch1_m07_apology', 'ch1_m07_cliffhanger'] }
  };

  // ------------------------------------------------------------------ v38 ACT 2 (Westreach) + ACT 3 skeleton (Northcrag)
  // Foundation only. Story text is placeholder (TODO_CUT); media is listed in /workspace/shared/act2_media_manifest.md.
  // teach = variant featured (listed first in the roster); A2 roster = Act 1 basics + teach + every variant already unlocked.
  const TC = (who, t) => [who, 'TODO_CUT: ' + t];
  const a2 = (o) => Object.assign({ region: 'westreach', act: 2, map: 'arena', reward: ['G3', 'X2'], enemyArmy: 'yellow',
    stars: ['Win the mission', 'Nexus above 50%', 'Nexus never below 75%'] }, o);
  Object.assign(M, {
    M08: a2({ needs: 'M07', name: 'Ink and Ashes', type: 'STD', gold: 200, reward: ['G2', 'X2'], ai: { level: 'normal', strat: 'balanced', income: 0.8 }, unlock: ['power:fallback'], power: 'fallback',
      brief: 'TODO_CUT: Westreach burns. The treasury opens and the King\u2019s horn sounds Fall Back for the first time.', objectives: [{ k: 'nexus' }],
      tips: ['NEW: King Power FALL BACK. Your front line drops back to join the next wave behind it; everyone else keeps marching.', 'Between missions, spend treasury gold in the SHOP.'],
      before: [TC('Ruphene', 'joins the march (stubborn line)'), TC('Rufus', 'horn intro')], after: [TC('Vesper', 'treasury line: Felix\u2019s grain wagons pay the first income')] }),
    M09: a2({ name: 'Scholars in the Stacks', type: 'RSC', gold: 220, ai: { level: 'normal', strat: 'balanced', income: 0.85 }, teach: ['wizard:priest'], unlock: ['wizard:priest'],
      brief: 'TODO_CUT: Rescue the scholars. They fight as Priest Wizards: keep healers behind the line.',
      objectives: [{ k: 'nexus' }, { k: 'rescue', cages: [{ y: 1150, unit: 'wizard', n: 2, name: 'East stacks' }, { y: 820, unit: 'wizard', n: 2, name: 'Poetry section' }] }],
      stars: ['Win the mission', 'Rescue both scholar groups', 'Nexus never below 75%'], before: [TC('Garrow', 'poetry section joke')], after: [TC('Scholar', 'thanks')] }),
    M10: a2({ name: 'The Yellow Wall', type: 'SIEGE', gold: 240, ai: { level: 'normal', strat: 'turtle', income: 0.95 }, teach: ['archer:flame'], unlock: ['kit:barrier'],
      brief: 'TODO_CUT: Glade stacked the bookshelf gate. Flame Archers burn structures: focus fire.', objectives: [{ k: 'nexus' }], redCore: 1.35,
      before: [TC('Glade', 'grievance from the gate')], after: [TC('Tobb', 'If Glade can stack shelves, so can Tobb')] }),
    M11: a2({ name: 'Protect the Libraries', type: 'DEF', gold: 260, ai: { level: 'normal', strat: 'rush', income: 1.0 }, teach: ['pawn:shield'], unlock: ['pawn:shield'],
      brief: 'TODO_CUT: The last three libraries. Hold until help arrives.',
      objectives: [{ k: 'survive', secs: 210 }, { k: 'protect', structs: [{ y: 1500, hp: 700, name: 'Archive' }, { y: 1300, x: LANE_X - 70, hp: 600, name: 'Map Room' }, { y: 1100, hp: 600, name: 'Reading Hall' }], lossMax: 1 }],
      stars: ['Survive', 'Lose no more than 1 library', 'Nexus never below 75%'], before: [TC('Vesper', 'last shelves')], after: [TC('Ruphene', 'Archive survives')] }),
    M12: a2({ name: 'Ruphene\u2019s Errand', type: 'VIP', gold: 260, ai: { level: 'normal', strat: 'balanced', income: 1.0 }, teach: ['brute:light'], unlock: ['brute:light', 'power:rush'], power: 'rush',
      brief: 'TODO_CUT: Escort Ruphene to the Archive gate. NEW: King Power RUSH (fast, weaker hits) covers a push.',
      objectives: [{ k: 'vip', hp: 520, speed: 16, name: 'Ruphene' }], before: [TC('Ruphene', 'the page')], after: [TC('Rufus', 'Ember Shard page')] }),
    M13: a2({ name: 'Brute Force', type: 'SKILL CHECK', gold: 260, ai: { level: 'hard', strat: 'push', income: 1.0 }, teach: ['archer:long'], unlock: ['archer:long'], enemyLoadout: { brute: 'heavy' },
      brief: 'TODO_CUT: Skill check. Heavy brutes. Kite them with Longbows and focus fire.', objectives: [{ k: 'nexus' }],
      stars: ['Win the mission', 'Lose no turret', 'Nexus never below 75%'], tips: ['Archers outrange brutes: keep your front line short and let them shoot.'],
      before: [TC('Garrow', 'Kite what, sir?')], after: [TC('Garrow', 'payoff')] }),
    M14: a2({ name: 'The Ink Flood', type: 'SURGE', gold: 900, noWorkers: true, unlock: ['power:shieldwall'], power: 'shieldwall', ai: { level: 'normal', strat: 'rush', income: 1.25 },
      brief: 'TODO_CUT: The dams break. No miners: a fixed war chest. Survive three surges.', objectives: [{ k: 'survive', secs: 180 }],
      tips: ['Repetition breaker: no gold income. Spend the chest wisely.'], before: [TC('Glade', 'breaks the canal dams')], after: [TC('Vesper', 'ink and fire')] }),
    M15: a2({ name: 'The Magister\u2019s Ward', type: 'RNF+', gold: 280, ai: { level: 'hard', strat: 'balanced', income: 1.0 },
      brief: 'TODO_CUT: Ember Quill raises the Great Ward. Hold the ward zone until reinforcements arrive.',
      objectives: [{ k: 'survive', secs: 200 }, { k: 'defend', zone: { y: 1400, h: 110, name: 'Ward' }, secs: 200, maxEnemy: 30 }],
      before: [TC('Ember Quill', 'Only I can open it now')], after: [TC('Ember Quill', 'joins (hero TODO)')] }),
    M16: a2({ name: 'BOSS: The Page-Breaker', type: 'BOSS', gold: 300, reward: ['G4', 'X3'], final: true, ai: { level: 'hard', strat: 'balanced', income: 1.05 },
      unlock: ['region:westreach', 'army:yellow'], boss: { hp: 1150, atk: 32, range: 170, interval: 1.2, speed: 24, y: 300, name: 'Page-Breaker' },
      brief: 'TODO_CUT: Three-phase boss. Use every tool. Glade freed; cliffhanger.', objectives: [{ k: 'boss', name: 'The Page-Breaker' }, { k: 'nexus' }],
      before: [TC('Glade', 'possessed taunt')], after: [TC('Glade', 'apology'), TC('Vesper', 'leaves'), TC('Rufus', 'Ruphene taken (cliffhanger)')] })
  });
  const a3 = (o) => Object.assign({ region: 'northcrag', act: 3, map: 'pass', reward: ['G3', 'X2'], enemyArmy: 'silver', ai: { level: 'hard', strat: 'balanced', income: 1.05 }, gold: 260,
    stars: ['Win the mission', 'Nexus above 50%', 'Nexus never below 75%'], objectives: [{ k: 'nexus' }], before: [TC('Rufus', 'placeholder')], after: [TC('Cline', 'placeholder')] }, o);
  Object.assign(M, {   // v38 Act 3 skeleton: objectives + placeholder stages only (mechanics: catapult, elevated nexus = TODO)
    M17: a3({ needs: 'M16', name: 'The Highwatch Road', type: 'STD', brief: 'TODO_CUT: Act 3 opens on the pass to Highwatch.' }),
    M18: a3({ name: 'Avalanche Watch', type: 'SURVIVE', brief: 'TODO_CUT: Hold the switchback.', objectives: [{ k: 'survive', secs: 200 }] }),
    M19: a3({ name: 'Wheels of War', type: 'STD', brief: 'TODO_CUT: Mobile catapult intro (mechanic TODO).' }),
    M20: a3({ name: 'Signal Fires', type: 'HOLD', brief: 'TODO_CUT: Light the pass beacons.', objectives: [{ k: 'beacons', ys: [1500, 1100, 700], name: 'Signal fires' }, { k: 'nexus' }] }),
    M21: a3({ name: 'The High Nexus', type: 'ELEVATED', brief: 'TODO_CUT: Elevated nexus map (mechanic TODO).', redCore: 1.3 }),
    M22: a3({ name: 'Frozen Supply', type: 'ESCORT', brief: 'TODO_CUT: Escort the supply sled.', objectives: [{ k: 'vip', hp: 600, speed: 16, name: 'Supply sled' }] }),
    M23: a3({ name: 'Cline\u2019s Test', type: 'SKILL CHECK', brief: 'TODO_CUT: Catapult positioning skill check.' }),
    M24: a3({ name: 'BOSS: The Light Keeper', type: 'BOSS', final: true, reward: ['G5', 'X3'], unlock: ['region:northcrag'], boss: { hp: 1300, atk: 34, range: 170, interval: 1.15, speed: 24, y: 300, name: 'Light Keeper' },
      brief: 'TODO_CUT: Act 3 boss.', objectives: [{ k: 'boss', name: 'The Light Keeper' }, { k: 'nexus' }] })
  });
  Object.values(M).forEach(m => { if (m.act >= 2 && !m.cut) m.cut = []; });
  const CH23 = {"M08": {"before": [["Storyteller", "Act Two. Westreach, the city of a thousand libraries. The morning after the fire."], ["Rufus", "The great library's still smoking. Glade read to us in that hall, Ruphene. Every single winter."], ["Ruphene", "Then I'm coming with you."], ["Rufus", "You're too young for this."], ["Ruphene", "So are you, and I let you go places."], ["Garrow", "She's got you there, Majesty. And there's a new horn on your saddle. Sound it, and we fall back to the walls."]], "after": [["Rufus", "He looked right at me, like he'd never seen me before."], ["Felix", "My grain wagons are yours, Rufus. Every one I burned, I'll pay back."], ["Vesper", "First coin in the royal treasury, Majesty. I'll keep the ledger honest."], ["Vesper", "And I'll send a bird to Paradale tonight. Your people should hear it from us first."], ["Rufus", "Felix's eyes went red. Now Glade's. Same glow, same gem at the throat. It's the amulets, Garrow."], ["Garrow", "Then we find out where they came from. I'll start asking."]], "lose": [["Garrow", "Back to the walls, all of you. We'll come again at first light."]], "brief": "The morning after the fire. Glade's Yellow Army holds the smoking streets of Westreach. Break their nexus. NEW: sound the King's horn to FALL BACK before a push dies.", "roster": ["Garrow", "tut_m08_roster", "Everything from Eastmarch, plus the horn. Sound it before a push dies, not after.", true]}, "M09": {"before": [["Vesper", "The scholars hid in the stacks when the fire started. Glade's soldiers have them caged in the east wing and the poetry section."], ["Garrow", "The poetry section. Course they do. Nobody ever goes in there."], ["Ruphene", "I go in there!"], ["Rufus", "Get them out. Anyone who can still hold a book can still hold a line."]], "after": [["Scholar", "Master Glade sealed the doors himself. He was crying while he did it. Then the amulet glowed, and he stopped."], ["Ruphene", "He was crying. That means he's still in there."], ["Rufus", "Then we bring him out. Same as Felix."], ["Scholar", "Master Glade had us study that gem for weeks, Majesty. He said it was older than Westreach."]], "lose": [["Garrow", "Pull back. The cages will hold till morning, and so will we."]], "brief": "Glade's soldiers caged the scholars in the east stacks and the poetry section. Free both groups: they fight for you as Priest Wizards. Keep healers behind the line.", "roster": ["Ruphene", "tut_m09_roster", "Free the scholars and they'll fight as Priest Wizards. Keep them behind the pawns. They heal, they don't punch.", true]}, "M10": {"before": [["Glade", "Do you like my wall, Rufus? Every shelf in Westreach. Burn it, and you burn the books."], ["Ruphene", "He's hiding behind the books. He knows we'd never..."], ["Garrow", "Majesty, those books are lost already. The scholars saved what mattered. Send the flame archers."], ["Rufus", "Forgive us, Glade. Light the gate."]], "after": [["Rufus", "We came to save his library, and we burned it ourselves."], ["Garrow", "Letter from Tobb, Majesty. Came with this morning's bird."], ["Tobb", "If Glade can stack shelves, so can Tobb. Barricade timber's on the next wagon. Build 'em high, lad."], ["Rufus", "Good old Tobb."], ["Rufus", "Write back to him. Ask where the stones in those amulets came from."]], "lose": [["Ruphene", "The gate held. We'll find another way through."]], "brief": "Glade stacked every bookshelf in Westreach into a gate. Flame Archers set structures alight: focus them on the gate.", "roster": ["Garrow", "tut_m10_roster", "Flame archers burn structures. Put them on the gate. Everything else holds the line.", true]}, "M11": {"before": [["Vesper", "Three libraries left in all of Westreach. The Archive, the Map Room, and the Reading Hall. After those, there's nothing."], ["Ruphene", "My first lantern book is in the Archive. Glade gave it to me when I was five."], ["Rufus", "Then nobody touches the Archive. Shields to the front. Build the barricades."]], "after": [["Ruphene", "The Archive survived. It survived, Rufus!"], ["Scholar", "Every book in there was copied by hand. You just saved a thousand years of somebody's work."], ["Vesper", "I'll tell Paradale. Good news travels slower than bad, so I'd better send two birds."], ["Scholar", "We found Master Glade's notes on the amulet. He wrote that it made him feel unstoppable, and made his friends look like enemies."], ["Vesper", "I'll have my clerks copy every page, Majesty. You'll have them by morning."]], "lose": [["Rufus", "Fall back. We'll save what we can."]], "brief": "Only three libraries are left: the Archive, the Map Room and the Reading Hall. Shield pawns and barricades. Hold until help arrives, and lose no more than one.", "roster": ["Garrow", "tut_m11_roster", "Shield pawns and Tobb's barricades. We're not winning today. We're holding.", true]}, "M12": {"before": [["Ruphene", "There's a page in the Archive about the amulets. Glade marked it before the fire. I saw him do it."], ["Rufus", "Then we walk you to the Archive gate, and you stay behind the brutes."], ["Garrow", "Tobb's wagon came in. Light armor for the brutes, lad. Quicker on their feet."], ["Rufus", "And if we need to move quicker still, there's a new call on the horn. Rush."]], "after": [["Ruphene", "Here it is. The Ember Shard. Split into crowns and gems, worn close to the heart. The wearer forgets who they love."], ["Rufus", "Felix. Garrow. Glade. They all wore one."], ["Vesper", "The amulets came from Tobb's forge, Majesty. Coronation gifts. He'd be heartbroken to know."], ["Rufus", "Then someone got to them after they left his hands. We'll find out who."]], "lose": [["Garrow", "Ruphene's hurt! Pull back, now!"]], "brief": "Glade marked a page in the Archive before the fire. Escort Ruphene to the Archive gate. NEW: Light Armor brutes from Tobb's wagon, and the RUSH call on the horn.", "roster": ["Garrow", "tut_m12_roster", "Light brutes and the Rush call. Keep Ruphene alive. That's the whole mission.", true]}, "M13": {"before": [["Rufus", "Glade's sending his heaviest brutes. They're too strong to meet head on."], ["Ruphene", "So don't. Longbows, from range. Kite them."], ["Garrow", "Kite what, sir?"], ["Ruphene", "Shoot, step back, shoot again. Like a kite on a string."]], "after": [["Garrow", "Kiting. Forty years a soldier, and nobody ever taught me kiting."], ["Ruphene", "You're welcome."], ["Rufus", "Glade's out of brutes, and he's out of walls. All he's got left is the water."], ["Garrow", "My lads asked every gem-cutter in Westreach. Not one of them cut those stones."]], "lose": [["Ruphene", "Too close! Let them come to us next time."]], "brief": "Skill check. Glade sends his heaviest brutes. Don't trade blows: kite them with Longbows and focus fire.", "roster": ["Garrow", "tut_m13_roster", "Longbows. Shoot, step back, shoot again. Apparently.", true]}, "M14": {"before": [["Glade", "You want Westreach, Rufus? Then drown in it."], ["Vesper", "He's broken the canal dams! The mines are flooded. All we have is what's in the war chest."], ["Rufus", "Then we spend it well. Garrow, show them the Shield Wall."], ["Garrow", "Shields locked, heads down. Let the flood come to us."]], "after": [["Ruphene", "Everything smells like ink."], ["Vesper", "Ink and fire, Majesty. Westreach has had enough of both."], ["Rufus", "Glade's last stand is the Magister's Hall. Someone in there's still holding him off."]], "lose": [["Garrow", "The water's too high! Get to the high ground!"]], "brief": "Glade broke the canal dams and the mines are under water. No miners: one 900 gold war chest. Survive three surges. NEW: SHIELD WALL on the horn.", "roster": ["Vesper", "tut_m14_roster", "Nine hundred gold and no miners. Every coin counts today.", true]}, "M15": {"before": [["Emberquill", "Rufus! Took you long enough. I've held this ward for a week with one quill and a very bad temper."], ["Rufus", "Magister Ember Quill. Glade's old teacher."], ["Emberquill", "His teacher, his tutor, and the one who told him that amulet was hideous. Only I can open the Great Ward now. Keep them off me."]], "after": [["Emberquill", "Books burn. I've watched it all week. May I set something on fire on purpose now?"], ["Rufus", "Glade's in the Grand Hall. Set anything you like on fire, as long as it isn't him."], ["Emberquill", "No promises."], ["Emberquill", "That stone isn't from any mine I know. When this is over, bring me Glade's amulet. I want a look at it."]], "lose": [["Emberquill", "The ward's failing! Fall back, I'll hold it a little longer."]], "brief": "Magister Ember Quill is holding the Great Ward alone. Keep the ward circle clear until Eastmarch reinforcements arrive.", "roster": ["Garrow", "tut_m15_roster", "Hold the ward circle until help arrives. Don't let it get crowded.", true]}, "M16": {"before": [["Glade", "Every page you love, I'll tear out. Every word, I'll unwrite. Come and read me, Rufus."], ["Rufus", "Glade, it's me. You taught me my letters."], ["Glade", "Then you know how this story ends."], ["Ruphene", "Hit the amulet, not the man!"]], "after": [["Glade", "Rufus? Oh, no. No. I taught children to read in that hall, and I broke it."], ["Rufus", "Then we'll build it taller. You're home now."], ["Glade", "Then the Yellow Army marches with you. What's left of us. All of us."], ["Vesper", "I'll send word to Paradale. Don't wait up."], ["Emberquill", "Rufus. The page is gone. Where's your sister?"], ["Ruphene", "Rufus! Rufus!"], ["Rufus", "Ruphene!"], ["Glade", "Smoke, going north. Toward Northcrag. Toward Lord Cline."], ["Rufus", "Cline. I hope he never put his amulet on. But if he didn't... why haven't we heard from him?"]], "lose": [["Glade", "Close the book, Rufus. Go home."]], "brief": "Glade becomes the Page-Breaker. Three phases: a brute stampede, hurled tomes, then the Final Chapter rage. Use every tool. Hit the amulet, not the man.", "roster": ["Rufus", "tut_m16_roster", "Everything we've got. Horn, Rush, Shield Wall. Let's bring him home.", true]}, "M17": {"before": [["Storyteller", "Act Three. Northcrag. The road to Highwatch climbs into the snow, and somewhere at the top, a girl is waiting without her lantern."], ["Rufus", "Cline taught me to ride on this road. He said if I fell off, the mountain would keep me."], ["Garrow", "Cline's Silver Army holds the whole pass, Majesty. Scouts saw a girl at the tower window."], ["Glade", "I saw that smoke with my own eyes. It went straight up this mountain."]], "after": [["Cline", "You came all this way for a girl and a lantern you can't even light."], ["Rufus", "Cline! It's me! We used to race up this road!"], ["Cline", "I remember. You always lost."]], "lose": [["Garrow", "Down the switchback! Regroup at the bridge."]], "brief": "Act 3. Lord Cline's Silver Army holds the pass to Highwatch, and Ruphene is somewhere at the top. Push up the road.", "roster": ["Garrow", "tut_m17_roster", "Whole army, Yellow included. Up the road, one switchback at a time.", false]}, "M18": {"before": [["Vesper", "They're loosing the snow from the upper slopes. Hold the switchback until the mountain's done falling."], ["Glade", "My soldiers have never seen snow. They think it's a curse."], ["Garrow", "Tell them it's the kind of curse that makes you hold the line."]], "after": [["Rufus", "Cline used to throw snowballs at me from up there. Now it's boulders."], ["Garrow", "He's still in there somewhere, lad. Same as the others."]], "lose": [["Vesper", "Pull back to the trees. We'll go again when the slope settles."]], "brief": "They're loosing the snow from the upper slopes. Hold the switchback until the mountain is done falling.", "roster": ["Garrow", "tut_m18_roster", "Survive. Shields in front, archers behind, and watch the slopes.", false]}, "M19": {"before": [["Garrow", "Look what the Silver Army left behind. A training catapult."], ["Rufus", "That's ours! Cline and I built it when we were ten. It threw turnips at the stable roof."], ["Glade", "Then let's see if it can throw something heavier."]], "after": [["Rufus", "He kept it. All these years, he kept our catapult."], ["Glade", "The amulet turns what you love around. It doesn't make you forget it."]], "lose": [["Garrow", "Get that catapult off the road before they take it!"]], "brief": "The Silver Army left an old training catapult on the road. Wheel it in behind your line: it outranges their turrets. (Mobile catapult mechanic: TODO.)", "roster": ["Garrow", "tut_m19_roster", "New toy. A catapult on wheels. Keep it behind the line, it outranges their turrets.", false]}, "M20": {"before": [["Vesper", "The old shrine beacons, Majesty. Northcrag soldiers swore their oaths by those fires. Light them, and they'll remember who they are."], ["Rufus", "That's brilliant, Vesper."], ["Vesper", "It's all in the old border letters. I just read a lot."]], "after": [["Rufus", "Twenty of Cline's own soldiers, Garrow. They just walked over to our fire."], ["Garrow", "Your sister's lantern's flickering, lad."], ["Vesper", "Low on oil, I expect. Give it here, I'll find some in the stores."]], "lose": [["Rufus", "The fires are out. Back down, we'll light them again."]], "brief": "Northcrag soldiers swore their oaths by the old shrine beacons. Light all three signal fires and hold them, then break the nexus.", "roster": ["Garrow", "tut_m20_roster", "Light all three signal fires and hold them. Let the mountain do the talking.", false]}, "M21": {"before": [["Garrow", "Letter from Tobb, Majesty. You asked him about the amulets."], ["Tobb", "Rufus, lad. I made the settings, aye. But not the gems. Too much work that season, so I farmed it out. To a friend at court. I swore I'd not say who."], ["Rufus", "A friend at court."], ["Vesper", "Tobb's the most honest man in Paradale, Majesty. Whoever it was, they fooled him too."], ["Glade", "Cline's on the high nexus. We climb, or we go home."]], "after": [["Cline", "Fine. Come up to the Light Keeper's tower, and bring that dead lantern."]], "lose": [["Garrow", "Too steep! Back down the slope."]], "brief": "Cline holds the high ground. Archers and Longbows shoot downhill better than you shoot up. Take the high nexus. (Elevated nexus mechanic: TODO.)", "roster": ["Garrow", "tut_m21_roster", "They hold the high ground. Archers and longbows to the front.", false]}, "M22": {"before": [["Messenger", "Majesty! A supply sled's coming down from the tower, fast. Nobody's steering it!"], ["Garrow", "Wait. Somebody's steering it."], ["Ruphene", "What took you so long?"], ["Rufus", "Ruphene!"], ["Ruphene", "Talk later! Get me down this mountain!"]], "after": [["Ruphene", "I picked the lock with a hairpin. Cline left the door open twice. I think on purpose."], ["Rufus", "Here. It's been dark since you left."], ["Ruphene", "Then let's light it up!"], ["Ruphene", "The taint can't be cut out, Rufus. It has to be lit out. Get me close to Cline, and I'll do the rest."]], "lose": [["Garrow", "The sled's down! Get her out of there!"]], "brief": "A supply sled is coming down from the tower, fast, with half the Silver Army behind it. Escort it to your nexus.", "roster": ["Garrow", "tut_m22_roster", "Escort the sled. Whoever's on it has half of Cline's army chasing them.", false]}, "M23": {"before": [["Cline", "You want to reach me? Pass my test. Our old game, Rufus. Three targets, no misses."], ["Rufus", "You always cheated."], ["Cline", "And you always lost."]], "after": [["Cline", "You passed. You never passed. Not once."], ["Ruphene", "His eyes, Rufus. For a second, they went blue."]], "lose": [["Cline", "Same as always. Go home, Rufus."]], "brief": "Cline's old game: three targets, catapults, no misses. Position your catapult carefully. Skill check.", "roster": ["Garrow", "tut_m23_roster", "Catapult positioning. Put it in the right spot, or don't put it down at all.", false]}, "M24": {"before": [["Cline", "I keep the light in this tower. Nobody else touches it. Not you, and not her."], ["Ruphene", "Hold him still, Rufus. I just need to get close."], ["Rufus", "Cline, you held me on that horse when I was six. Hold on one more time."]], "after": [["Ruphene", "Light it up!"], ["Cline", "Rufus. I'm sorry. I'm so sorry. I locked her in a tower and called it keeping her safe."], ["Rufus", "You kept the catapult. You left the door open. You were fighting it the whole time."], ["Cline", "The amulet had a name for its master. The Emperor of Doom."], ["Cline", "And there's a general in the swamps. Drevlar. He's gathering the Southmire."], ["Vesper", "Southmire. Quickly."], ["Storyteller", "And so the light came back to Northcrag. But in the swamps to the south, something was already waiting."]], "lose": [["Ruphene", "Too far! I couldn't reach him. Again!"]], "brief": "Cline, the Light Keeper, guards the tower beacon. Break his guard and get Ruphene and the Dawnlantern close enough to light the taint out.", "roster": ["Rufus", "tut_m24_roster", "Everything. Keep Ruphene safe and get her to Cline.", false]}};   // v38.1 Cut's locked ch2/ch3 (ch2.json, ch3.json)
  for (const k in CH23) if (M[k]) { const c = CH23[k]; if (c.brief) M[k].brief = c.brief; M[k].before = c.before; M[k].after = c.after; M[k].lose = c.lose; }
  if (M.M15 && M.M15.after && M.M15.after[1]) M.M15.after[1] = [M.M15.after[1][0], M.M15.after[1][1], 'M15_a1_rufus'];   // v39.24 keep Rufus debrief VO off the new M15_a1 hero line
  Object.entries(M).forEach(([id, m]) => { m.id = id; });

  // ------------------------------------------------------------------ PROGRESS / COLORS
  const won = id => (SAVE.missions[id] && SAVE.missions[id].wins > 0);
  function regionColor(rk) {
    // v27 color rules: every region starts GREEN (peace). After the Prologue the realm turns YELLOW (contact lost),
    // except Eastmarch which goes RED (Felix's Green Army is burning it). Then red -> orange -> yellow -> lightgreen -> green.
    const r = REGIONS[rk]; if (!won('P0')) return 'green';
    if (r.hub) return 'blue';
    const ms = r.missions, n = ms.length || r.count; if (!ms.length) return rk === 'eastmarch' ? 'red' : 'yellow';
    const w = ms.filter(won).length, final = ms[ms.length - 1];
    if (won(final)) return 'green';
    if (w === 0) return 'red';
    if (w === n - 1) return 'lightgreen';
    if (w >= Math.ceil(n / 2)) return 'yellow';
    return 'orange';
  }
  // v27 controlling army per region (border color). A freed region flies the Royal Blue of Paradale.
  const ARMY = { paradale: ['Royal Blue', '#2563eb'], eastmarch: ['Green Army', '#a3a322', 'url(#rbWheat)'], westreach: ['Yellow Army', '#eab308'], northcrag: ['Silver Army', '#e5e7eb'], southmire: ['Grave Purple', '#9333ea'] };
  function controller(rk) { const r = REGIONS[rk]; if (r.hub || (r.missions.length && won(r.missions[r.missions.length - 1]))) return ARMY.paradale; return ARMY[rk]; }
  const MAP_C = [50, 47], DIRA = { east: 0, south: 90, west: 180, north: 270 };
  function regionPath(rk) {             // wedge between the capital ring and the coast, in 0-100 map space
    const r = REGIONS[rk], [cx, cy] = MAP_C, P = [];
    if (r.hub) { for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; P.push([cx + Math.cos(a) * 17, cy + Math.sin(a) * 15]); } }
    else { const a0 = (DIRA[r.dir] - 44) * Math.PI / 180, a1 = (DIRA[r.dir] + 44) * Math.PI / 180;
      for (let i = 0; i <= 12; i++) { const a = a0 + (a1 - a0) * i / 12, w = 1 + 0.05 * Math.sin(i * 1.7); P.push([cx + Math.cos(a) * 45 * w, cy + Math.sin(a) * 44 * w]); }
      for (let i = 12; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 12; P.push([cx + Math.cos(a) * 19, cy + Math.sin(a) * 17]); } }
    return 'M' + P.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ' Z';
  }
  const COLOR = { red: '#dc2626', orange: '#f97316', yellow: '#facc15', lightgreen: '#86efac', green: '#16a34a', blue: '#3b82f6' };
  function contentLocked(m) { return !!(m && (m.act || 0) >= 3 && window.XflexPass && !XflexPass.isFull()); }
  function missionOpen(id) { const m = M[id], ms = REGIONS[m.region].missions, i = ms.indexOf(id); if (contentLocked(m)) return false; if (m.needs && !won(m.needs)) return false; return i <= 0 || won(ms[i - 1]); }
  const unlocked = k => SAVE.unlocks.includes(k);
  // v39.1 units the mission's teach list, brief, roster line or briefing dialogue name are locked into its loadout
  const REQ_RX = [[/flame archer/i, 'archer:flame'], [/priest wizard/i, 'wizard:priest'], [/longbow/i, 'archer:long'],
    [/shield pawn|shields? men|shields? (in|to the) front|sword (&|and) shield/i, 'pawn:shield'], [/light armou?r (for the )?brute|light brute/i, 'brute:light']];
  function reqUnits(m) {
    if (!m || !(m.act >= 2)) return {};
    const rs = (typeof CH23 !== 'undefined' && CH23[m.id] && CH23[m.id].roster) || null;
    const t = [m.brief || '', rs ? rs[2] : '', ...(m.before || []).map(b => b[1] || '')].join(' ');
    const ks = [...(m.teach || []).filter(u => /^(pawn|archer|brute|wizard):/.test(u))];
    for (const [rx, k] of REQ_RX) if (rx.test(t)) ks.push(k);
    const out = {}; for (const k of ks) { const [sl, v] = k.split(':'); if (!out[sl]) out[sl] = v; } return out;
  }
  function storyHeroPick(m) {   // v39.20 story hero by TYPE slot; only heroes earned in the story, never in a forced/necro mission
    const p = SAVE.heroPick || 'default'; if (p === 'default' || !m || m.playerNecro || m.heroTrial || m.id === 'M04' || m.id === 'M05') return 'default';
    const k = (HERO_TYPES.blue || {})[p]; return k && unlocked('hero:' + k) ? p : 'default'; }
  function heroPickHtml(m) {   // v39.20 brief hero chips (only when a story hero is earned)
    if (!m || m.playerNecro || m.heroTrial || m.id === 'M04' || m.id === 'M05' || (m.allowedUnits && !m.allowedUnits.some(a => a.startsWith('hero:')))) return '';
    const opts = [['default', 'Rufus\u2019 Cavalier']].concat(['archer', 'brute', 'magic'].map(p => [p, HERO_TYPES.blue[p]]).filter(([p, k]) => unlocked('hero:' + k)).map(([p, k]) => [p, HEROX[k].name]));
    if (opts.length < 2) return ''; const cur = storyHeroPick(m);
    return `<div id="st-hp" class="mt-2"><div class="text-[10px] font-black text-amber-300 uppercase">Hero</div><div class="flex flex-wrap gap-1">${opts.map(([p, n]) => `<button data-hp="${p}" class="px-2 py-1 rounded text-[10px] font-black ${p === cur ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'}">${esc(n)}</button>`).join('')}</div></div>`; }
  function storyLoadout(m) {
    const lo = Object.assign({}, DEFAULT_LOADOUT, (typeof SETTINGS !== 'undefined' && SETTINGS.loadout) || {});
    if (m && m.allowedUnits) {   // v35.9: only listed variants; otherwise the first listed one for that slot (or the base)
      for (const slot of ['pawn', 'archer', 'brute', 'wizard', 'hero']) { const ok = m.allowedUnits.filter(a => a.startsWith(slot + ':')).map(a => a.split(':')[1]);
        if (slot === 'hero') { lo.hero = storyHeroPick(m); continue; }
        if (!ok.includes(lo[slot])) lo[slot] = ok[0] || DEFAULT_LOADOUT[slot]; }
      if (m.act >= 2) { const ml = SAVE.mload || {}, rq = reqUnits(m);   // v39.1 brief loadout picks, then story-required units win
        for (const slot of ['pawn', 'archer', 'brute', 'wizard']) { const ok = m.allowedUnits.filter(a => a.startsWith(slot + ':')).map(a => a.split(':')[1]);
          if (ml[slot] && ok.includes(ml[slot])) lo[slot] = ml[slot]; if (rq[slot]) lo[slot] = rq[slot]; } }
      return lo;
    }
    for (const slot of Object.keys(lo)) if (lo[slot] !== DEFAULT_LOADOUT[slot] && !unlocked(slot + ':' + lo[slot])) lo[slot] = DEFAULT_LOADOUT[slot];
    // v35.9: starter archer is the basic Short Bow (was Longbow via a free 'archer:long' unlock)
    return lo;
  }

  // ------------------------------------------------------------------ RUNTIME
  const S = { active: false, team: 'blue', m: null, R: null };
  window.Story = S;
  const foe = 'red';
  const blueArmy = () => state.units.filter(u => !u.dead && u.team === 'blue' && u.type !== 'worker' && !u.story);
  const redArmy = () => state.units.filter(u => !u.dead && u.team === 'red' && u.type !== 'worker' && !u.story);
  function zoneCount(z, list) { return list.filter(u => Math.abs(u.y - z.y) <= z.h && Math.abs(u.x - LANE_X) < LANE_HALF_W + 30).length; }
  function storyUnit(o) {
    const u = new Unit(Object.assign({ atk: 0, range: 0, interval: 99, speed: 30, radius: 13 }, o));
    u.story = true; state.units.push(u); return u;
  }
  function toast(text, color) { addFloatingText(LANE_X, state.cameraY + 300, text, color || '#fde68a', 15, true); }

  // ---- v31 Region Upgrades + King Powers (STORY_BIBLE 10) ----
  const UP = {
    tracks: [['mines', 'Mines', '+10% battle gold per level'], ['walls', 'Walls', '+5% nexus HP per level'], ['barracks', 'Barracks', '-5g signature unit per level'], ['hall', 'Hall', '+10% battle XP per level']],
    cost: { mines: [100, 150, 250], walls: [100, 150, 250], barracks: [150, 250, 400], hall: [150, 250, 400] },
    names: { paradale: { mines: 'Royal Treasury', walls: 'Lantern Walls', barracks: "Knights' Yard", hall: 'Festival Square', sig: 'brutes', power: 'decree' },
             eastmarch: { mines: 'Golden Granary', walls: 'Hedgerow Forts', barracks: 'Archery Butts', hall: 'Harvest Hall', sig: 'archers', power: 'volley' } }
  };
  S.UP = UP;
  const upOf = rk => (SAVE.up && SAVE.up[rk]) || { mines: 0, walls: 0, barracks: 0, hall: 0 };
  const canUpgrade = rk => rk === 'paradale' ? won('P0') : regionColor(rk) === 'green';
  const powerOpen = rk => UP.tracks.every(([k]) => upOf(rk)[k] >= 3);
  S.powerOpen = powerOpen;
  S.buyUpgrade = function (rk, k) {
    const u = SAVE.up[rk] = Object.assign({ mines: 0, walls: 0, barracks: 0, hall: 0 }, SAVE.up[rk] || {});
    if (!canUpgrade(rk) || u[k] >= 3) return false; const c = UP.cost[k][u[k]]; if (SAVE.gold < c) return false;
    SAVE.gold -= c; u[k]++; if (powerOpen(rk) && !SAVE.power) SAVE.power = UP.names[rk].power; persist(); return true;
  };
  const ARMORY = [   // v38 treasury unlocks (gold persists between missions; spent only here)
    { k: 'power:fallback', icon: '\u{1F4EF}', name: 'Fall Back order', desc: 'King Power: your front line falls back to merge with the next wave (4s)', cost: 150, req: 'M07' },
    { k: 'power:shieldwall', icon: '\u{1F6E1}', name: 'Shield Wall order', desc: 'King Power: army slows to 40% and takes 60% less damage, 8s', cost: 300, req: 'M14' },
    { k: 'power:rush', icon: '\u26A1', name: 'Rush order', desc: 'King Power: 2.5x speed and attack rate, 50% damage, 6s', cost: 300, req: 'M11' },
    { k: 'wizard:priest', icon: '\u271A', name: 'Priest Wizard', desc: 'Healer variant (also earned in M09)', cost: 250, req: 'M08' },
    { k: 'brute:light', icon: '\u{1F4A8}', name: 'Light Armor brute', desc: 'Fast, lighter brute (also earned in M12)', cost: 250, req: 'M10' },
    { k: 'archer:long', icon: '\u{1F3F9}', name: 'Longbow archer', desc: 'Long range archer (also earned in M13)', cost: 300, req: 'M12' }
  ];
  S.ARMORY = ARMORY; S.reqUnits = reqUnits;
  S.buy = function (k) { const it = ARMORY.find(a => a.k === k); if (!it || unlocked(k) || (it.req && !won(it.req)) || SAVE.gold < it.cost) return false;
    SAVE.gold -= it.cost; SAVE.unlocks.push(k); persist(); return true; };
  function openTreasury() {
    let h = `<p class="text-slate-300 text-xs mb-2 text-center">Gold <b class="text-amber-300">${SAVE.gold}</b> \u00B7 XP ${SAVE.xp} \u00B7 Level ${level()}</p>`;
    for (const rk of Object.keys(UP.names)) {
      const N = UP.names[rk], u = upOf(rk), open = canUpgrade(rk), P = KING_POWERS[N.power];
      h += `<div class="rounded-xl border border-slate-600 bg-slate-800/80 p-2 mb-2"><div class="flex justify-between text-xs font-black"><span class="text-amber-200">${REGIONS[rk].name}</span><span class="text-[10px] ${open ? 'text-emerald-300' : 'text-slate-500'}">${open ? 'free \u2014 upgrade' : rk === 'paradale' ? 'win the Prologue' : 'free the region first'}</span></div>`;
      for (const [k, nm, ds] of UP.tracks) { const lv = u[k], c = lv < 3 ? UP.cost[k][lv] : 0;
        h += `<div class="flex items-center justify-between mt-1"><div class="text-[11px] text-slate-200 leading-tight"><b>${esc(N[k])}</b> <span class="text-amber-300">${'\u2605'.repeat(lv)}${'\u2606'.repeat(3 - lv)}</span><br><span class="text-[9px] text-slate-400">${nm}: ${ds}</span></div>` +
          (lv >= 3 ? '<span class="text-[10px] font-black text-emerald-300">MAX</span>' : `<button data-up="${rk}:${k}" ${open && SAVE.gold >= c ? '' : 'disabled'} class="px-2 py-1 rounded-lg text-[10px] font-black ${open && SAVE.gold >= c ? 'bg-amber-500 text-slate-950' : 'bg-slate-700 text-slate-400'}">${c}g</button>`) + `</div>`; }
      const po = powerOpen(rk);
      h += `<div class="mt-2 rounded-lg p-1.5 ${po ? 'bg-amber-500/20 border border-amber-400' : 'bg-slate-900/60 border border-slate-700'} flex items-center justify-between"><div class="text-[10px] leading-tight"><b class="${po ? 'text-amber-200' : 'text-slate-400'}">${P.icon} King Power: ${P.name}</b><br><span class="text-slate-400">${po ? esc(P.desc) : 'All 4 tracks at \u2605\u2605\u2605 to unlock'}</span></div>` +
        (po ? `<button data-pw="${N.power}" class="px-2 py-1 rounded-lg text-[10px] font-black ${SAVE.power === N.power ? 'bg-emerald-500 text-slate-950' : 'bg-slate-700 text-slate-100'}">${SAVE.power === N.power ? 'EQUIPPED' : 'EQUIP'}</button>` : '') + `</div></div>`;
    }
    if (won('M07')) h += `<button id="tr-armory" class="w-full mt-2 mb-2 py-2 rounded-xl bg-amber-700 text-amber-50 font-black text-xs uppercase">\u2694 Open Armory (all unlocks)</button>`;
    h += `<p class="text-[10px] text-slate-400">Upgrades boost that region's battles. One King Power per battle; its meter fills from kills and gold mined.</p>`;
    showPanel('\u{1F4B0} Royal Treasury', h).then(() => {});
    const b = $('modal-brief');
    b.querySelectorAll('[data-up]').forEach(x => x.onclick = () => { const [rk, k] = x.dataset.up.split(':'); if (S.buyUpgrade(rk, k)) { openTreasury(); $('st-purse').textContent = `\u{1FA99} ${SAVE.gold}  \u2B50 XP ${SAVE.xp} (Lv ${level()})`; } });
    b.querySelectorAll('[data-buy]').forEach(x => x.onclick = () => { if (S.buy(x.dataset.buy)) { openTreasury(); $('st-purse').textContent = `\u{1FA99} ${SAVE.gold}  \u2B50 XP ${SAVE.xp} (Lv ${level()})`; } });
    b.querySelectorAll('[data-pw]').forEach(x => x.onclick = () => { SAVE.power = SAVE.power === x.dataset.pw ? null : x.dataset.pw; persist(); openTreasury(); });
    const ab = $('tr-armory'); if (ab) ab.onclick = () => S.openArmory();
  }
  // v39.1 ARMORY: one card per unlock. Owned = colour, locked in a reached act = greyscale (tap: requirement), unreached act = '?'
  function reachedAct() { let a = 1; for (const id in M) if (M[id].act && missionOpen(id)) a = Math.max(a, M[id].act); return a; }
  function powerOwned(p) { return unlocked('power:' + p) || Object.keys(UP.names).some(rk => UP.names[rk].power === p && powerOpen(rk)); }
  function armoryCards() {
    const cards = [], src = {};
    for (const id in M) for (const k of (M[id].unlock || [])) (src[k] = src[k] || []).push(id);
    const reqOf = k => { const r = []; (src[k] || []).forEach(id => r.push(`Beat ${id} (${M[id].name}) on any difficulty`));
      const it = ARMORY.find(a => a.k === k); if (it) r.push(`Buy in Treasury ${it.cost}g` + (it.req ? ` (after ${it.req})` : ''));
      return r; };
    const actOf = k => { let a = 99; (src[k] || []).forEach(id => a = Math.min(a, M[id].act || 1)); const it = ARMORY.find(x => x.k === k); if (it && it.req && M[it.req]) a = Math.min(a, M[it.req].act || 1); return a === 99 ? 3 : a; };
    const VV = typeof VARIANTS !== 'undefined' ? VARIANTS : {};
    for (const sl of ['pawn', 'archer', 'brute', 'wizard']) for (const v in (VV[sl] || {})) { if (v === DEFAULT_LOADOUT[sl]) continue; const k = sl + ':' + v;
      cards.push({ k, g: 'Units & variants', icon: VV[sl][v].icon, name: VV[sl][v].name, desc: VV[sl][v].desc, own: unlocked(k), act: actOf(k), req: reqOf(k) }); }
    cards.push({ k: 'hero:cavalier', g: 'Heroes & leaders', icon: '\u{1F40E}', name: 'Cavalier', desc: 'Hero unit', own: unlocked('hero:cavalier'), act: 1, req: reqOf('hero:cavalier') });
    for (const ak of ['army:green', 'army:yellow', 'army:silver']) cards.push({ k: ak, g: 'Heroes & leaders', icon: '\u{1F6A9}', name: ak.slice(5)[0].toUpperCase() + ak.slice(6) + ' Army', desc: 'Allied army', own: unlocked(ak), act: actOf(ak), req: reqOf(ak).length ? reqOf(ak) : ['Free its region'] });
    for (const p in KING_POWERS) { const rk = Object.keys(UP.names).find(r => UP.names[r].power === p), r = reqOf('power:' + p);
      if (rk) r.push(`${REGIONS[rk].name}: all 4 upgrades at \u2605\u2605\u2605`);
      cards.push({ k: 'power:' + p, g: 'King Powers', icon: KING_POWERS[p].icon, name: KING_POWERS[p].name, desc: KING_POWERS[p].desc, own: powerOwned(p), act: rk ? Math.max(1, ['paradale', 'eastmarch', 'westreach', 'northcrag'].indexOf(rk)) : actOf('power:' + p), req: r, pw: p }); }
    for (const k of Object.keys(src).filter(k => /^(kit|bonus):/.test(k))) cards.push({ k, g: 'Kits & bonuses', icon: k === 'kit:barrier' ? '\u{1F9F1}' : '\u2B50', name: k === 'kit:barrier' ? 'Barricade kit' : k.split(':')[1].replace(/_/g, ' '), desc: 'Mission reward', own: unlocked(k), act: actOf(k), req: reqOf(k) });
    return cards;
  }
  S.armoryCards = armoryCards;
  S.openArmory = function () {
    const ra = reachedAct(), cs = armoryCards(); let h = `<p class="text-[10px] text-slate-400 text-center mb-2">Gold <b class="text-amber-300">${SAVE.gold}</b> \u00B7 colour = owned \u00B7 grey = locked (tap) \u00B7 ? = later act</p>`;
    for (const g of [...new Set(cs.map(c => c.g))]) { h += `<div class="text-[11px] font-black text-amber-300 uppercase mt-2 mb-1 text-left">${g}</div><div class="grid grid-cols-3 gap-1.5">`;
      for (const c of cs.filter(x => x.g === g)) { const st = c.own ? 'own' : c.act <= ra ? 'lock' : 'q', eq = c.pw && SAVE.power === c.pw;
        h += st === 'q' ? `<button data-ac="${c.k}" class="rb-card rounded-lg border border-slate-700 bg-slate-900 p-1.5 h-[76px] flex flex-col items-center justify-center"><div class="text-2xl font-black text-slate-500">?</div><div class="text-[9px] text-slate-500">Act ${c.act}</div></button>`
          : `<button data-ac="${c.k}" class="rb-card rounded-lg border ${st === 'own' ? (eq ? 'border-emerald-400 bg-emerald-900/40' : 'border-amber-500 bg-slate-800') : 'border-slate-600 bg-slate-800/60'} p-1.5 h-[76px] flex flex-col items-center justify-center" style="${st === 'lock' ? 'filter:grayscale(1) brightness(.7)' : ''}"><div class="text-2xl">${c.icon}</div><div class="text-[9px] font-black text-slate-100 leading-tight">${esc(c.name)}</div><div class="text-[8px] ${st === 'own' ? 'text-emerald-300' : 'text-slate-400'}">${st === 'own' ? (eq ? 'EQUIPPED' : 'OWNED') : '\u{1F512} locked'}</div></button>`; }
      h += `</div>`; }
    const el = overlay('rb-armory', '\u2694 Armory', h); el.style.background = '#020617';
    el.querySelectorAll('[data-ac]').forEach(b => b.onclick = () => { const c = cs.find(x => x.k === b.dataset.ac); S.armoryCard(c, ra); });
  };
  S.armoryCard = function (c, ra) {
    let p = $('rb-acpop'); if (!p) { p = document.createElement('div'); p.id = 'rb-acpop'; p.className = 'fixed inset-0 z-[95] bg-black/70 flex items-center justify-center p-6'; document.body.appendChild(p); }
    const st = c.own ? 'own' : c.act <= ra ? 'lock' : 'q', it = ARMORY.find(a => a.k === c.k), canBuy = st === 'lock' && it && (!it.req || won(it.req)) && SAVE.gold >= it.cost;
    p.innerHTML = `<div class="w-full max-w-xs rounded-2xl bg-slate-900 border-2 border-amber-500 p-4 text-center">` + (st === 'q' ? `<div class="text-4xl font-black text-slate-500">?</div><div class="text-sm font-black text-slate-200 mt-1">Unknown unlock</div><div class="text-[11px] text-slate-400 mt-1">Reach Act ${c.act} to reveal it.</div>`
      : `<div class="text-4xl" style="${st === 'lock' ? 'filter:grayscale(1)' : ''}">${c.icon}</div><div class="text-sm font-black text-amber-200 mt-1">${esc(c.name)}</div><div class="text-[11px] text-slate-300 mt-1">${esc(c.desc || '')}</div>
        <div class="text-[10px] font-black uppercase mt-2 ${st === 'own' ? 'text-emerald-300' : 'text-rose-300'}">${st === 'own' ? 'Unlocked' : 'How to unlock'}</div>${st === 'own' ? '' : `<ul class="text-[11px] text-slate-200 mt-1">${(c.req.length ? c.req : ['Coming in a later update']).map(r => `<li>\u2022 ${esc(r)}</li>`).join('')}</ul>`}`) +
      (canBuy ? `<button data-b class="w-full mt-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs uppercase">Buy ${it.cost}g</button>` : '') +
      (st === 'own' && c.pw ? `<button data-e class="w-full mt-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs uppercase">${SAVE.power === c.pw ? 'Unequip' : 'Equip'}</button>` : '') +
      `<button data-x class="w-full mt-2 py-2 rounded-xl bg-slate-700 text-slate-100 font-black text-xs uppercase">Close</button></div>`;
    p.classList.remove('hidden'); const close = () => p.classList.add('hidden');
    p.querySelector('[data-x]').onclick = close; p.onclick = e => { if (e.target === p) close(); };
    const bb = p.querySelector('[data-b]'); if (bb) bb.onclick = () => { if (S.buy(c.k)) { close(); S.openArmory(); } };
    const be = p.querySelector('[data-e]'); if (be) be.onclick = () => { SAVE.power = SAVE.power === c.pw ? null : c.pw; persist(); close(); S.openArmory(); };
  };
  // v39.1 brief LOADOUT picker (post-Act-1): owned unlocks per slot; story-required units are locked (PREVIEW if not owned)
  function loadoutHtml(m) {
    const rq = reqUnits(m), ml = SAVE.mload || {}, VV = typeof VARIANTS !== 'undefined' ? VARIANTS : {};
    const chip = (attr, on, lockd, prev, icon, name) => `<button ${attr} class="lo-chip px-1.5 py-1 rounded-lg border text-[10px] font-black ${on ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-slate-800 text-slate-200 border-slate-600'}">${icon} ${esc(name)}${lockd ? ' \u{1F512}' : ''}${prev ? ' <span class="lo-prev ml-0.5 px-1 rounded bg-fuchsia-600 text-white text-[8px]">PREVIEW</span>' : ''}</button>`;
    let h = `<div class="text-[10px] font-black text-amber-300 uppercase mt-2">Loadout</div><div id="st-lo" class="text-left">`;
    for (const sl of ['pawn', 'archer', 'brute', 'wizard']) { const V = VV[sl] || {}; let row = '';
      if (rq[sl]) row = chip(`data-lock="${sl}"`, true, true, !unlocked(sl + ':' + rq[sl]), (V[rq[sl]] || {}).icon || '', (V[rq[sl]] || {}).name || rq[sl]);
      else { const cur = ml[sl] && unlocked(sl + ':' + ml[sl]) ? ml[sl] : DEFAULT_LOADOUT[sl];
        for (const v of Object.keys(V).filter(v => v === DEFAULT_LOADOUT[sl] || unlocked(sl + ':' + v))) row += chip(`data-lo="${sl}:${v}"`, v === cur, false, false, V[v].icon, V[v].name); }
      h += `<div class="flex flex-wrap items-center gap-1 mb-1"><span class="w-12 text-[9px] uppercase text-slate-400 font-black">${sl}</span>${row}</div>`; }
    const pws = Object.keys(KING_POWERS).filter(powerOwned); let pr = '';
    if (m.power && KING_POWERS[m.power]) pr = chip('data-lock="power"', true, true, !unlocked('power:' + m.power), KING_POWERS[m.power].icon, KING_POWERS[m.power].name);
    else { pr = chip('data-lp=""', !SAVE.power, false, false, '\u2014', 'None'); for (const p of pws) pr += chip(`data-lp="${p}"`, SAVE.power === p, false, false, KING_POWERS[p].icon, KING_POWERS[p].name); }
    h += `<div class="flex flex-wrap items-center gap-1 mb-1"><span class="w-12 text-[9px] uppercase text-slate-400 font-black">power</span>${pr}</div>`;
    return h + (Object.keys(rq).length || m.power ? `<p class="text-[9px] text-slate-400">\u{1F512} = required by this mission. PREVIEW = trial for this mission only.</p>` : '') + `</div>`;
  }
  function bindLoadout() {
    const hp = $('st-hp'); if (hp) hp.querySelectorAll('[data-hp]').forEach(b => b.onclick = () => { SAVE.heroPick = b.dataset.hp; persist();
      hp.querySelectorAll('[data-hp]').forEach(x => { const on = x === b; x.classList.toggle('bg-amber-500', on); x.classList.toggle('text-slate-950', on); x.classList.toggle('bg-slate-800', !on); x.classList.toggle('text-slate-200', !on); }); });
    const r = $('st-lo'); if (!r) return;
    r.querySelectorAll('[data-lo]').forEach(b => b.onclick = () => { const [sl, v] = b.dataset.lo.split(':'); SAVE.mload = Object.assign({}, SAVE.mload, { [sl]: v }); persist();
      r.querySelectorAll(`[data-lo^="${sl}:"]`).forEach(x => { const on = x === b; x.classList.toggle('bg-amber-500', on); x.classList.toggle('text-slate-950', on); x.classList.toggle('bg-slate-800', !on); x.classList.toggle('text-slate-200', !on); }); });
    r.querySelectorAll('[data-lp]').forEach(b => b.onclick = () => { SAVE.power = b.dataset.lp || null; persist();
      r.querySelectorAll('[data-lp]').forEach(x => { const on = x === b; x.classList.toggle('bg-amber-500', on); x.classList.toggle('text-slate-950', on); x.classList.toggle('bg-slate-800', !on); x.classList.toggle('text-slate-200', !on); }); });
    r.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => toast('Required by this mission', '#fcd34d'));
  }
  // v39.12 pre-battle backdrop: the before-dialogue used to sit over whatever map was last on the canvas (often the OG arena).
  // Now a full-screen layer shows this mission's own stage art (bottom slice = the player's start view) or plain black until it is ready.
  S.backdrop = function (m) {
    let el = $('rb-backdrop'); if (!el) { el = document.createElement('div'); el.id = 'rb-backdrop'; el.className = 'fixed inset-0 z-[79] bg-black'; el.style.cssText = 'background-color:#000;background-repeat:no-repeat;background-size:100% auto;background-position:center bottom'; document.body.appendChild(el); }
    el.style.backgroundImage = 'none'; el.classList.remove('hidden');
    const sg = m && m.stage; if (!sg || !sg.bg) return;
    stPreload(sg); const k = 'bg/' + sg.bg, t0 = performance.now();
    const poll = () => { if (el.classList.contains('hidden')) return; const i = STIMG[k]; if (i && i.src) { el.style.backgroundImage = 'url("' + i.src + '")'; return; } if (i === false || performance.now() - t0 > 20000) return; setTimeout(poll, 60); };
    poll();
  };
  S.backdropOff = function () { const el = $('rb-backdrop'); if (!el) return; requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => el.classList.add('hidden'), 50))); };
  S.start = function (id) {
    state.heroForce = null;   // v39.20
    const m = M[id];
    { const HU = { M06: 'hero:wren', M15: 'hero:torvald', M19: 'hero:quill' }[id]; if (m && HU) { m.unlock = m.unlock || []; if (!m.unlock.includes(HU)) m.unlock.push(HU); } }   // v39.20 hero unlocks on win if (!m || !missionOpen(id)) return false;
    if (SAVE.diff === 'veryhard' && !vhOpen(m.act)) SAVE.diff = 'hard';
    if (m.act >= 2) { const own = SAVE.unlocks.filter(u => /^(pawn|archer|brute|wizard):/.test(u));
      const rq = Object.entries(reqUnits(m)).map(([a, b]) => a + ':' + b);
      S.preview = rq.filter(k => !unlocked(k));   // v39.1 required-but-unowned = trial for this mission only (never added to SAVE.unlocks)
      m.allowedUnits = [...new Set([...rq, ...(m.teach || []), ...A1_BASIC, ...own])].filter(u => !(m.noWorkers && u === 'worker')); } else S.preview = [];
    const aiBase = SAVE.diff === 'veryhard' && AI_LEVELS.brutal ? 'brutal' : (m.ai.level || 'normal');
    AI_LEVELS.story = Object.assign({}, AI_LEVELS[aiBase], { income: m.ai.income || 1, think: m.ai.think || AI_LEVELS[m.ai.level || 'normal'].think, heroWave: 99, heroArmy: 99 });
    const prevArmy = SETTINGS.army; SETTINGS.army = 'blue';
    S.active = true; S.m = m; S.team = 'blue';
    startMatch('cpu', 'story', { mission: id });
    SETTINGS.army = prevArmy;
    state.map = m.map || 'arena'; bgCache = null; mapBgKey();
    state.loadout = { blue: storyLoadout(m), red: Object.assign({}, DEFAULT_LOADOUT, m.region === 'eastmarch' ? { archer: 'flame', pawn: 'sword' } : {}) };
    state.leaders = { blue: 'rufus', red: m.region === 'eastmarch' ? 'felix' : m.enemy === 'drill' ? 'drill' : (m.enemyArmy === 'silver' ? 'cline' : 'necro') };   // v39.21 Silver Army (M17-M18)
    if (m.act >= 2) { AI_LEVELS.story.income *= ({ easy: 0.8, normal: 1, hard: 1.2, veryhard: 1.45 })[SAVE.diff] || 1;   // v38: Act 2+ difficulty curve (Act 1 untouched)
      if (SAVE.diff === 'hard' || SAVE.diff === 'veryhard') AI_LEVELS.story.think = AI_LEVELS[aiBase].think;
      state.loadout.red = Object.assign({}, DEFAULT_LOADOUT, m.act === 2 ? { archer: 'long', wizard: 'priest' } : { brute: 'heavy', pawn: 'shield' }, m.enemyLoadout || {});
      state.leaders.red = m.leader || (m.act === 2 ? 'glade' : 'cline');
      if (m.redCore) { const c = state.cores.red; c.maxHp = Math.round(c.maxHp * m.redCore); c.hp = c.maxHp; } }
    if (m.blueLeader) state.leaders.blue = m.blueLeader;   // v39.17 Act 5 Drevlar's army
    if (window.armyStartFix) armyStartFix();   // v39.9 ARMY_TUNE: re-time wave clocks for the story leaders
    AIS.red.strat = AIS.red.strat0 = m.ai.strat || 'balanced'; AIS.red.switches = 0;
    state.blueGold = m.gold || 100;
    { const u = upOf(m.region), N = UP.names[m.region];   // v31 region upgrades for this region's battles
      if (u.walls) { const c = state.cores.blue; c.maxHp = Math.round(c.maxHp * (1 + 0.05 * u.walls)); c.hp = c.maxHp; }
      state.costMod = { blue: N && u.barracks ? { [N.sig]: 5 * u.barracks } : {} };
      const pw = m.power && unlocked('power:' + m.power) ? m.power : SAVE.power;   // v38: a mission that teaches an order equips it
      if (pw && KING_POWERS[pw] && (unlocked('power:' + pw) || Object.keys(UP.names).some(rk => UP.names[rk].power === pw && powerOpen(rk)))) setKingPowers({ blue: pw, red: null });
      if (m.power && KING_POWERS[m.power] && !unlocked('power:' + m.power)) setKingPowers({ blue: m.power, red: null });   // v38.1: the teaching mission lends its order
      if (state.kp.blue && m.act >= 2) state.kp.blue.m = 25; }
    if (m.noWorkers) state.units.filter(u => u.team === 'blue' && u.type === 'worker').forEach(u => { u.dead = true; });
    if (m.region === 'eastmarch' && unlocked('bonus:worker_east')) spawnWorker('blue', 'MID');     // M04 reward: +1 starting worker
    const R = S.R = { t: 0, obj: {}, lost: 0, minCoreFrac: 1, turretsLost: 0, spent: 0, jousts: 0, lastJoust: -9, hazards: [], done: null, msgs: [] };
    (m.objectives || []).forEach((o, i) => setupObjective(o, i));
    R.stage = stageInit(m);   // v37 level staging (null when the mission has no stage block)
    if (m.boss) spawnBoss(m.boss);
    if (window.dmgHook && window.dmgHook._storyHook) window.dmgHook = window.dmgHook._prev || null;
    const prevDmg = window.dmgHook;
    S.prevDmgHook = prevDmg;
    window.dmgHook = (owner, dealt, target) => {
      if (prevDmg) prevDmg(owner, dealt, target);
      if (owner && owner.team === 'blue' && target && target.team === 'red') {   // v35.9 tutorial combo events
        if (owner.type === 'archer' && target.markUntil > state.gameTime) R.tComboHit = true;
        if (owner.type === 'brute' && target.scorchUntil > state.gameTime) R.tScorchHit = true; }
      if (owner && owner.type === 'cavalier' && owner.team === 'blue' && owner.chargeState === 'charge' && state.gameTime - R.lastJoust > 1.2 && target instanceof Unit) { R.jousts++; R.lastJoust = state.gameTime; }
    };
    window.dmgHook._storyHook = true; window.dmgHook._prev = prevDmg;
    S.renderHud(); document.getElementById('story-hud').classList.remove('hidden');
    tutStart(m);   // v35.9 staged tutorial (off for replays of won missions / when Tutorial tips are Off)
    setTimeout(() => toast(m.name.toUpperCase(), '#fde68a'), 500);
    return true;
  };
  // v28 guarded barns: enemy pawns stand guard at every farmstead. Felix's pawns muster at HALF rate while the
  // guards hold; each guard killed raises the enemy pawn rate one step, back to full when all are down.
  // Guards per farm by difficulty: Easy 1, Normal 2, Hard 3 (step = 50% / total guards).
  const GUARDS = { easy: 1, normal: 2, hard: 3, veryhard: 4 };
  function spawnBarnGuards(o) {
    const R = S.R, per = GUARDS[SAVE.diff] || 2; R.guards = []; R.barnRate = 0.5; R.pawnAcc = 0; R.guardsDown = 0;
    o.zones.forEach((z, zi) => { for (let g = 0; g < per; g++) {
      const u = spawnUnit('pawn', 'red', 'C', 0); u.x = LANE_X + (g - (per - 1) / 2) * 34; u.y = z.y - 10 + (g % 2) * 14;
      u.speed = 0; u.guard = zi; u.variant = 'shield'; u.maxHp = u.hp = Math.round(u.hp * 1.8); u.lagHp = u.hp; u.atk *= 1.2; u.resist = Object.assign({}, u.resist, { ranged: Math.max(u.resist.ranged || 0, 0.3) }); R.guards.push(u); } });
    const inc = { easy: 1.0, normal: 1.3, hard: 1.6, veryhard: 1.9 }[SAVE.diff] || 1.3;   // v28: barn missions scale the enemy economy with difficulty
    AI_LEVELS.story.income *= inc; if (SAVE.diff === 'hard') AI_LEVELS.story.think = AI_LEVELS.hard.think;
  }
  S.pawnsFor = function (team) {           // pawns per wave (index.html triggerWave hook)
    const R = S.R; if (!R || team !== 'red' || R.barnRate == null) return 4;
    R.pawnAcc += 4 * R.barnRate; const n = Math.floor(R.pawnAcc + 1e-6); R.pawnAcc -= n; return n;
  };
  function tickGuards() {
    const R = S.R; if (!R.guards) return;
    const down = R.guards.filter(u => u.dead).length;
    if (down > R.guardsDown) { R.guardsDown = down; R.barnRate = 0.5 + 0.5 * down / R.guards.length;
      toast(down === R.guards.length ? 'Last guard down! Felix musters at full strength.' : `Guard down! Felix musters faster (${Math.round(R.barnRate * 100)}%)`, '#fb923c'); S.bark('guard_down'); }
  }
  function setupObjective(o, i) {
    const R = S.R, st = R.obj[i] = { o, done: false, failed: false };
    if (o.k === 'hold') { st.idx = 0; st.held = o.zones.map(() => 0); st.owned = o.zones.map(() => false); st.loseT = o.zones.map(() => 0); st.allAtOnce = false;
      if (o.guards) spawnBarnGuards(o); }
    if (o.k === 'defend') { st.enemyT = 0; }
    if (o.k === 'beacons') { st.lit = o.ys.map(() => false); }
    if (o.k === 'evac') { st.spawned = 0; st.saved = 0; st.lost = 0; st.next = 3; }
    if (o.k === 'intercept' || o.k === 'escort') { st.spawned = 0; st.killed = 0; st.arrived = 0; st.next = o.k === 'escort' ? 6 : 8; }
    if (o.k === 'rescue') { st.cages = o.cages.map(c => ({ c, prog: 0, freed: false, u: storyUnit({ type: 'cage', team: 'neutral', x: LANE_X, y: c.y, hp: 1e9, speed: 0, radius: 16 }) })); st.cages.forEach(c => { c.u.untargetable = true; }); }
    if (o.k === 'protect') { const pp = ((S.m && S.m.stage && S.m.stage.props) || []);   // v39.1 the hit box sits on its bound prop (off the lane)
      st.structs = o.structs.map(s => { const bp = pp.find(q => q.bind === 'protect:' + s.name); return storyUnit({ type: 'structure', team: 'blue', x: bp ? bp.x * WORLD_W : (s.x || LANE_X + 70), y: s.y, hp: s.hp || 600, speed: 0, radius: 20, label: s.name }); }); }
    if (o.k === 'vip') { st.u = storyUnit({ type: 'vip', team: 'blue', x: LANE_X, y: state.cores.blue.y - 90, hp: o.hp || 500, speed: o.speed || 18, radius: 15, label: o.name }); const sv = S.m && S.m.stage && (S.m.stage.npcs || []).filter(d => d.spawnAs && d.spawnAs.vip && /^npc_/.test(d.sprite)).pop(); if (sv) st.u.npcSprite = sv.sprite; const sl = S.m.stage && (S.m.stage.npcs || []).find(d => d.spawnAs && d.spawnAs.vip && d.sprite === 'npc_supply_sled'); if (sl) st.u.npcSled = sl.sprite; }   // v39.4 Ruphene rides Cut's sled
    if (o.k === 'survive' || o.k === 'deadline') { st.left = o.secs; }
    if (o.k === 'spire') { st.u = storyUnit({ type: 'spire', team: 'red', x: LANE_X + 70, y: state.cores.red.y + 110, hp: Math.round(o.hp * (BOSS_DIFF[SAVE.diff] || 1)), speed: 0, radius: 22 }); st.u.label = o.name; st.u.crystalSpire = true; st.u.untargetable = true; st.healT = 3; }   // v39.13 M21 crystal spire
    if (o.k === 'totem') { const n = o.n || 3, hp = Math.round((o.hp || 500) * (BOSS_DIFF[SAVE.diff] || 1)); st.totems = []; for (let i = 0; i < n; i++) { const u = storyUnit({ type: 'totem', team: 'red', x: LANE_X + (i - (n - 1) / 2) * 70, y: state.cores.red.y + 200 + (i % 2) * 30, hp, speed: 0, radius: 20, label: (o.name || 'Bone Totem') + ' ' + (i + 1) }); u.noHeal = true; st.totems.push(u); } }   // v39.26: farther in front of the nexus so they can be reached; no ally heal/recharge
  }
  // v34 THREE-BAR BOSS: each health bar is one phase. When a bar empties the boss flees to his fortress (his nexus),
  // untargetable, heals to full and returns with stronger powers. Only the 3rd bar kills him; then his nexus
  // drops to turret-level HP. Bar HP scales with the story difficulty.
  const BOSS_DIFF = { easy: 0.7, normal: 1, hard: 1.3, veryhard: 1.6 };
  const BOSS_PH = { 1: { atk: 1, interval: 1, fx: { r: 40, f: 0.18 } }, 2: { atk: 1.1, interval: 0.9, fx: { r: 48, f: 0.22 } }, 3: { atk: 1.2, interval: 0.85, fx: { r: 56, f: 0.26 } } };
  function spawnBoss(b) {
    const hp = Math.round(b.hp * (BOSS_DIFF[SAVE.diff] || 1)); S.bossName = bossOf(S.m).short;
    const u = new Unit({ type: 'archer', team: 'red', lane: 'C', x: LANE_X, y: b.y, hp, atk: b.atk, range: b.range, interval: b.interval, speed: b.speed, radius: 22, resist: { ranged: 0.3, magic: 0.3 } });
    u.boss = true; u.bossArt = bossOf(S.m).art;   // v39.7 per-mission boss art (M16 Glade, M24 Cline) u.variant = 'flame'; u.burn = [6, 3]; u.baseAtk = b.atk; u.baseInt = b.interval; u.bossFx = Object.assign({ kind: 'flame' }, BOSS_PH[1].fx);
    state.units.push(u); S.R.boss = u; S.R.phase = 1; S.R.rainT = 6;
  }
  function bossPhase(u, ph) {
    const P = BOSS_PH[ph]; S.R.phase = ph; u.atk = Math.round(u.baseAtk * P.atk); u.attackInterval = u.interval = u.baseInt * P.interval; u.bossFx = Object.assign({ kind: 'flame' }, P.fx);
    if (u.stats) { u.stats.atk = u.atk; }
  }
  // called from dealDamage when the boss hits 0 HP; true = handled (he flees instead of dying)
  S.bossDown = function (u) {
    const R = S.R; if (!R || u !== R.boss || R.phase >= 3) return false;
    u.hp = 1; u.lagHp = 1; u.retreat = true; u.untargetable = true; u.burnT = 0; u.stunT = 0; R.bossFlee = R.phase + 1;
    createSparks(u.x, u.y, '#fb923c', 24); state.shake = Math.max(state.shake || 0, 0.4);
    toast(R.phase === 1 ? (S.bossName || 'FELIX') + ' FLEES TO ' + bossOf(S.m).fort.toUpperCase() + '!' : (S.bossName || 'FELIX') + ' FLEES AGAIN! ONE BAR LEFT', '#fde68a'); S.bark('felix_flee');
    return true;
  };

  S.allow = function (team, c) {           // limited army / unlock gating for the story player
    if (team !== 'blue' || !S.m) return true;
    if (c.k === 'node' || c.k === 'tup') return true;
    let cards = S.m.cards || ['worker', 'archers', 'brutes', 'wizards', 'turret'];
    const au = S.m.allowedUnits;   // v35.9
    if (au) cards = cards.filter(k => au.some(a => a === k || a.split(':')[0] === ({ archers: 'archer', brutes: 'brute', wizards: 'wizard' }[k] || k)));
    if (c.k === 'hero' && S.m && S.m.heroTrial && S.R) S.R.trialHero = true;
    if (c.k === 'hero' && S.m && S.m.id === 'M05') { if (!c.quiet && team === myTeam()) toast('Not needed this mission', '#fca5a5'); return false; }   // v37.5: no Outrider (M04 hero card) carries into M05
    if (c.k === 'hero') { const ok = (!au || au.some(a => a.startsWith('hero:'))) && (unlocked('hero:cavalier') || unlocked('hero:wren') || !!(S.R && S.R.trialHero) || !!(S.m && S.m.playerNecro)); if (!ok && !c.quiet && team === myTeam()) toast('Not needed this mission', '#fca5a5'); return ok; }
    if (!cards.includes(c.k)) { if (team === myTeam() && !c.quiet) toast('Not needed this mission', '#fca5a5'); return false; }
    if (S.m.cap && CADENCE_INFO[c.k] && (state.blueCadence.archers + state.blueCadence.wizards + state.blueCadence.brutes) >= S.m.cap) { if (!c.quiet) toast('Army limit reached', '#fca5a5'); return false; }
    return true;
  };
  S.cardAllowed = function (id) {
    const k = { 'btn-buy-worker': 'worker', 'btn-buy-archer': 'archers', 'btn-buy-brute': 'brutes', 'btn-buy-wizard': 'wizards', 'btn-buy-turret': 'turret', 'btn-buy-hero': 'hero' }[id];
    return !k || S.allow('blue', { k, quiet: true });
  };

  // per-frame mission logic (called from update())
  S.tick = function (dt) {
    const R = S.R, m = S.m; if (!R || R.done) return;
    R.t += dt;
    const cb = state.cores.blue; if (R.nexusFloor && cb.hp < cb.maxHp * R.nexusFloor) cb.hp = cb.maxHp * R.nexusFloor; if (R.redFloor) { const cr = state.cores.red; if (cr.hp < cr.maxHp * R.redFloor) cr.hp = cr.maxHp * R.redFloor; }   // v39.20 scene floors
    if (m.nexusFloor && cb.hp < cb.maxHp * m.nexusFloor) cb.hp = cb.maxHp * m.nexusFloor;   // v36.4 M01: can't be lost unfairly
    if (m.redFloor) { const cr = state.cores.red; if (cr.hp < cr.maxHp * m.redFloor) cr.hp = cr.maxHp * m.redFloor; }   // gold mission: the nexus isn't the goal
    if (m.allies && (R.allyT = (R.allyT == null ? 6 : R.allyT) - dt) <= 0) { R.allyT = m.allies.every; m.allies.units.forEach(typ => { const u = spawnUnit(typ, 'blue', (R.allyN=(R.allyN||0)+1)%2?'L':'C', 0); if (u) { u.silverArmy = !!m.allies.silver; u.allySquad = true; u.y = cb.y - 90 - Math.random()*20; } }); }   // v39.21 Brannock's Silver squad (real silver-art allies)
    R.minCoreFrac = Math.min(R.minCoreFrac, cb.hp / cb.maxHp);
    S.tickGate();
    if (m.brannock && !R.bran && R.t > 2) { const st = Object.assign({}, UNIT_STATS.brute, { type: 'brute', team: 'blue', lane: 'C', x: LANE_X - 24, y: cb.y - 80 }); const u = new Unit(st); u.maxHp = u.hp = Math.round(u.maxHp * 3); u.atk = Math.round(u.atk * 1.5); u.hero3 = 'BRANNOCK'; u.silverArmy = true; u.allySquad = true; state.units.push(u); R.bran = u; toast('COMMANDER BRANNOCK JOINS YOU!', '#e5e7eb'); }   // v39.21 Brannock: Silver Army hero
    // v39.22 Act 4: flank armies, pirate longboat, real green/yellow reinforcements
    S.flankX = function (side) { return side > 0 ? Math.min((typeof WORLD_W === 'number' ? WORLD_W : 440) - 36, LANE_X + LANE_HALF_W + 72) : Math.max(36, LANE_X - LANE_HALF_W - 72); };
    S.ensureLandingBoat = function (side) {
      const R = S.R; if (!R) return null;
      if (R.landingBoat) return R.landingBoat;
      const destX = S.flankX(side == null ? -1 : side);
      const y = ((state.cores.red.y + (state.cores.blue ? state.cores.blue.y : 1800)) / 2) - 40;
      const startX = destX < LANE_X ? -90 : (typeof WORLD_W === 'number' ? WORLD_W : 440) + 90;
      R.landingBoat = { x: startX, y: y, destX: destX, side: destX < LANE_X ? -1 : 1, arrived: false };
      return R.landingBoat;
    };
    S.tickLandingBoat = function (dt) {
      const b = S.R && S.R.landingBoat; if (!b || b.arrived) return;
      const dir = Math.sign(b.destX - b.x) || -1;
      b.x += 110 * dir * dt;
      if ((dir >= 0 && b.x >= b.destX) || (dir <= 0 && b.x <= b.destX)) { b.x = b.destX; b.arrived = true; toast('A LANDING BOAT HITS THE BANK!', '#fca5a5'); }
    };
    S.spawnFactionWave = function (fac, n) {
      const R = S.R; if (!R) return;
      const types0 = fac === 'pirate' ? ['pawn', 'pawn', 'archer', 'archer', 'brute'] : ['pawn', 'pawn', 'brute', 'archer', 'pawn'];
      const types = types0.slice(0, n || types0.length);
      const boat = fac === 'pirate' && R.landingBoat;
      const x0 = boat ? boat.x : S.flankX(fac === 'outlaw' ? -1 : 1);
      const y0 = boat ? boat.y - 8 : (state.cores.red.y + 90);
      types.forEach((tp, i) => {
        const st0 = Object.assign({}, UNIT_STATS[tp] || UNIT_STATS.pawn, { type: tp, team: 'red', lane: i % 2 ? 'L' : 'R', x: x0 + (i % 2 ? -18 : 18) + (Math.random() - 0.5) * 10, y: y0 + i * 16 });
        const u = new Unit(st0); u.faction = fac; u.rcArt = fac; state.units.push(u);
      });
      R.fwN = R.fwN || {}; R.fwN[fac] = (R.fwN[fac] || 0) + 1;
      toast((fac === 'pirate' ? 'PIRATES LAND ON THE FLANK!' : 'OUTLAWS HIT THE MINES!'), '#fca5a5');
    };
    S.spawnKingArmy = function (ka, first) {
      const R = S.R; if (!R) return;
      const army = ka.army || (ka.id === 'felix' ? 'green' : ka.id === 'glade' ? 'yellow' : 'blue');
      const side = ka.side != null ? ka.side : (ka.id === 'felix' ? 1 : -1);
      const x0 = S.flankX(side);
      const y0 = state.cores.blue.y - (first ? 240 : 200);
      const types = ka.units || ['pawn', 'pawn', 'archer'];
      types.forEach((tp, i) => {
        const st0 = Object.assign({}, UNIT_STATS[tp] || UNIT_STATS.pawn, { type: tp, team: 'blue', lane: i % 2 ? 'L' : 'R', x: x0 + (i % 2 ? -16 : 16), y: y0 - i * 22 });
        const u = new Unit(st0); u.kingAlly = true; u.allyArmy = army; state.units.push(u);
      });
      if (first) {
        const hero = Object.assign({}, UNIT_STATS.brute, { type: 'brute', team: 'blue', lane: 'C', x: x0, y: y0 + 24 });
        const u = new Unit(hero); u.maxHp = u.hp = Math.round(u.maxHp * 2.8); u.atk = Math.round(u.atk * 1.4);
        u.hero3 = ka.hero; u.kingAlly = true; u.allyArmy = army; state.units.push(u); R.kings[ka.id] = u;
        toast((ka.hero || ka.id.toUpperCase()) + (army === 'yellow' ? "'S YELLOW ARMY ARRIVES!" : army === 'green' ? "'S GREEN ARMY ARRIVES!" : ' ARRIVES!'), army === 'yellow' ? '#fde047' : '#4ade80');
      }
    };
    S.kingAllyOn = function (ka, R) {
      return String(ka.on || '').split('|').some(on => {
        on = on.trim();
        if (/^time:/.test(on)) return R.t >= +on.split(':')[1];
        if (/^boss_hp<=/.test(on)) return S.bossFrac() * 100 <= +on.split('<=')[1];
        if (/^nexus_hp<=/.test(on)) { const part = on.split('<=')[1] || ''; const n = parseFloat(part); const c = /enemy/.test(part) ? state.cores.red : state.cores.blue; return c.hp <= c.maxHp * n / 100; }
        return false;
      });
    };
    if ((m.factionWaves && m.factionWaves.alt === 'pirate') || (m.id === 'M24' && R.pirateCalled)) {
      if (m.factionWaves && m.factionWaves.alt === 'pirate' && !R.landingBoat) S.ensureLandingBoat(-1);
      S.tickLandingBoat(dt);
    }
    if (m.factionWaves) {   // v39.22: actually spawn the flank faction (and the M24 'also' outlaws)
      const fw = m.factionWaves; R.fwT = (R.fwT == null ? (fw.first || 50) : R.fwT) - dt;
      if (R.fwT <= 0) { R.fwT = fw.every || 40;
        if (fw.alt === 'pirate' && R.landingBoat && !R.landingBoat.arrived) { R.landingBoat.x = R.landingBoat.destX; R.landingBoat.arrived = true; }
        S.spawnFactionWave(fw.alt, fw.n || 5);
        if (fw.also && (R.fwN[fw.alt] || 0) === 2) S.spawnFactionWave(fw.also, 5); } }
    if (m.kingAllies) {   // v39.22: Felix green from the east edge, Glade yellow from the west; follow-up waves so two armies keep fighting together
      R.kings = R.kings || {}; R.allyArrived = R.allyArrived || {}; R.kingWaveT = R.kingWaveT || {};
      m.kingAllies.forEach(ka => {
        if (!R.allyArrived[ka.id] && S.kingAllyOn(ka, R)) { R.allyArrived[ka.id] = true; R.kingWaveT[ka.id] = 18; S.spawnKingArmy(ka, true); }
        else if (R.allyArrived[ka.id]) { R.kingWaveT[ka.id] = (R.kingWaveT[ka.id] || 18) - dt;
          if (R.kingWaveT[ka.id] <= 0) { R.kingWaveT[ka.id] = 20; S.spawnKingArmy(ka, false); } }
      }); }
    if (m.id === 'M24' && R.boss) {   // v39.22: Drevlar actually calls pirates then outlaws at the scripted HP bars
      if (!R.pirateCalled && S.bossFrac() * 100 <= 66) { R.pirateCalled = true; S.ensureLandingBoat(1); if (R.landingBoat) { R.landingBoat.x = R.landingBoat.destX; R.landingBoat.arrived = true; } S.spawnFactionWave('pirate', 6); }
      if (!R.outlawCalled && S.bossFrac() * 100 <= 33) { R.outlawCalled = true; S.spawnFactionWave('outlaw', 6); } }
    if (m.commander === 'Glade') state.units.forEach(u => { if (u.team === 'blue' && u.type === 'worker' && (u.dead || u.hp <= 0) && !u._ml) { u._ml = 1; R.minerLost = (R.minerLost || 0) + 1; } });
    if (m.factionWaves && m.factionWaves.alt === 'pirate') { const mines = (typeof state.mines !== 'undefined' && state.mines) ? state.mines.filter(mm => mm.team === 'blue') : []; if (mines.length) state.units.forEach(u => { if (!u.dead && u.faction === 'pirate' && mines.some(mn => Math.hypot(u.x - mn.x, u.y - mn.y) < 40)) R.pirateMine = true; }); }

    if (m.finale && S.finaleTick) S.finaleTick(dt);
    if (HERO_SCENES[m.id]) HERO_SCENES[m.id](dt, R);   // v39.20 hero story scenes   // v39.17 Act 5
    if (m.countLost) state.units.forEach(u => { if (u.team === 'blue' && !u.story && (u.dead || u.hp <= 0) && !u._lc) { u._lc = 1; R.lostN = (R.lostN || 0) + 1; } });
    const B = blueArmy(), Rd = redArmy();
    for (const st of Object.values(R.obj)) tickObjective(st, dt, B, Rd);
    if (R.stage) stageTick(dt);
    (m.hazards || []).forEach((h, i) => tickHazard(h, i, dt));
    if (R.boss) tickBoss(dt);
    tickGuards();
    tickSurge(dt, B, Rd);
    if (S.tutTick) S.tutTick(dt);
    if ((R.hudT = (R.hudT || 0) - dt) <= 0) { R.hudT = 0.25; S.renderHud(); }
  };
  // v39.6 Tide Surge: Normal 1x, Hard/Very Hard 2x per battle. When the fight is clearly lopsided for ~4s the
  // computer turns the tide: the losing side gets +15% dmg / +10% speed for 6s (enemy also gets a 2-pawn burst).
  const SURGE = { normal: 1, hard: 2, veryhard: 2 }, SURGE_NO = { P0: 1, M01: 1, M02: 1 };
  const armyPow = a => a.reduce((s, u) => s + Math.max(0, u.hp) + 8 * (u.atk || 0), 0);
  S.surgeInfo = () => S.R && S.R.surge;
  function tickSurge(dt, B, Rd) {
    const R = S.R, m = S.m, max = SURGE[SAVE.diff] || 0;
    if (!max || SURGE_NO[m.id] || m.tutorial || !state.surgeT) return;
    const G = R.surge = R.surge || { n: 0, cd: 0, hold: 0, log: [] };
    G.cd -= dt; if (G.n >= max || G.cd > 0 || R.t < 25) return;
    const T = S.T; if (T && T.on && (T.box || T.i < T.steps.length)) { G.hold = 0; return; }   // tutorial / briefing beats
    if (R.stage && R.stage.chain) { G.hold = 0; return; }                                            // staged dialogue
    if (R.boss && (R.bossFlee || R.boss.retreat || R.boss.rally)) { G.hold = 0; return; }           // boss intros / phase swaps
    const pb = armyPow(B), pr = armyPow(Rd), cb = state.cores.blue, cr = state.cores.red;
    const gap = cr.hp / cr.maxHp - cb.hp / cb.maxHp;   // + = player ahead on nexus HP
    let side = 0;
    if (pb > 450 && pb >= 2.5 * Math.max(pr, 60)) side = 1; else if (pr > 450 && pr >= 2.5 * Math.max(pb, 60)) side = -1;
    else if (gap > 0.4 && pb >= 1.6 * pr) side = 1; else if (gap < -0.4 && pr >= 1.6 * pb) side = -1;
    if (!side || (G.side && G.side !== side)) { G.hold = side ? 0 : Math.max(0, G.hold - dt * 2); G.side = side; return; }
    if (side > 0 && m.type === 'DEF') { G.hold = 0; return; }   // defend missions: never rally the attacker against a winning hold
    G.side = side; G.hold += dt; if (G.hold < 4) return;
    G.n++; G.cd = 45; G.hold = 0; G.log.push({ t: Math.round(R.t), side });
    const team = side > 0 ? 'red' : 'blue'; state.surgeT[team] = 6;
    if (team === 'red') { for (let i = 0; i < (SAVE.diff === 'normal' ? 0 : 2); i++) { const u = spawnUnit('pawn', 'red', 'C', 0); u.y += i * 14; } toast('THE ENEMY RALLIES!', '#f87171'); }
    else { B.forEach(u => { u.hp = Math.min(u.effectiveMaxHp || u.maxHp || u.hp, u.hp + 0.15 * (u.effectiveMaxHp || u.maxHp || u.hp)); }); toast('YOUR TROOPS RALLY!', '#60a5fa'); }
    S.surgeBanner(team);
    try { sound.playHorn(); } catch (e) {}
  }
  S.surgeBanner = function (team) {
    let el = document.getElementById('st-surge'); if (el) el.remove();
    el = document.createElement('div'); el.id = 'st-surge';
    el.style.cssText = 'position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 120px);transform:translateX(-50%);z-index:60;pointer-events:none;padding:8px 16px;border-radius:12px;font:900 15px system-ui;letter-spacing:.06em;color:#fff;text-shadow:0 2px 4px #000;white-space:nowrap;box-shadow:0 0 24px ' + (team === 'red' ? '#ef4444' : '#3b82f6') + ';background:' + (team === 'red' ? 'linear-gradient(90deg,#7f1d1d,#dc2626,#7f1d1d)' : 'linear-gradient(90deg,#1e3a8a,#2563eb,#1e3a8a)');
    el.innerHTML = team === 'red' ? '\u2694\uFE0F THE ENEMY RALLIES! <span style="font-size:11px;opacity:.85">6s</span>' : '\u{1F6E1}\uFE0F YOUR TROOPS RALLY! <span style="font-size:11px;opacity:.85">6s</span>';
    document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
  };
  // v39.21 M17: the gate IS the enemy nexus. States: whole (>50%), cracking (<=50%), broken (0%).
  S.tickGate = function () {
    const ST = S.R && S.R.stage, N = ST && ST.nexus && ST.nexus.enemy, c = state.cores && state.cores.red;
    if (!N || !N.cfg || !N.cfg.states || !c) return;
    const sts = N.cfg.states;
    if (!sts.includes('damaged') && !sts.includes('broken')) return;
    const frac = c.maxHp ? c.hp / c.maxHp : 1;
    let st = 'normal';
    if (c.hp <= 0 || frac <= 0.02) st = sts.includes('broken') ? 'broken' : sts[sts.length - 1];
    else if (frac <= 0.5) st = sts.includes('damaged') ? 'damaged' : (sts[1] || sts[0]);
    if (N.state !== st) {
      N.state = st;
      if (st === 'damaged') { toast('THE GATE IS CRACKING!', '#fde68a'); state.shake = Math.max(state.shake || 0, 0.45); }
      if (st === 'broken') { toast('THE GATE IS BREACHED!', '#86efac'); state.shake = Math.max(state.shake || 0, 0.7); try { createSparks(c.x, c.y, '#d6d3d1', 28); } catch (e) {} }
    }
  };
  S.nexusSize = function (team) {   // M17 gate draws larger than a keep nexus
    const ST = S.R && S.R.stage, N = ST && ST.nexus && ST.nexus[team === 'blue' ? 'ally' : 'enemy'];
    if (N && N.cfg && N.cfg.sprite && /gate/.test(N.cfg.sprite)) return 300;
    return 0;
  };
  // v39.21 M18 mercy: Silver Army soldiers are knocked down and crawl home, not killed.
  S.knockout = function (target) {
    if (!(S.m && S.m.mercy) || !target || target.ko || target.dead || target.boss || target.hero3 || target.heroKey || target.story) return false;
    if (target.team !== 'red' || target.type === 'worker') return false;
    if (target instanceof (window.Turret || function () {})) return false;
    target.ko = true; target.untargetable = true; target.atk = 0; target.speed = Math.max(14, (target.speed || 20) * 0.45);
    target.hp = Math.max(1, target.hp); target.koT = 0; target.koHome = (state.cores.red && state.cores.red.y) || 200;
    try { addFloatingText(target.x, target.y - 28, 'DOWN', '#e5e7eb', 13, true); } catch (e) {}
    return true;
  };
  S.koTick = function (u, dt) {
    if (!u || !u.ko) return;
    u.koT = (u.koT || 0) + dt;
    const dest = u.koHome != null ? u.koHome : ((state.cores.red && state.cores.red.y) || 0);
    const dy = dest - u.y, step = (u.speed || 16) * dt;
    if (Math.abs(dy) > 6) u.y += Math.sign(dy) * Math.min(step, Math.abs(dy));
    u.x += Math.sin((u.koT || 0) * 6) * 8 * dt;   // crawl wobble
    if (u.koT > 2.6 || Math.abs(dy) < 8) {
      u.dead = true; u.hp = 0; u.ko = false;
      // crawl-off: no death bones, no soul, not a 'kill'
    }
  };
  function tickObjective(st, dt, B, Rd) {
    const o = st.o, R = S.R;
    if (o.k === 'hold') {
      o.zones.forEach((z, i) => {
        const b = zoneCount(z, B), r = zoneCount(z, Rd);
        const active = o.mode !== 'sequence' || i === st.idx || st.owned[i];
        if (!active) return;
        if (!st.owned[i]) {
          if (b > 0 && b > r) st.held[i] = Math.min(o.secs, st.held[i] + dt); else if (r > b) st.held[i] = Math.max(0, st.held[i] - dt * 0.5);
          if (st.held[i] >= o.secs) { st.owned[i] = true; st.loseT[i] = 0; if (o.pay) { state.blueGold += o.pay; addFloatingText(LANE_X, z.y, '+' + o.pay + 'g REPLANTED!', '#4ade80', 16); } if (o.mode === 'sequence') st.idx = Math.max(st.idx, i + 1); toast(z.name + ' recaptured!', '#4ade80'); S.bark('farm_won'); }
        } else if (r > 0 && b === 0) {                        // enemy retakes a farm it sits in for 10s
          st.loseT[i] += dt; if (st.loseT[i] > 10) { st.owned[i] = false; st.held[i] = 0; st.everLost = true; toast(z.name + ' lost!', '#f87171'); S.bark('farm_lost'); if (o.mode === 'sequence') st.idx = Math.min(st.idx, i); }
        } else st.loseT[i] = Math.max(0, st.loseT[i] - dt);
      });
      if (st.owned.every(Boolean)) { st.allAtOnce = true; st.done = true; }
    } else if (o.k === 'defend') {
      const z = o.zone, b = zoneCount(z, B), r = zoneCount(z, Rd);
      if (r > 0 && r > b) st.enemyT += dt;
      st.left = Math.max(0, o.secs - R.t);
      if (st.enemyT >= o.maxEnemy) st.failed = true; else if (st.left <= 0) st.done = true;
    } else if (o.k === 'beacons') {
      o.ys.forEach((y, i) => { if (!st.lit[i] && B.some(u => Math.abs(u.y - y) < 30)) { st.lit[i] = true; const nLit = st.lit.filter(Boolean).length; toast('Lantern lit! (' + nLit + '/3)', '#fde68a'); S.bark(nLit >= 3 ? 'lantern_3' : nLit === 2 ? 'lantern_2' : 'lantern'); createSparks(LANE_X + 80, y, '#facc15', 16); } });
      st.done = st.lit.every(Boolean);
    } else if (o.k === 'evac') {
      st.next -= dt;
      if (st.spawned < o.count && st.next <= 0) {
        st.next = o.every; st.spawned++;
        const u = storyUnit({ type: 'civilian', team: 'blue', x: LANE_X + (Math.random() - 0.5) * 60, y: o.fromY, hp: 90, speed: 34, radius: 11 });
        u.goal = state.cores.blue.y - 40; u.evac = st; if (S.m.stage) S.stageSpawnAs(u, st.spawned);
      }
      if (st.lost > o.lossMax) st.failed = true;
      else if (st.spawned >= o.count && st.saved + st.lost >= o.count) st.done = true;
    } else if (o.k === 'intercept' || o.k === 'escort') {
      st.next -= dt;
      if (st.spawned < o.count && st.next <= 0) {
        st.next = o.every; st.spawned++;
        const esc = o.k === 'escort';
        const u = storyUnit({ type: 'wagon', team: esc ? 'blue' : 'red', x: LANE_X + (esc ? 30 : -30), y: esc ? state.cores.blue.y - 120 : 1500, hp: esc ? 420 : 300, speed: esc ? 20 : 24, radius: 16 });
        u.goal = esc ? NODE_POS.blue.FAR.y : state.cores.red.y + 60; u.wagon = st;
      }
      const resolved = st.killed + st.arrived;
      if (o.k === 'intercept') { if (st.arrived > o.count - o.need) st.failed = true; else if (st.killed >= o.need && resolved >= Math.min(o.count, st.spawned) && (st.spawned >= o.count || st.killed >= o.need + 2)) st.done = true; if (st.killed >= o.need && st.spawned >= o.count && resolved >= o.count) st.done = true; }
      else { if (st.killed > o.count - o.need) st.failed = true; else if (st.arrived >= o.need) st.done = true; }
    } else if (o.k === 'rescue') {
      st.cages.forEach(c => {
        if (c.freed) return;
        const near = B.filter(u => Math.hypot(u.x - c.u.x, u.y - c.u.y) < 70).length, foes = Rd.filter(u => Math.hypot(u.x - c.u.x, u.y - c.u.y) < 90).length;
        if (near > 0 && foes === 0) c.prog += dt; else c.prog = Math.max(0, c.prog - dt * 0.5);
        if (c.prog >= 3) {
          c.freed = true; c.u.dead = true; toast(c.c.name + ' is free!', '#4ade80'); S.bark('freed');
          if (c.c.hero) { R.trialHero = true; state.blueCadence.hero = 1; const h = spawnUnit('cavalier', 'blue', 'C', 0); h.y = c.c.y + 40; }
          else for (let k = 0; k < (c.c.n || 1); k++) { state.blueCadence[c.c.unit] = (state.blueCadence[c.c.unit] || 0) + 1; addOrder('blue', c.c.unit); }
        }
      });
      st.done = st.cages.every(c => c.freed);
    } else if (o.k === 'protect') {
      const lost = st.structs.filter(s => s.dead).length; st.lost = lost;
      if (lost > o.lossMax) st.failed = true; else st.done = true;   // v38 protect is a constraint: met while not failed
    } else if (o.k === 'vip') {
      if (st.u.dead) st.failed = true; else if (Math.abs(st.u.y - state.cores.red.y) < 135) st.done = true;
    } else if (o.k === 'minerKill') {   // v38.3 M01: kill N enemy miners
      st.ws = st.ws || new Set(); st.n = st.n || 0;
      state.units.forEach(u => { if (u.team === 'red' && u.type === 'worker' && !u.story) st.ws.add(u); });
      st.ws.forEach(u => { if (u.dead || u.hp <= 0) { st.n++; st.ws.delete(u); } });
      if (st.n >= o.count) st.done = true;
    } else if (o.k === 'gold') {
      st.mine = state.goldMined.blue || 0; st.theirs = state.goldMined.red || 0;
      if (st.mine >= o.target) st.done = true; else if (!o.solo && st.theirs >= o.target) st.failed = true;
    } else if (o.k === 'survive') {
      st.left = Math.max(0, o.secs - R.t);
      if (st.left <= 0 && !st.arrived) { st.arrived = true; st.done = true; toast('REINFORCEMENTS HAVE ARRIVED!', '#4ade80'); S.bark('reinf');
        (o.reinforce || [['brute', 4], ['archer', 4], ['pawn', 8]]).forEach(([ty, n]) => { for (let k = 0; k < n; k++) state.spawnQ.blue.push(ty); }); }
    } else if (o.k === 'deadline') {
      st.left = Math.max(0, o.secs - R.t);
      if (st.left <= 0) { st.failed = true; toast('THE ENEMY HOST HAS ARRIVED', '#f87171'); }
    } else if (o.k === 'boss') {
      st.done = !!(R.boss && R.boss.dead);
    } else if (o.k === 'spire') {   // v39.13: heals Cline until he is down to half; then it can be hit
      const u = st.u, b = R.boss;
      if (u.dead || u.hp <= 0) { if (!st.done) { st.done = true; R.spireFirst = !(b && b.dead); toast('THE SPIRE SHATTERS!', '#67e8f9'); R.shatteredSpire = { x: u.x, y: u.y }; } return; }
      if (u.untargetable && b && S.bossFrac() <= 0.5) { u.untargetable = false; toast('THE SPIRE IS EXPOSED! BRING IT DOWN', '#67e8f9'); }
      if (u.untargetable && b && !b.dead && !b.retreat && (st.healT -= dt) <= 0) { st.healT = 3; b.hp = Math.min(b.maxHp, b.hp + b.maxHp * 0.03); addFloatingText(b.x, b.y - 30, '+HEAL', '#67e8f9', 12); }
    } else if (o.k === 'finale') { st.done = !!(R.fin && R.fin.done);
    } else if (o.k === 'totem') {   // v39.15: win needs every bone totem down (plus boss)
      const left = (st.totems || []).filter(u => !u.dead && u.hp > 0);
      if (!left.length && !st.done) { st.done = true; toast('ALL BONE TOTEMS DESTROYED!', '#a3e635'); }
      else st.done = false;
    }
  }
  // story-only units (farmers, wagons, structures, cages, VIPs) — called from the unit loop
  S.VIP_GAP = 45;
  S.unitTick = function (u, dt) {
    u.soulAt = undefined;
    if (u.type === 'civilian' || u.type === 'wagon' || u.type === 'vip') {
      const goal = u.type === 'vip' ? state.cores.red.y + 100 : u.goal, d = goal - u.y;
      if (Math.abs(d) < 8) {
        u.dead = true;
        if (u.evac) { u.evac.saved++; if (u.npcSprite && S.R && S.R.stage) S.R.stage.tamSaved = true; addFloatingText(u.x, u.y - 14, 'SAFE!', '#4ade80', 13); }
        if (u.wagon) { u.wagon.arrived++; if (u.team === 'red') { state.redUpgradeLevel += 0.25; toast('A wagon reached Felix! His army burns hotter.', '#fb923c'); S.bark('wagon_in'); } else { state.blueGold += 120; addFloatingText(u.x, u.y, '+120g', '#facc15', 15); } }
        return;
      }
      let dy = Math.sign(d) * u.speed * dt;
      if (u.type === 'vip' && u.team === 'blue') {   // v39.1 escort: stay VIP_GAP behind the frontmost friendly fighter; hold (or ease back) when the front stalls/retreats
        const dir = Math.sign(d) || -1; let fr = null;
        for (const f of state.units) if (!f.dead && f.team === 'blue' && !f.story && f.type !== 'worker' && f.type !== 'turret' && (!fr || (f.y - fr.y) * dir > 0)) fr = f;
        const lim = fr ? fr.y - dir * S.VIP_GAP : null, ahead = lim == null ? 1 : (u.y - lim) * dir;   // >0 = she is level with / past the safe line
        if (lim == null || ahead >= 0) dy = ahead > 4 && lim != null ? -dir * Math.min(ahead, u.speed * 1.5 * dt) : 0;
        else dy = dir * Math.min(-ahead, u.speed * dt);
        u.vipHold = dy * dir <= 0;
      }
      u.y += dy; if (dy) u.walkAnim += dt * 6;
      u.x += (LANE_X + (u.team === 'blue' ? 25 : -25) - u.x) * 0.8 * dt;
    }
  };
  S.onUnitDeath = function (u) {
    if (!u.story) return;
    if (u.evac) { u.evac.lost++; addFloatingText(u.x, u.y - 14, 'FARMER LOST', '#f87171', 13); }
    if (u.wagon) { u.wagon.killed++; addFloatingText(u.x, u.y - 14, u.team === 'red' ? 'WAGON DESTROYED!' : 'WAGON LOST', u.team === 'red' ? '#4ade80' : '#f87171', 14); createSparks(u.x, u.y, '#f97316', 18); (S.R.wrecks = S.R.wrecks || []).push({ x: u.x, y: u.y, t: state.gameTime }); state.shake = Math.max(state.shake || 0, 0.25); }
  };
  function tickHazard(h, i, dt) {
    const R = S.R, hz = R.hazards[i] = R.hazards[i] || { t: h.every * 0.6, lines: [] };
    hz.t -= dt;
    if (hz.t <= 0) {
      hz.t = h.every * (R.boss && R.phase >= 2 ? 0.6 : 1);
      const lo = h.minY || 500, hi = h.maxY || 1750;
      const B = blueArmy(); const near = B.length ? B[Math.floor(Math.random() * B.length)].y : lo + Math.random() * (hi - lo);
      hz.lines.push({ y: Math.max(lo, Math.min(hi, near + (Math.random() - 0.5) * 80)), warn: h.warn, burn: h.dur });
    }
    hz.lines = hz.lines.filter(l => {
      if (l.warn > 0) { l.warn -= dt; return true; }
      l.burn -= dt; l.tick = (l.tick || 0) - dt;
      if (l.tick <= 0) { l.tick = 0.5; state.units.forEach(u => { if (!u.dead && u.team === 'blue' && u.type !== 'worker' && Math.abs(u.y - l.y) < h.h) dealDamage(u, Math.round(h.dps * 0.5), null, 'burn'); }); }
      return l.burn > 0;
    });
  }
  // v39.7 A3: per-mission boss table (name, labels, sprite, portrait). Act default: 1 Felix, 2 Glade, 3+ Cline.
  // Cline has no dedicated boss art yet: cline_boss.png is npc/npc_cline.webp upscaled (stand-in until Cut's half-lich art).
  const BOSSES = {
    M07: { name: 'King Felix', short: 'FELIX', art: 'felix_boss', portrait: 'felix_tainted', fort: 'his fortress' },
    M16: { name: 'Glade', short: 'GLADE', art: 'glade_boss', portrait: 'glade_tainted', fort: 'the stacks' },
    M24: { name: 'Cline', short: 'CLINE', art: 'cline_boss', portrait: 'cline', fort: 'the Light Keeper\u2019s tower' } };
  const bossOf = m => (m && BOSSES[m.id]) || (m && m.act === 2 ? BOSSES.M16 : m && m.act === 3 ? (BOSSES.M21 || BOSSES.M24) : m && m.act >= 4 ? BOSSES.M24 : BOSSES.M07);
  S.bossOf = bossOf;
  S.bossFrac = () => { const R = S.R, b = R && R.boss; if (!b) return 1; if (b.dead) return 0; return Math.max(0, ((3 - (R.phase || 1)) * b.maxHp + (b.retreat ? 0 : b.hp)) / (3 * b.maxHp)); };   // v39.13 whole 3-bar boss as 0..1
  const bossWho = () => bossOf(S.m).short;
  function tickBoss(dt) {
    const R = S.R, b = R.boss, cr = state.cores.red;
    if (b.dead) { if (!R.bossDown) { R.bossDown = true; cr.hp = Math.min(cr.hp, 1500); state.shake = 0.6; createSparks(cr.x, cr.y, '#4ade80', 30);   // nexus drops to turret-level HP
      toast(bossWho() + ' FALLS! THE NEXUS IS EXPOSED', '#4ade80'); S.bark('felix_down'); } return; }
    R.shieldHp = R.shieldHp || cr.hp; cr.hp = Math.max(cr.hp, R.shieldHp);          // nexus shielded while Felix stands
    if (R.bossFlee && !b.retreat) {                                               // healed at the fortress: back for the next phase
      const ph = R.bossFlee; R.bossFlee = 0; b.rally = true; b.rallyT = 12; bossPhase(b, ph);
      if (ph === 2) { toast('PHASE 2: ' + bossWho() + ' RETURNS \u2014 FIRE-LINES SPLIT THE LANE', '#fb923c'); S.bark('phase2'); }
      else { toast('PHASE 3: ' + bossWho() + ' RETURNS \u2014 RAIN OF ARROWS!', '#f87171'); S.bark('phase3'); }
    }
    if (b.retreat) return;
    if (R.phase >= 2 && !S.m.hazards) S.m._hz = S.m._hz || { k: 'fireline', every: 9, warn: 2, dur: 3.5, dps: 16, h: 44 };
    if (R.phase >= 2) tickHazard(S.m._hz, 9, dt);
    if (R.phase >= 3) {
      R.rainT -= dt;
      if (R.rainT <= 0) { R.rainT = 6; const B = blueArmy(); if (B.length) { const t = B[Math.floor(Math.random() * B.length)]; R.rain = { x: t.x, y: t.y, warn: 1.6, r: 80 }; } }
      if (R.rain) { R.rain.warn -= dt; if (R.rain.warn <= 0) { const rn = R.rain; state.units.forEach(u => { if (!u.dead && u.team === 'blue' && Math.hypot(u.x - rn.x, u.y - rn.y) < rn.r) dealDamage(u, 45, b, 'ranged'); }); createSparks(rn.x, rn.y, '#fb923c', 30); createSparks(rn.x, rn.y, '#fde047', 16);
          state.particles.push({ type: 'shockwave', color: '249,115,22', x: rn.x, y: rn.y, radius: 10, maxRadius: rn.r * 1.2, life: 0.5, maxLife: 0.5 }); state.shake = Math.max(state.shake || 0, 0.45); R.rain = null; } }
    }
    // Felix holds back near his archers
    if (b.y > 520) b.y = 520;
  }

  // win/lose (called from checkGameOver): returns 'win' | 'lose' | null
  S.ensureDrevlarKneel = function () {
    const R = S.R, m = S.m, ST = R && R.stage; if (!R || !m || m.id !== 'M24' || R.drevlarKnelt) return;
    const b = R.boss; if (!(b && (b.dead || b.hp <= 0))) return;
    R.drevlarKnelt = true;
    if (b) { b.dead = true; b.hp = 0; }   // drop the standing boss so the kneel pose is visible
    if (ST && ST.add && !(ST.npcs || []).some(n => n.id === 'drevlar_kneel')) {
      ST.add({ id: 'drevlar_kneel', sprite: 'npc_drevlar', anim: 'kneel', at: 'boss', scale: 1.35 }, 0, 1); ST.sorted = -1;
    }
  };
  S.check = function () {
    const R = S.R, m = S.m; if (!R) return null; S.ensureDrevlarKneel();
    if (state.cores.blue.hp <= 0) return 'lose';
    const objs = Object.values(R.obj);
    if (objs.some(st => st.failed)) return 'lose';
    if (m.timeLimit && R.t > m.timeLimit) return 'lose';
    const main = objs.filter(st => !['beacons', 'rescue'].includes(st.o.k) || m.objectives.length === 1);
    const nexusObj = objs.find(st => st.o.k === 'nexus');
    if (nexusObj) { if (state.cores.red.hp <= 0 && objs.filter(st => st.o.k === 'boss').every(st => st.done)) return 'win'; return null; }
    if (!m.noNexusWin && state.cores.red.hp <= 0) return 'win';   // v39.15: M24 win is boss+totems, not nexus
    if (main.length && main.every(st => st.done)) return 'win';
    return null;
  };
  function starsFor(win) {
    const R = S.R, m = S.m, o = Object.values(R.obj), get = k => o.find(st => st.o.k === k);
    if (!win) return [false, false, false];
    const s = [true, false, false], core = state.cores.blue.hp / state.cores.blue.maxHp;
    if (m.starFn) { m.starFn(s, R, core, get); return s; }   // v39.13 Act 3 v5
    switch (m.id) {
      case 'P0': s[1] = core > 0.5; s[2] = get('beacons').done; break;
      case 'M01': s[1] = core > 0.5; s[2] = R.t <= m.par; break;
      case 'M02': { const e = get('evac'); s[1] = e.lost <= 1; s[2] = e.lost === 0; break; }
      case 'M03': { const e = get('intercept'); s[1] = e.killed >= 7; s[2] = e.killed >= 8; break; }
      case 'M04': s[1] = R.minCoreFrac > 0.5; s[2] = get('hold').allAtOnce && !get('hold').everLost && R.t < 240; break;
      case 'M05': s[1] = get('defend').enemyT < 10; s[2] = R.turretsLost === 0; break;
      case 'M06': s[1] = get('rescue').done; s[2] = R.jousts >= 3; break;
      case 'M07': s[1] = core > 0.5; s[2] = R.minCoreFrac >= 0.75; break;
      default: s[1] = core > 0.5; s[2] = R.minCoreFrac >= 0.75;
    }
    return s;
  }
  S.trackTurretLoss = function (t) { if (S.R && t.team === 'blue') S.R.turretsLost++; };
  S.bonusTargets = function (team) {   // v39.26 living totems / exposed spires the other team must destroy
    const out = [];
    const add = u => { if (u && !u.dead && u.hp > 0 && !u.untargetable && u.team !== team) out.push(u); };
    if (S.R && S.R.obj) Object.values(S.R.obj).forEach(st => { (st.totems || []).forEach(add); if (st.u && (st.u.type === 'totem' || st.u.type === 'spire')) add(st.u); });
    if (S.R && S.R.fin && S.R.fin.tot) S.R.fin.tot.forEach(add);
    return out;
  };
  S.contentLocked = contentLocked;

  // end of a story match (called from showGameOver). Returns true = story handled the end screen.
  S.onEnd = function (win) {
    const R = S.R, m = S.m; if (!R || R.done) return true;
    R.done = true; state.heroForce = null; if (S.tutStop) S.tutStop(); if (R.stage) stageEnd(win);
    const st = starsFor(win);
    const rec = SAVE.missions[m.id] = SAVE.missions[m.id] || { stars: 0, wins: 0, plays: 0, best: 0, starSet: [false, false, false] };
    const firstClear = win && !rec.wins;
    rec.plays++; let gold = 0, xp = 0, newStars = 0;
    if (win) {
      rec.wins++; rec.best = rec.best ? Math.min(rec.best, Math.round(R.t)) : Math.round(R.t);
      st.forEach((v, i) => { if (v && !rec.starSet[i]) { rec.starSet[i] = true; newStars++; } });
      rec.stars = rec.starSet.filter(Boolean).length;
      const g = G[m.reward[0]], x = X[m.reward[1]];
      gold = firstClear ? g : Math.round(g * 0.5); xp = firstClear ? x : Math.round(x * 0.5);   // replays still pay: grinding never punished
      gold += newStars * 25; xp += newStars * 10;
      if (SAVE.rc && SAVE.rc.perks.includes('gold5')) gold = Math.round(gold * 1.05);   // v39 Reclamation prosperity perk
      S.lastRes = null; { const rk = rcActRes(m.id), dm = RC_DM[SAVE.diff] || 2; if (rk && SAVE.rc) { const amt = (firstClear ? 10 * dm : 0) + newStars * 5 * dm; if (amt) { SAVE.rc.res[rk] += amt; S.lastRes = [rk, amt]; } } }
      { const u = upOf(m.region); gold = Math.round(gold * (1 + 0.1 * u.mines)); xp = Math.round(xp * (1 + 0.1 * u.hall)); }
      (m.unlock || []).forEach(u => { if (!SAVE.unlocks.includes(u)) SAVE.unlocks.push(u); });
      if (m.final && (SAVE.diff === 'hard' || SAVE.diff === 'veryhard') && !SAVE.vh.includes(m.act)) { SAVE.vh.push(m.act); S.vhNew = m.act; }   // v38 Very Hard unlock
    } else { xp = 10; }                                                                          // a loss still teaches something
    SAVE.gold += gold; SAVE.xp += xp; persist();
    S.lastResult = { id: m.id, win, stars: st, gold, xp, firstClear, newStars, t: Math.round(R.t) };
    window.dmgHook = S.prevDmgHook || null;
    document.getElementById('story-hud').classList.add('hidden');
    showResults(S.lastResult);
    return true;
  };
  S.quit = function () {
    if (S.tutStop) S.tutStop();
    S.active = false; S.m = null; S.R = null; window.dmgHook = S.prevDmgHook || null;
    document.getElementById('story-hud').classList.add('hidden');
  };

  // ------------------------------------------------------------------ DRAW (inside the world transform)
  // v36.3 P0: Paradale Festival of Lanterns at night (painted backdrop arena_p0_festival via MAPS.festival). Lantern posts
  // both sides of the lane; at each one 2-3 idle NPC soldiers drawn with the game's own unit sprites in their kingdom's
  // uniform (STORY_BIBLE 2.2 / 8.6): Paradale = Kingdom blue art, Eastmarch = Green Army art, Westreach = blue art shifted
  // yellow (same filter as the Glade leader skin), Northcrag = blue art shifted silver-white. Pure decoration: not units.
  const KART = { paradale: ['blue', ''], eastmarch: ['green', ''], westreach: ['blue', 'hue-rotate(-175deg) saturate(1.3) brightness(1.08)'], northcrag: ['blue', 'saturate(0.2) brightness(1.45) contrast(0.95)'] };
  let FEST = null;
  S.lanternSide = y => { const P = state.turretPads || [], near = sd => P.some(p => Math.sign(p.x - LANE_X) === sd && Math.abs(p.y - y) < 150);
    return near(1) && !near(-1) ? -1 : 1; };
  function festLayout() {
    const L = [], ys = [1560, 1110, 660], pact = ['eastmarch', 'westreach', 'northcrag'], mines = [2000, 1320, 740, 220, 900, 1480];
    const guard = (x, y, side, k, n) => { const g = []; const kinds = ['knight', 'knight_shield', 'archer']; for (let i = 0; i < n; i++) g.push({ x: x + side * (16 + 20 * (i % 2)), y: y - 22 + (i >> 1) * 16 + (i % 2) * 8, key: kinds[i % 3], k, ph: i * 1.7 + y }); return g; };
    for (let y = 330; y <= 1900; y += 225) {
      const pi = ys.findIndex(v => Math.abs(v - y) < 120), xr = LANE_X + LANE_HALF_W + 30, xl = LANE_X - LANE_HALF_W - 30;
      const pr = pi < 0 || S.lanternSide(ys[pi]) < 0, pl = pi < 0 || S.lanternSide(ys[pi]) > 0, gn = mines.some(m => Math.abs(m - y) < 90) ? 2 : 4;
      if (pr) L.push({ x: xr, y, post: true, g: guard(xr, y, 1, 'paradale', gn) });
      if (pl) L.push({ x: xl, y, post: true, g: guard(xl, y, -1, 'paradale', gn) });
    }
    // v37.3: pact lanterns go to the lane side with no turret pad (the 1560 lantern + its eastmarch guards sat on the b_outer pad);
    // posts that would stand on a pad are dropped. Guard counts doubled (x2 soldiers at the lanterns and along the parade).
    ys.forEach((y, i) => { const sd = S.lanternSide(y), x = LANE_X + sd * (LANE_HALF_W + 34); L.push({ x, y, post: false, side: sd, g: guard(LANE_X + sd * (LANE_HALF_W + 40), y + 6, sd, pact[i], 6) }); });
    return L.filter(f => !f.post || !(state.turretPads || []).some(p => Math.abs(p.x - f.x) < 70 && Math.abs(p.y - f.y) < 90));
  }
  // v37: general backdrop lookup. No stage block = exactly the old rule (festival dressing only for the P0 drill).
  // stage.bg = assets/bg/<name>.webp over the whole arena; until delivered, BG_FALLBACK draws the built-in dressing for that name.
  let FEST_FG = null;   // v37.3: festival guards + lantern posts are drawn in Story.drawMid (above turrets/citadels), glow + wash stay under
  const BG_FALLBACK = { bg_p0_festival: c => { festDress(c, false); FEST_FG = false; } };
  const BG_DRESS = { bg_p0_festival: (c, painted) => { festDress(c, painted); FEST_FG = painted; } };   // painted bg: keep the parade soldiers + lantern posts, drop the procedural night wash
  S.laneXAt = function (y) {   // v39.23 winding switchbacks (3 turns up the pass)
    if (!(S.m && S.m.switchbacks)) return LANE_X;
    const cb = state.cores && state.cores.blue, cr = state.cores && state.cores.red;
    const y1 = cr ? cr.y + 70 : 120, y0 = cb ? cb.y - 80 : WORLD_H - 80;
    const t = Math.max(0, Math.min(1, (y0 - y) / Math.max(1, y0 - y1)));
    return LANE_X + Math.sin(t * Math.PI * 3) * 100;
  };
  S.drawBg = function (c) {
    const m = S.m; FEST_FG = null; if (!m) return;
    if (!m.stage) { if (m.enemy === 'drill') { festDress(c); FEST_FG = false; } return; }
    const sg = m.stage;
    if (m.finale) {   // v39.23 stacked regions: the field marches north through Eastmarch, Westreach, then Paradale
      const bands = [
        { y0: 0, y1: 760, bg: 'bg_p0_festival', fill: '#1e293b' },
        { y0: 700, y1: 1520, bg: 'bg_m14_canals', fill: '#0f3b4c' },
        { y0: 1460, y1: WORLD_H, bg: 'bg_m04_farmland_ashmorning', fill: '#3f2a1c' }
      ];
      const vis0 = Math.max(0, state.cameraY - 20), vis1 = Math.min(WORLD_H, state.cameraY + viewportH + 20);
      bands.forEach(B => {
        const a = Math.max(B.y0, vis0), b = Math.min(B.y1, vis1); if (b <= a) return;
        c.fillStyle = B.fill; c.fillRect(0, a, WORLD_W, b - a);
        const img = stImg('bg', B.bg); if (!img) return;
        const sy = (a - B.y0) / (B.y1 - B.y0) * img.height, sh = Math.max(1, (b - a) / (B.y1 - B.y0) * img.height);
        c.drawImage(img, 0, sy, img.width, sh, 0, a, WORLD_W, b - a);
      });
    } else {
      const bimg = sg.bg && stImg('bg', sg.bg);
      if (bimg) { const k = bimg.height / WORLD_H, y0 = Math.max(0, state.cameraY - 20), y1 = Math.min(WORLD_H, state.cameraY + viewportH + 20);
        c.drawImage(bimg, 0, y0 * k, bimg.width, (y1 - y0) * k, 0, y0, WORLD_W, y1 - y0); }
      else if (sg.bg && BG_FALLBACK[sg.bg]) BG_FALLBACK[sg.bg](c);
      else if (sg.bg && STIMG['bg/' + sg.bg] == null && STAGE_ART.has('bg/' + sg.bg)) { c.fillStyle = '#000'; c.fillRect(0, state.cameraY - 40, WORLD_W, viewportH + 80); }
    }
    const limg = sg.lane && stImg('lane', sg.lane);
    if (limg) { const w = LANE_HALF_W * 2, th = w * limg.height / limg.width;
      const yTop = Math.max(0, state.cameraY - th), yBot = Math.min(WORLD_H, state.cameraY + viewportH + th);
      if (S.m && S.m.switchbacks) {
        const step = Math.max(10, th * 0.22);
        for (let y = yTop; y < yBot; y += step) {
          const x = S.laneXAt(y + step / 2), x2 = S.laneXAt(y + step / 2 + 6), ang = Math.atan2(6, x2 - x);
          c.save(); c.translate(x, y + step / 2); c.rotate(ang - Math.PI / 2);
          c.drawImage(limg, -w / 2, -step / 2 - 6, w, step + 12); c.restore();
        }
      } else {
        const y0s = Math.max(0, Math.floor(state.cameraY / th) * th);
        for (let y = y0s; y < Math.min(WORLD_H, state.cameraY + viewportH + th); y += th) { if (Math.abs(y + th / 2 - BRIDGE_Y) < th * 0.75) continue;
          c.drawImage(limg, LANE_X - LANE_HALF_W, y, w, th); }
      }
    }
    if (!m.finale && sg.bg && BG_DRESS[sg.bg]) BG_DRESS[sg.bg](c, true);
  };
  // v37.1 troops palette (assets/palette/troops_palette.json): kingdom -> {css filter, ARMY_SKIN folder}. Used for the P0 parade/lantern
  // NPC soldiers: pre-baked army_<skin>_<kind> art when it exists, else the palette's CSS filter on the base blue art.
  let PAL = null; fetch('assets/palette/troops_palette.json?v=' + (window.APP_VERSION || 1)).then(r => r.json()).then(j => PAL = j).catch(() => {});
  const PAL_KEY = { eastmarch: 'green', westreach: 'yellow', northcrag: 'silver' };
  S.troopPalette = () => PAL;
  S.drawMid = function (c) { if (FEST_FG !== null) festDress(c, FEST_FG, true); if (S.R && S.R.stage) stageDrawNpcs(c);
    const boat = S.R && S.R.landingBoat;   // v39.22 pirate longboat on the flank
    if (boat) { const img = stImg('prop', 'prop_pirate_longboat');
      if (img) { const w = 170, h = w * (img.height / img.width); c.save();
        if (boat.x > LANE_X) { c.translate(boat.x, boat.y); c.scale(-1, 1); c.drawImage(img, -w / 2, -h * 0.82, w, h); }
        else c.drawImage(img, boat.x - w / 2, boat.y - h * 0.82, w, h);
        c.restore(); } }
    const sp = S.R && S.R.shatteredSpire;   // v39.21 draw the shattered still above the keep/nexus
    if (sp) { const img = stImg('prop', 'prop_crystal_spire_shattered');
      if (img) { const sc = 1.7; c.drawImage(img, sp.x - img.width * sc / 2, sp.y - img.height * sc * 0.92, img.width * sc, img.height * sc); label(c, 'SHATTERED SPIRE', sp.x, sp.y - Math.round(img.height * sc * 0.92) - 8); } }
  };
  function festDress(c, painted, fg) {
    const m = S.m;
    const now = performance.now() / 1000, y0 = state.cameraY - 120, y1 = state.cameraY + viewportH + 120;
    if (!painted && !fg) { c.fillStyle = 'rgba(6,12,38,0.40)'; c.fillRect(0, Math.max(0, y0), WORLD_W, Math.min(WORLD_H, y1) - Math.max(0, y0)); }   // night (the painted bg is already night)
    FEST = FEST || festLayout();
    for (const f of FEST) {
      if (f.y < y0 || f.y > y1) continue;
      const fl = 0.85 + 0.15 * Math.sin(now * 5 + f.y);
      if (!fg) { const g = c.createRadialGradient(f.x, f.y - 40, 4, f.x, f.y - 30, 80); g.addColorStop(0, `rgba(253,200,90,${0.42 * fl})`); g.addColorStop(1, 'rgba(253,160,60,0)');
      c.fillStyle = g; c.beginPath(); c.arc(f.x, f.y - 30, 80, 0, Math.PI * 2); c.fill(); continue; }
      for (const p of f.g) {   // idle soldiers: front-view sprite (facing the field), gentle breathing bob
        let [team, tint] = KART[p.k], img = loadSprite(p.key + '_' + team) || loadSprite(p.key.split('_')[0] + '_' + team);
        const pe = m.stage && PAL && PAL[PAL_KEY[p.k]];
        if (pe) { const a = pe.skin && stImg('npc', 'army_' + pe.skin + '_' + p.key.split('_')[0]); if (a) { img = a; tint = ''; } else if (team === 'blue' && pe.css) tint = pe.css; }
        if (!img) continue;
        const sz = 34, b = Math.sin(now * 1.8 + p.ph) * 0.8;
        c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(p.x, p.y + 4, 9, 3.5, 0, 0, Math.PI * 2); c.fill();
        c.drawImage(scaledSprite(img, sz, sz, tint), p.x - sz / 2, p.y + 6 - sz + b, sz, sz - b);
      }
      const lp = painted && f.post && stImg('prop', 'prop_lantern_lit');
      if (lp) { const h = 58, w = h * lp.width / lp.height; c.drawImage(lp, f.x - w / 2 + 4, f.y + 2 - h, w, h); }
      else if (f.post) {
        c.fillStyle = '#3f2a14'; c.fillRect(f.x - 2, f.y - 52, 4, 54); c.fillRect(f.x - 2, f.y - 52, 12, 3);
        const sw = Math.sin(now * 1.7 + f.y) * 1.5, lx = f.x + 9 + sw;
        c.fillStyle = '#b91c1c'; c.beginPath(); c.ellipse(lx, f.y - 41, 6, 8, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = `rgba(254,240,138,${0.8 * fl})`; c.beginPath(); c.ellipse(lx, f.y - 41, 3, 5, 0, 0, Math.PI * 2); c.fill();
      }
    }
  }
  S.draw = function (c) {
    const R = S.R, m = S.m; if (!R) return;
    const now = performance.now() / 1000;
    for (const st of Object.values(R.obj)) {
      const o = st.o;
      if (o.k === 'hold') o.zones.forEach((z, i) => {
        { const img = loadSprite(st.owned[i] ? 'barn' : 'barn_burnt'), bx = i % 2 ? LANE_X - LANE_HALF_W - 70 : LANE_X + LANE_HALF_W + 70;   // v28 barns
          if (img) c.drawImage(img, bx - 62, z.y - 92, 124, 124); }
        const active = o.mode !== 'sequence' || i <= st.idx || st.owned[i];
        c.fillStyle = st.owned[i] ? 'rgba(74,222,128,0.22)' : active ? 'rgba(250,204,21,0.18)' : 'rgba(148,163,184,0.10)';
        c.fillRect(LANE_X - LANE_HALF_W - 40, z.y - z.h, (LANE_HALF_W + 40) * 2, z.h * 2);
        c.strokeStyle = st.owned[i] ? '#4ade80' : active ? '#facc15' : '#64748b'; c.lineWidth = 3; c.setLineDash([10, 6]);
        c.strokeRect(LANE_X - LANE_HALF_W - 40, z.y - z.h, (LANE_HALF_W + 40) * 2, z.h * 2); c.setLineDash([]);
        label(c, (st.owned[i] ? '\u{1F33E} ' : '\u{1F3DA} ') + z.name + (st.owned[i] ? '' : ' ' + Math.round(100 * st.held[i] / o.secs) + '%'), LANE_X, z.y - z.h - 8);
      });
      if (o.k === 'defend') {
        const z = o.zone; c.fillStyle = 'rgba(56,189,248,0.16)'; c.fillRect(LANE_X - LANE_HALF_W - 40, z.y - z.h, (LANE_HALF_W + 40) * 2, z.h * 2);
        c.strokeStyle = '#38bdf8'; c.lineWidth = 3; c.setLineDash([10, 6]); c.strokeRect(LANE_X - LANE_HALF_W - 40, z.y - z.h, (LANE_HALF_W + 40) * 2, z.h * 2); c.setLineDash([]);
        label(c, '\u{1F3ED} ' + z.name + ' zone', LANE_X, z.y - z.h - 8);
        // v34: the windmill itself stands beside the zone; it catches fire as the enemy holds it
        const hurt = st.failed || st.enemyT >= o.maxEnemy * 0.4, wm = loadSprite(hurt ? 'windmill_burning' : 'windmill'), wx = LANE_X - LANE_HALF_W - 62;
        if (wm) c.drawImage(wm, wx - 70, z.y - 140, 140, 140);
        if (!hurt && st.enemyT > 0) { c.fillStyle = `rgba(249,115,22,${0.25 + 0.15 * Math.sin(now * 9)})`; c.beginPath(); c.arc(wx, z.y - 70, 40, 0, Math.PI * 2); c.fill(); }
      }
      if (o.k === 'rescue') st.cages.forEach(cg => {   // v34: Garrow is locked in a prison wagon until freed; it bursts open on rescue
        const x = cg.u.x, y = cg.c.y, open = cg.freed, img = loadSprite(open ? 'jailwagon_open' : 'jailwagon');
        const sh = !open && cg.prog > 0 ? Math.sin(now * 40) * 2 * (cg.prog / 3) : 0;
        if (img) c.drawImage(img, x - 48 + sh, y - 66, 96, 96);
        if (!open && cg.c.hero) { const g = loadSprite('cavalier_blue'); if (g) c.drawImage(g, x - 22 + sh, y - 62, 44, 44); }
        if (!open && cg.c.hero) { c.strokeStyle = '#3f3f46'; c.lineWidth = 3; for (let k = -16; k <= 16; k += 8) { c.beginPath(); c.moveTo(x + k + sh, y - 44); c.lineTo(x + k + sh, y - 6); c.stroke(); } }
        if (open && !cg.boom) { cg.boom = 1; createSparks(x, y - 30, '#a8a29e', 26); createSparks(x, y - 30, '#facc15', 14); }
        if (open) label(c, '\u2694 ' + cg.c.name + ' rides!', x, y - 74);
      });
      if (o.k === 'beacons') o.ys.forEach((y, i) => {
        const x = LANE_X + S.lanternSide(y) * (LANE_HALF_W + 34), img = (S.m.stage && stImg('prop', st.lit[i] ? 'prop_lantern_lit' : 'prop_lantern_off')) || loadSprite(st.lit[i] ? 'lantern_on' : 'lantern_off');   // v34 lantern-post art
        if (st.lit[i]) { c.fillStyle = `rgba(250,204,21,${0.22 + 0.08 * Math.sin(now * 6)})`; c.beginPath(); c.arc(x - 12, y - 44, 30, 0, Math.PI * 2); c.fill(); }
        if (img) c.drawImage(img, x - 50, y - 100, 100, 100);
        else { c.fillStyle = '#44403c'; c.fillRect(x - 2, y - 26, 4, 26); c.fillStyle = st.lit[i] ? '#facc15' : '#57534e'; c.beginPath(); c.arc(x, y - 30, 8, 0, Math.PI * 2); c.fill(); }
      });
    }
    // hazards
    const drawLines = (h, hz) => hz && hz.lines.forEach(l => {
      if (l.warn > 0) { c.strokeStyle = `rgba(249,115,22,${0.4 + 0.4 * Math.sin(now * 14)})`; c.lineWidth = 2; c.setLineDash([6, 6]); c.strokeRect(LANE_X - LANE_HALF_W, l.y - h.h, LANE_HALF_W * 2, h.h * 2); c.setLineDash([]); }
      else { const g = c.createLinearGradient(0, l.y - h.h, 0, l.y + h.h); g.addColorStop(0, 'rgba(239,68,68,0)'); g.addColorStop(0.5, `rgba(249,115,22,${0.55 + 0.2 * Math.sin(now * 20)})`); g.addColorStop(1, 'rgba(239,68,68,0)'); c.fillStyle = g; c.fillRect(LANE_X - LANE_HALF_W - 20, l.y - h.h, (LANE_HALF_W + 20) * 2, h.h * 2); }
    });
    (m.hazards || []).forEach((h, i) => drawLines(h, R.hazards[i]));
    if (m._hz) drawLines(m._hz, R.hazards[9]);
    if (R.rain) { c.strokeStyle = '#f87171'; c.lineWidth = 3; c.beginPath(); c.arc(R.rain.x, R.rain.y, R.rain.r * (1 - R.rain.warn / 1.6 * 0.3), 0, Math.PI * 2); c.stroke(); c.fillStyle = 'rgba(248,113,113,0.18)'; c.fill(); }
    if (R.boss && !R.boss.dead && R.boss.retreat) { const cr = state.cores.red; label(c, '\u{1F3F0} ' + bossOf(S.m).name + ' regroups at ' + bossOf(S.m).fort + '\u2026 ' + Math.round(100 * R.boss.hp / R.boss.maxHp) + '%', cr.x, cr.y + 110); }
    if (R.boss && !R.boss.dead) { const b = R.boss; c.strokeStyle = '#facc15'; c.lineWidth = 3; c.beginPath(); c.ellipse(b.x, b.y + 18, 30, 12, 0, 0, Math.PI * 2); c.stroke(); label(c, '\u{1F451} ' + bossOf(S.m).name.toUpperCase() + ' \u00B7 phase ' + R.phase, b.x, b.y - 52); }
    if (R.boss && !R.boss.dead) { const cr = state.cores.red; c.strokeStyle = `rgba(74,222,128,${0.5 + 0.3 * Math.sin(now * 3)})`; c.lineWidth = 4; c.beginPath(); c.arc(cr.x, cr.y, 70, 0, Math.PI * 2); c.stroke(); }
    (R.wrecks || []).forEach(w => { const a = 1 - (state.gameTime - w.t) / 8, img = loadSprite('oilwagon_burnt'); if (a > 0 && img) { c.globalAlpha = a; c.drawImage(img, w.x - 34, w.y - 44, 68, 68); c.globalAlpha = 1; } });   // v34 wrecks smoulder, then fade
    if (R.wrecks && R.wrecks.length > 12) R.wrecks.splice(0, R.wrecks.length - 12);
    if (R.bran && !R.bran.dead) label(c, '\u{1F6E1} BRANNOCK', R.bran.x, R.bran.y - 44);   // v39.13
    // story units
    state.units.forEach(u => {
      if (!u.story || u.dead) return;
      if (u.npcSled) drawNpc(c, { x: u.x, y: u.y + 14, sprite: u.npcSled, anim: 'walk', sc: 1, ph: u.id || 0, flip: false }, now);
      if (u.npcSprite) { drawNpc(c, { x: u.x, y: u.y + 10, sprite: u.npcSprite, anim: 'flee', sc: 1, ph: u.id || 0, flip: false }, now); drawHealthBar(u.x, u.y - u.radius - 24, u.radius * 2, 4, u.hp, u.lagHp, u.maxHp); return; }   // v37 spawnAs
      if (u.type === 'civilian' && (() => { const f = npcFrames(['npc_villager_farmhand', 'npc_villager_man', 'npc_villager_woman'][(u.id || 0) % 3], 'flee')[0]; return f && stImg('npc', f); })()) { const vs = ['npc_villager_farmhand', 'npc_villager_man', 'npc_villager_woman'][(u.id || 0) % 3]; drawNpc(c, { x: u.x, y: u.y + 10, sprite: vs, anim: 'flee', sc: 1, ph: u.id || 0, flip: false }, now); drawHealthBar(u.x, u.y - u.radius - 24, u.radius * 2, 4, u.hp, u.lagHp, u.maxHp); return; }   // v37.4 villager NPC art (was bouncing emoji head)
      if (u.type === 'totem') { c.save(); c.translate(u.x, u.y); c.fillStyle = '#a8a29e'; c.strokeStyle = '#44403c'; c.lineWidth = 3; c.beginPath(); c.moveTo(-10, 18); c.lineTo(-6, -22); c.lineTo(6, -22); c.lineTo(10, 18); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#d6d3d1'; c.fillRect(-4, -28, 8, 8); c.restore(); label(c, '\u{1F9B4} ' + (u.label || 'TOTEM') + ' ' + Math.round(100 * u.hp / u.maxHp) + '%', u.x, u.y - 40); drawHealthBar(u.x, u.y - 36, 40, 4, u.hp, u.lagHp, u.maxHp); return; }   // v39.15 PLACEHOLDER bone totem
      if (u.type === 'spire') { const wreck = (u.crystalSpire || u.label === 'Crystal Spire' || (S.m && S.m.id === 'M21' && u.type === 'spire')) && (u.dead || u.hp <= 0 || (S.R && S.R.shatteredSpire)); const img = wreck && stImg('prop', 'prop_crystal_spire_shattered');
        if (img) { const sc = 1.7; c.drawImage(img, u.x - img.width * sc / 2, u.y - img.height * sc * 0.92, img.width * sc, img.height * sc); label(c, 'SHATTERED SPIRE', u.x, u.y - Math.round(img.height * sc * 0.92) - 8); return; }
        const g = 0.6 + 0.3 * Math.sin(now * 4); c.save(); c.translate(u.x, u.y); c.fillStyle = u.untargetable ? `rgba(103,232,249,${g})` : '#a5f3fc'; c.strokeStyle = '#0e7490'; c.lineWidth = 3;   // PLACEHOLDER intact spire (approved still is the shattered #2 only)
        c.beginPath(); c.moveTo(0, -58); c.lineTo(16, -8); c.lineTo(9, 18); c.lineTo(-9, 18); c.lineTo(-16, -8); c.closePath(); c.fill(); c.stroke(); if (u.untargetable) { c.strokeStyle = `rgba(103,232,249,${g})`; c.beginPath(); c.arc(0, -16, 38, 0, 7); c.stroke(); } c.restore();
        label(c, '\u{1F48E} CRYSTAL SPIRE' + (u.untargetable ? ' (shielded)' : ''), u.x, u.y - 72); drawHealthBar(u.x, u.y - 64, 44, 4, u.hp, u.lagHp, u.maxHp); return; }
      const icon = { civilian: '\u{1F9D1}\u200D\u{1F33E}', wagon: u.team === 'red' ? '\u{1F6E2}' : '\u{1F6D2}', structure: '\u{1F3DB}', cage: '\u26D3', vip: '\u{1F451}' }[u.type] || '?';
      c.save(); c.translate(u.x, u.y + Math.sin(u.walkAnim) * 1.5);
      if (u.type === 'wagon') {   // v34 oil-wagon art: intact, then burning below half HP
        const img = loadSprite(u.hp < u.maxHp * 0.5 ? 'oilwagon_burnt' : 'oilwagon');
        if (img) { c.restore(); c.drawImage(img, u.x - 34, u.y - 44 + Math.sin(u.walkAnim) * 1.2, 68, 68); drawHealthBar(u.x, u.y - 46, u.radius * 2, 4, u.hp, u.lagHp, u.maxHp); return; }
        c.fillStyle = u.team === 'red' ? '#7c2d12' : '#1e3a8a'; c.fillRect(-16, -10, 32, 20); c.fillStyle = '#292524'; c.beginPath(); c.arc(-10, 11, 5, 0, 7); c.arc(10, 11, 5, 0, 7); c.fill(); }
      if (u.type === 'cage') { c.restore(); const cg = Object.values(S.R.obj).find(s => s.o.k === 'rescue'); const cc = cg && cg.cages.find(x => x.u === u); label(c, '\u26D3 ' + (cc ? cc.c.name : '') + (cc && cc.prog > 0 ? ' ' + Math.round(cc.prog / 3 * 100) + '%' : ''), u.x, u.y - 74); return; }
      if (false) { c.strokeStyle = '#a8a29e'; c.lineWidth = 3; c.strokeRect(-16, -20, 32, 36); for (let k = -10; k <= 10; k += 7) { c.beginPath(); c.moveTo(k, -20); c.lineTo(k, 16); c.stroke(); } }
      c.font = (u.type === 'civilian' ? 20 : 22) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(icon, 0, u.type === 'wagon' ? -14 : 0);
      c.restore();
      if (u.type !== 'cage') drawHealthBar(u.x, u.y - u.radius - 14, u.radius * 2, 4, u.hp, u.lagHp, u.maxHp);
      else { const cg = Object.values(S.R.obj).find(s => s.o.k === 'rescue'); const cc = cg && cg.cages.find(x => x.u === u); label(c, '\u26D3 ' + (cc ? cc.c.name : '') + (cc && cc.prog > 0 ? ' ' + Math.round(cc.prog / 3 * 100) + '%' : ''), u.x, u.y - 30); }
    });
  };
  // ------------------------------------------------------------------ v37 LEVEL STAGING ENGINE (Cut's level_engine_spec_v1)
  // One optional data-only `stage` block per mission. Missions without `stage` take none of these paths.
  // Art: assets/{npc,bg,lane,prop,nexus}/<name>.webp. A missing file falls back silently (default arena art, no sprite).
  const NPC_ART = {"npc_cline":[1,0,0.5,0.953125],"npc_cline_kneel":[1,0,0.5,0.953125],"npc_emberquill":[1,0,0.5,0.953125],"npc_emberquill_cast":[1,0,0.5,0.953125],"npc_scholar":[1,0,0.5,0.953125],"npc_scholar_flee":[4,8,0.5,0.953125],"npc_scholar_cower":[4,6,0.5,0.953125],"npc_supply_sled":[1,0,0.5,0.953125],"army_westreach_knight":[1,0,0.5,0.953125],"army_westreach_knight_back":[1,0,0.5,0.953125],"army_westreach_archer":[1,0,0.5,0.953125],"army_westreach_archer_back":[1,0,0.5,0.953125],"army_westreach_wizard":[1,0,0.5,0.953125],"army_westreach_wizard_back":[1,0,0.5,0.953125],"army_westreach_brute":[1,0,0.5,0.953125],"army_westreach_brute_back":[1,0,0.5,0.953125],"army_westreach_worker":[1,0,0.5,0.953125],"army_westreach_worker_back":[1,0,0.5,0.953125],"army_westreach_cavalier":[1,0,0.5,0.953125],"army_westreach_cavalier_back":[1,0,0.5,0.953125],"army_cline_knight":[1,0,0.5,0.953125],"army_cline_knight_back":[1,0,0.5,0.953125],"army_cline_archer":[1,0,0.5,0.953125],"army_cline_archer_back":[1,0,0.5,0.953125],"army_cline_wizard":[1,0,0.5,0.953125],"army_cline_wizard_back":[1,0,0.5,0.953125],"army_cline_brute":[1,0,0.5,0.953125],"army_cline_brute_back":[1,0,0.5,0.953125],"army_cline_worker":[1,0,0.5,0.953125],"army_cline_worker_back":[1,0,0.5,0.953125],"army_cline_cavalier":[1,0,0.5,0.953125],"army_cline_cavalier_back":[1,0,0.5,0.953125],"army_northern_knight":[1,0,0.5,0.953125],"army_northern_knight_back":[1,0,0.5,0.953125],"army_northern_archer":[1,0,0.5,0.953125],"army_northern_archer_back":[1,0,0.5,0.953125],"army_northern_wizard":[1,0,0.5,0.953125],"army_northern_wizard_back":[1,0,0.5,0.953125],"army_northern_brute":[1,0,0.5,0.953125],"army_northern_brute_back":[1,0,0.5,0.953125],"army_northern_worker":[1,0,0.5,0.953125],"army_northern_worker_back":[1,0,0.5,0.953125],"army_northern_cavalier":[1,0,0.5,0.953125],"army_northern_cavalier_back":[1,0,0.5,0.953125],"army_shadow_skeleton":[1,0,0.5,0.953125],"army_shadow_skeleton_back":[1,0,0.5,0.953125],"army_shadow_archer":[1,0,0.5,0.953125],"army_shadow_archer_back":[1,0,0.5,0.953125],"army_shadow_wizard":[1,0,0.5,0.953125],"army_shadow_wizard_back":[1,0,0.5,0.953125],"army_shadow_brute":[1,0,0.5,0.953125],"army_shadow_brute_back":[1,0,0.5,0.953125],"npc_villager_man":[1,0,0.5,0.953125],"npc_villager_man_idle":[4,8,0.5,0.953125],"npc_villager_man_dance":[4,8,0.5,0.953125],"npc_villager_man_cheer":[4,8,0.5,0.953125],"npc_villager_man_flee":[4,8,0.5,0.953125],"npc_villager_man_cower":[4,8,0.5,0.953125],"npc_villager_woman":[1,0,0.5,0.953125],"npc_villager_woman_idle":[4,8,0.5,0.953125],"npc_villager_woman_dance":[4,8,0.5,0.953125],"npc_villager_woman_cheer":[4,8,0.5,0.953125],"npc_villager_woman_flee":[4,8,0.5,0.953125],"npc_villager_woman_cower":[4,8,0.5,0.953125],"npc_villager_child":[1,0,0.5,0.953125],"npc_villager_child_idle":[4,8,0.5,0.953125],"npc_villager_child_dance":[4,8,0.5,0.953125],"npc_villager_child_cheer":[4,8,0.5,0.953125],"npc_villager_child_flee":[4,8,0.5,0.953125],"npc_villager_child_cower":[4,8,0.5,0.953125],"npc_villager_elder":[1,0,0.5,0.953125],"npc_villager_elder_idle":[4,8,0.5,0.953125],"npc_villager_elder_dance":[4,8,0.5,0.953125],"npc_villager_elder_cheer":[4,8,0.5,0.953125],"npc_villager_elder_flee":[4,8,0.5,0.953125],"npc_villager_elder_cower":[4,8,0.5,0.953125],"npc_villager_merchant":[1,0,0.5,0.953125],"npc_villager_merchant_idle":[4,8,0.5,0.953125],"npc_villager_merchant_dance":[4,8,0.5,0.953125],"npc_villager_merchant_cheer":[4,8,0.5,0.953125],"npc_villager_merchant_flee":[4,8,0.5,0.953125],"npc_villager_merchant_cower":[4,8,0.5,0.953125],"npc_villager_musician":[1,0,0.5,0.953125],"npc_villager_musician_idle":[4,8,0.5,0.953125],"npc_villager_musician_dance":[4,8,0.5,0.953125],"npc_villager_musician_cheer":[4,8,0.5,0.953125],"npc_villager_musician_flee":[4,8,0.5,0.953125],"npc_villager_musician_cower":[4,8,0.5,0.953125],"npc_villager_dancer":[1,0,0.5,0.953125],"npc_villager_dancer_idle":[4,8,0.5,0.953125],"npc_villager_dancer_dance":[4,8,0.5,0.953125],"npc_villager_dancer_cheer":[4,8,0.5,0.953125],"npc_villager_dancer_flee":[4,8,0.5,0.953125],"npc_villager_dancer_cower":[4,8,0.5,0.953125],"npc_villager_farmhand":[1,0,0.5,0.953125],"npc_villager_farmhand_idle":[4,8,0.5,0.953125],"npc_villager_farmhand_dance":[4,8,0.5,0.953125],"npc_villager_farmhand_cheer":[4,8,0.5,0.953125],"npc_villager_farmhand_flee":[4,8,0.5,0.953125],"npc_villager_farmhand_cower":[4,8,0.5,0.953125],"npc_garrow":[1,0,0.5,0.953125],"npc_garrow_idle":[4,8,0.5,0.953125],"npc_rufus_torch":[1,0,0.5,0.953125],"npc_rufus_torch_idle":[4,8,0.5,0.953125],"npc_ruphene_cline_cloak":[1,0,0.5,0.953125],"npc_ruphene_cline_cloak_idle":[4,8,0.5,0.953125],"npc_glade":[1,0,0.5,0.953125],"npc_glade_idle":[4,8,0.5,0.953125],"npc_vesper":[1,0,0.5,0.953125],"npc_vesper_idle":[4,8,0.5,0.953125],"npc_tam":[1,0,0.5,0.953125],"npc_tam_idle":[4,8,0.5,0.953125],"npc_garrow_dais":[1,0,0.5,0.9765625],"npc_felix":[1,0,0.5,0.953125],"npc_felix_back":[1,0,0.5,0.953125],"npc_garrow_kneel":[4,2,0.5,0.953125],"npc_garrow_point":[4,2,0.5,0.953125],"npc_tam_kneel":[4,2,0.5,0.953125],"npc_tam_point":[4,2,0.5,0.953125],"npc_felix_kneel":[4,2,0.5,0.953125],"npc_drevlar_kneel":[1,0,0.5,0.953125],"npc_horse_riderless":[4,6,0.5,0.953125]};   // name -> [frames, fps, anchorX, anchorY] (from art/final/npcs/manifest.json; frames 128px)
  const NPC_ALIAS = { npc_felix_clean: 'npc_felix', npc_farmer: 'npc_villager_farmhand', npc_ruphene_white: 'npc_ruphene_cline_cloak', npc_vesper_ledger: 'npc_vesper', npc_villager: 'npc_villager_farmhand' };
  const VILLAGER_MIX = ['man', 'woman', 'farmhand', 'child', 'elder', 'merchant', 'musician', 'dancer'];
  // v37.3 named story characters draw at 2x (feet stay on the anchor: NPC_ART ay). Villagers/farmers/children/horses/army stay 1x.
  S.isNamedNpc = sp => /^npc_/.test(sp) && !/^npc_(villager|farmer|horse|child|crowd|army)/.test(sp) && !/child/.test(sp);
  const NPC_CAP = 48;   // v37.3 (was 24)   // hard cap on staged NPCs per match (draw cost stays flat)
  const STIMG = {};
  // only request art that has shipped: npc/ strips from NPC_ART, anything else listed in STAGE_ART (bg/lane/prop/nexus — empty until delivered, so no 404s)
  const STAGE_ART = S.STAGE_ART = new Set([   // v37.1 Cut's delivered art (loaded lazily: only what the current mission's stage names)
    ...['bg_p0_festival', 'bg_m01_farmland_dawn', 'bg_m02_farmland_ash', 'bg_m03_road_dusk', 'bg_m04_farmland_ashmorning', 'bg_m05_ridge_night', 'bg_m06_camp_overcast', 'bg_m07_fortress_rain'].map(n => 'bg/' + n),
    ...['lane_cobble', 'lane_wet_cobble', 'lane_dirt_road'].map(n => 'lane/' + n),
    ...['nexus_puppet', 'nexus_puppet_burning', 'nexus_puppet_lantern', 'nexus_garrow_dais', 'nexus_felix_fortress', 'nexus_felix_fortress_lantern_lit'].map(n => 'nexus/' + n),
    ...['banner_blue', 'banner_green', 'cart_overturned_normal', 'empty_chair_normal', 'felix_tent_empty', 'felix_tent_glow', 'green_lantern_dark', 'green_lantern_lit', 'haystack_burning', 'haystack_normal',
        'lantern_lit', 'lantern_off', 'lantern_post_dark', 'oil_barrels_normal', 'oil_puddle_normal', 'scorched_shield_gone', 'scorched_shield_normal', 'wall_archer_down', 'wall_archer_up', 'windmill_beacon_lit', 'windmill_normal'].map(n => 'prop/prop_' + n),
    'fx/fx_fire',
    ...['bg_westreach_library', 'bg_northcrag_pass'].map(n => 'bg/' + n), ...['lane_sand_cobble', 'lane_snow_cobble'].map(n => 'lane/' + n),   // v38.1 Act 2/3 (lazy, not precached)
    ...['nexus_glade_library', 'nexus_glade_library_burning', 'nexus_glade_library_lantern_lit', 'nexus_highwatch', 'nexus_highwatch_lantern_lit', 'nexus_northcrag_gate', 'nexus_northcrag_gate_damaged', 'nexus_northcrag_gate_broken'].map(n => 'nexus/' + n),   // v39.21 M17 breakable gate
    ...['avalanche_normal', 'barrier_broken', 'barrier_built', 'barrier_damaged', 'beacon_dark', 'beacon_lit', 'bookshelf_gate_broken', 'bookshelf_gate_burning', 'bookshelf_gate_normal', 'canal_dam_broken', 'canal_dam_normal', 'catapult_normal', 'cell_door_open', 'library_broken', 'library_burning', 'library_normal', 'pine_stumps_normal', 'scholar_cage_open', 'shrine_lit', 'shrine_normal', 'silver_banner_blue', 'silver_banner_silver', 'supply_sled_normal', 'ward_circle_dim', 'ward_circle_lit'].map(n => 'prop/prop_' + n)]);
  STAGE_ART.add('prop/prop_m11_archive'); STAGE_ART.add('prop/prop_m11_archive_burning');   // v39.2 Cut's M11 archive
  STAGE_ART.add('prop/prop_crystal_spire_shattered');   // v39.21 Nov 15 shattered spire (#2)
  STAGE_ART.add('prop/prop_pirate_longboat');   // v39.22 pirate landing boat
  ['bg/bg_m09_stacks', 'bg/bg_m14_canals', 'bg/bg_m16_library_dusk', 'bg/bg_act3_northcrag_keep', 'prop/prop_m11_maproom', 'prop/prop_m11_maproom_burning', 'prop/prop_m11_hall', 'prop/prop_m11_hall_burning',
   'prop/prop_barrier_kit_built', 'prop/prop_barrier_kit_damaged', 'prop/prop_barrier_kit_broken'].forEach(n => STAGE_ART.add(n));   // v39.4 Cut's Oct 29 handoff
  const ST_EXT = {};   // v37.2: fx_fire is now .webp like everything else
  const ST_FILE = { 'nexus/nexus_puppet': 'nexus/nexus_puppet_v2', 'nexus/nexus_puppet_burning': 'nexus/nexus_puppet_burning_v2', 'nexus/nexus_puppet_lantern': 'nexus/nexus_puppet_lantern_v2' };   // v37.2: puppet keys -> Cut's _v2 files
  // mission load: fetch + decode the current stage's big images up front so the first draw doesn't hitch
  function stPreload(sg) {
    const names = [['bg', sg.bg], ['lane', sg.lane]];
    // v37.3 memory: release the previous missions' backdrops (a 960x4800 bg is ~18 MB decoded; all of them used to stay resident)
    const keep = new Set(names.map(([d, n]) => d + '/' + n));
    for (const k in STIMG) if (/^(bg|lane)\//.test(k) && !keep.has(k)) { const i = STIMG[k]; if (i && i.src) try { i.src = ''; } catch (e) {} delete STIMG[k]; }
    if (sg.nexus) for (const k in sg.nexus) { const n = sg.nexus[k]; if (n.sprite) { names.push(['nexus', n.sprite]); (n.states || []).forEach(x => x !== 'normal' && names.push(['nexus', n.sprite + '_' + x])); } }
    names.forEach(([d, n]) => { if (!n) return; const k = d + '/' + n; if (k in STIMG || !STAGE_ART.has(k)) return; STIMG[k] = null; const i = new Image(); i.src = 'assets/' + (ST_FILE[k] || k) + (ST_EXT[d] || '.webp') + '?v=' + (window.APP_VERSION || 1);
      (i.decode ? i.decode() : Promise.reject()).then(() => { try { const w = document.createElement('canvas'); w.width = w.height = 2; w.getContext('2d').drawImage(i, 0, 0, 2, 2); } catch (e) {} STIMG[k] = i; },   // decode + GPU warm-up before first use
      () => { i.onload = () => { STIMG[k] = i; }; if (i.complete && i.naturalWidth) STIMG[k] = i; }); });
  }
  const stImg = (dir, name) => { const k = dir + '/' + name; if (k in STIMG) return STIMG[k]; STIMG[k] = null;
    if (dir === 'npc' ? !NPC_ART[name] : !STAGE_ART.has(k)) return null; const i = new Image();
    i.onload = () => { STIMG[k] = i; }; i.onerror = () => { STIMG[k] = false; }; i.src = 'assets/' + (ST_FILE[k] || k) + (ST_EXT[dir] || '.webp') + '?v=' + (window.APP_VERSION || 1); return null; };
  const npcName = n => NPC_ALIAS[n] || n;
  // sprite for an NPC state: <sprite>_<anim> strip if delivered, else <sprite>_idle with a 2px bob, else the single base frame + bob
  function npcFrames(sprite, anim) {
    const b = npcName(sprite);
    if (anim && NPC_ART[b + '_' + anim]) return [b + '_' + anim, 0];
    if (NPC_ART[b + '_idle']) return [b + '_idle', anim && anim !== 'idle' ? 2 : 0];
    return [NPC_ART[b] ? b : null, NPC_ART[b] && NPC_ART[b][0] > 1 ? 0 : 2];
  }
  function stAnchor(at, i, n) {
    const cb = state.cores.blue, cr = state.cores.red, side = i % 2 ? -1 : 1;
    switch (at) {
      case 'ally_nexus': return [cb.x, cb.y - 40];
      case 'enemy_nexus': return [cr.x, cr.y + 60];
      case 'lane_mid': return [LANE_X, BRIDGE_Y];
      case 'lane_edge': return [LANE_X + side * (LANE_HALF_W + 26), (cb.y - 260) - Math.floor(i / 2) * ((cb.y - 260 - (cr.y + 260)) / Math.max(1, Math.ceil(n / 2)))];
      case 'spawn': return [LANE_X, cb.y - 140];
      case 'ridge_left': return [LANE_X - LANE_HALF_W - 90, WORLD_H * 0.62];
      case 'boss': { const b = S.R && S.R.boss; return b ? [b.x, b.y] : [LANE_X, (state.cores.red ? state.cores.red.y + 80 : BRIDGE_Y)]; }
      default: return [LANE_X, BRIDGE_Y];
    }
  }
  // build the live stage state at match start
  function stageInit(m) {
    const sg = m.stage; if (!sg) return null;
    stPreload(sg);
    const ST = { npcs: [], props: {}, nexus: {}, tint: sg.tint ? Object.assign({ a: 0 }, sg.tint) : null, tintTo: null, overlay: sg.overlay === 'fx_snow' ? 'fx_ash' : sg.overlay || null, parts: [],
      fired: {}, chain: null, queue: [], wave: 0, lastWT: 0, grow: [] };
    const add = (d, i, n, extra) => { if (ST.npcs.length >= NPC_CAP || d.spawnAs) return; let sp = d.sprite;
      if (sp === 'npc_villager' || sp === 'npc_villagers') sp = 'npc_villager_' + VILLAGER_MIX[(i + (d.mix || 0)) % VILLAGER_MIX.length];
      const [x, y] = d.x != null ? [d.x * WORLD_W, d.y * WORLD_H] : stAnchor(d.at, i, n);
      ST.npcs.push(Object.assign({ id: d.id, hidden: !!d.hidden, team: d.team, sprite: sp, anim: d.anim || 'idle', flip: !!d.flip, x: x + (d.dx && S.isNamedNpc(sp) ? Math.sign(d.dx) * Math.max(Math.abs(d.dx), 122) : (d.dx || 0)) + (n > 1 && d.at !== 'lane_edge' ? (i - (n - 1) / 2) * 22 : 0), y: y + (d.dy || 0) + (n > 1 && d.at !== 'lane_edge' ? (i % 2) * 10 : 0), ph: Math.random() * 9, vx: d.vx || 0, tx: d.tx != null ? d.tx * WORLD_W : null, sc: (/child/.test(sp) ? 0.78 : (d.scale || 1)) * (S.isNamedNpc(sp) ? 2 : 1) }, extra)); };
    (sg.npcs || []).forEach(d => { if (d.grow) { ST.grow.push({ d, n: 0 }); return; } const n = d.count || 1; for (let i = 0; i < n; i++) add(d, i, n); });
    ST.add = add;
    (sg.props || []).forEach(p => { ST.props[p.id] = { p, hidden: !!p.hidden, state: p.state || (p.states && p.states[0]) || 'normal' }; });
    if (sg.nexus) ['ally', 'enemy'].forEach(k => { const nx = sg.nexus[k]; if (!nx) return; ST.nexus[k] = { cfg: nx, state: (nx.states && nx.states[0]) || 'normal' };
      if (nx.npc) add({ id: k + '_nexus_npc', sprite: 'npc_' + nx.npc, at: k + '_nexus', dy: k === 'ally' ? 30 : 0 }, 0, 1); });
    return ST;
  }
  // trigger evaluation (hooks into the objective tick)
  function stVal(R, key) {
    const objs = Object.values(R.obj), sum = (k, f) => objs.filter(s => s.o.k === k).reduce((a, s) => a + (s[f] || 0), 0);
    if (key === 'evac_saved') return sum('evac', 'saved');
    if (key === 'wagons_burst') return sum('intercept', 'killed') + sum('escort', 'killed');
    if (key === 'gold') return state.blueGold;
    if (key === 't') return R.t;
    return 0;
  }
  function stTrig(on, R, ST) {
    let mm;
    if (on === 'start') return true;
    if (on === 'tam_saved') return !!ST.tamSaved;   // M02: the spawnAs (Tam) evac unit arrived
    if ((mm = /^(t|gold|evac_saved|wagons_burst)>=(\d+(?:\.\d+)?)$/.exec(on))) return stVal(R, mm[1]) >= +mm[2];
    if ((mm = /^farm_taken:(\w+)$/.exec(on))) { const h = Object.values(R.obj).find(s => s.o.k === 'hold'); if (!h) return false;
      const i = h.o.zones.findIndex(z => z.name.toLowerCase().startsWith(mm[1].toLowerCase())); return i >= 0 && !!h.owned[i]; }
    if ((mm = /^nexus_hp<=(\d+)(?::(ally|enemy))?$/.exec(on))) { const c = state.cores[mm[2] === 'ally' ? 'blue' : 'red']; return c.hp <= c.maxHp * (+mm[1]) / 100; }
    if ((mm = /^boss_phase:(\d+)$/.exec(on))) return (R.phase || 0) >= +mm[1];
    if ((mm = /^gate_hp<=(\d+)$/.exec(on))) { const c = state.cores.red; return c.hp <= c.maxHp * (+mm[1]) / 100; }   // v39.13 the gate = enemy nexus
    if ((mm = /^boss_hp<=(\d+)$/.exec(on))) return !!R.boss && S.bossFrac() * 100 <= +mm[1];
    if ((mm = /^wave:(\d+)$/.exec(on))) return ST.wave >= +mm[1];
    if ((mm = /^wave_faction:(\w+):(\d+)$/.exec(on))) return ((R.fwN || {})[mm[1]] || 0) >= +mm[2];   // v39.15 two-faction waves
    if ((mm = /^ally_arrive:(\w+)$/.exec(on))) return !!(R.allyArrived && R.allyArrived[mm[1]]);
    // v38.1 Cut's Act 2/3 triggers
    const ob = k => Object.values(R.obj).find(s => s.o.k === k);
    if ((mm = /^power_used:(\w+)$/.exec(on))) { const k = state.kp && state.kp.blue; return !!(k && k.uses > 0 && (mm[1] === 'horn' || k.key === mm[1])); }
    if ((mm = /^time:(\d+(?:\.\d+)?)$/.exec(on))) return R.t >= +mm[1];
    if ((mm = /^rescue:(\d+)$/.exec(on))) { const o = ob('rescue'); return !!o && o.cages.filter(c => c.freed).length >= +mm[1]; }
    if (on === 'struct_lost') { const o = ob('protect'); return !!o && o.structs.some(u => u.dead); }
    if ((mm = /^protect:(.+)$/.exec(on))) { const o = ob('protect'); const i = o ? o.o.structs.findIndex(x => x.name === mm[1]) : -1; return i >= 0 && !!o.structs[i].dead; }
    if ((mm = /^vip_hp<=(\d+)$/.exec(on))) { const o = ob('vip'); return !!(o && o.u) && o.u.hp <= (o.u.maxHp || o.o.hp || 500) * (+mm[1]) / 100; }
    if ((mm = /^zone_enemy>=(\d+)$/.exec(on))) { const o = ob('defend'); return !!o && o.enemyT >= +mm[1]; }
    if ((mm = /^beacon_lit:(\d+)$/.exec(on))) { const o = ob('beacons'); return !!o && o.lit.filter(Boolean).length >= +mm[1]; }
    if ((mm = /^beacon:(\d+)$/.exec(on))) { const o = ob('beacons'); return !!o && !!o.lit[+mm[1]]; }
    if ((mm = /^prop_state:(\w+):(\w+)$/.exec(on))) return !!ST.props[mm[1]] && ST.props[mm[1]].state === mm[2];
    if (on === 'damage:fire') { const c = state.cores.red; return c.hp <= c.maxHp * 0.8; }   // M10 gate: burns once the red nexus takes real damage (no per-prop HP yet)
    if ((mm = /^unit_spawned:(\w+)$/.exec(on))) return state.units.some(u => !u.dead && !u.story && u.team === 'blue' && u.type === mm[1]);
    return false;   // win / lose fire from S.onEnd
  }
  function stThen(ST, t) {
    if (!t) return;
    if (t.prop && ST.props[t.prop]) ST.props[t.prop].state = t.state;
    if (t.spawn && ST.add) { if (!(ST.npcs||[]).some(n => n.id && t.spawn.id && n.id === t.spawn.id)) { ST.add(t.spawn, 0, 1); ST.sorted = -1; } }   // v37.2: event-spawned NPC (Felix kneel at M07 win)
    if (t.npc) { const q = typeof t.npc === 'string' ? { id: t.npc, anim: t.anim || t.state } : t.npc;
      ST.npcs.forEach(n => { if (n.id === q.id) { if (q.anim) n.anim = q.anim; if (q.team) n.team = q.team; if (q.team === 'blue') n.flip = !n.flip; } }); }   // v38.1 {id,team,anim}: Yellow/Silver flip to blue
    if (t.show) (Array.isArray(t.show) ? t.show : [t.show]).forEach(id => { ST.npcs.forEach(n => { if (n.id === id) n.hidden = false; }); if (ST.props[id]) ST.props[id].hidden = false; });
    if (t.shake) state.shake = Math.max(state.shake || 0, +t.shake || 0.4);
    if (t.gold && !state.gameOver) state.blueGold += t.gold;
    if (t.nexus) { const [side, s] = typeof t.nexus === 'string' ? ['enemy', t.nexus] : [t.nexus.side || 'enemy', t.nexus.state]; if (ST.nexus[side]) ST.nexus[side].state = s; else ST.nexus[side] = { cfg: {}, state: s }; }
    if (t.tint !== undefined) { ST.tintFrom = ST.tint ? Object.assign({}, ST.tint) : { color: (t.tint || {}).color || '#000', alpha: 0 }; ST.tintTo = t.tint || { color: ST.tintFrom.color, alpha: 0 }; ST.tintK = 0; if (!ST.tint) ST.tint = Object.assign({}, ST.tintFrom); }
    if (t.overlay !== undefined) { ST.overlay = t.overlay; ST.parts = []; }
    if (t.fx) stBurst(ST, t.fx);
  }
  // bark chains: [speaker, voKey, text] lines in the existing bark bubble; VO via VO_LINE, then assets/vo/<key>.m4a
  function stPlayChain(ST, ev) {
    ST.chain = { ev, i: -1 }; stNextLine(ST);
  }
  // v39.2 per-line poses: the speaking stage NPC switches to its _point pose (if that art exists) for the line, then back
  function stPose(who) { const ST = S.R && S.R.stage; if (!ST) return; const id = String(who || '').toLowerCase();
    ST.npcs.forEach(n => { if (n.poseBase === undefined) n.poseBase = n.anim || null; const pt = NPC_ART[npcName(n.sprite) + '_point'];
      n.anim = (pt && n.id === id) ? 'point' : n.poseBase; }); }
  S.stPose = stPose;
  function stNextLine(ST) {
    const ch = ST.chain; if (!ch || ST !== (S.R && S.R.stage)) return;
    ch.i++;
    const L = ch.ev.lines || [];
    if (ch.i >= L.length) { stPose(null); ST.chain = null; const el = $('rb-bark'); if (el) el.style.display = 'none'; stThen(ST, ch.ev.then); const q = ST.queue.shift(); if (q) stPlayChain(ST, q); return; }
    const [who, vk, text] = L[ch.i]; stPose(who);
    let el = $('rb-bark');
    if (!el) { el = document.createElement('div'); el.id = 'rb-bark'; el.className = 'fixed left-1/2 -translate-x-1/2 z-[60] pointer-events-none w-[92%] max-w-sm'; el.style.top = 'calc(var(--sat, 0px) + 118px)'; document.body.appendChild(el); }
    el.innerHTML = `<div class="flex items-center gap-2" style="animation:rbpop .18s ease-out">${portraitHtml(who, 54)}<div class="flex-1 bg-white text-slate-900 rounded-2xl px-2 py-1.5 border-[3px] border-slate-900 shadow-xl text-[12px] font-bold leading-tight"><span class="text-[10px] font-black uppercase text-amber-700">${esc(who)}</span><br>${esc(text)}</div></div>`;
    el.style.display = 'block'; clearTimeout(barkT);
    const gap = (ch.ev.gap != null ? ch.ev.gap : 0.4) * 1000, timed = () => setTimeout(() => stNextLine(ST), 1600 + String(text).length * 45 + gap);
    let a = null;
    // v37.3: goes through the VO priority queue (stage = 2). It used to pause whatever was talking (story/unit lines cut),
    // and a stage line cut by a unit bark never fired onended, so the rest of the chain stalled.
    if (vk && !S.voMuted()) { const fx = VO_LINE[vk] || (VO && VO[vk] && vk + '.m4a?' + VO[vk].h); if (fx) a = voSay(fx, 2, why => { if (why === 'ended') ch.timer = setTimeout(() => stNextLine(ST), 500 + gap); else ch.timer = timed(); }); }
    if (!a) { ch.timer = timed(); return; }
  }
  function stFire(ST, ev) {
    if (ev.lines && ev.lines.length) {
      if (ST.chain) { if (ev.priority) ST.queue.push(ev); return; }   // spec: skipped during another chain unless priority:1
      if (ev.pause) { /* pause:true not used in Act 1; plays like a normal chain (gameplay keeps running) */ }
      stPlayChain(ST, ev);
    } else stThen(ST, ev.then);
  }
  function stageTick(dt) {
    const R = S.R, m = S.m, ST = R && R.stage; if (!ST) return;
    if (S.ensureDrevlarKneel) S.ensureDrevlarKneel();
    if (state.waveTimer > ST.lastWT + 0.5) ST.wave++; ST.lastWT = state.waveTimer;
    (m.stage.events || []).forEach((ev, i) => {
      if (ev.on === 'win' || ev.on === 'lose') return;
      if (ST.fired[i] && ev.once !== false) return;
      const now = stTrig(ev.on, R, ST);
      if (now && !ST.fired[i]) { ST.fired[i] = true; stFire(ST, ev); }
      else if (!now && ev.once === false) ST.fired[i] = false;   // repeatable events re-arm when the condition clears
    });
    for (const k in ST.props) { const P = ST.props[k], b = P.p.bind; if (!b || P.bound) continue;
      if (b !== 'objective_win' && stTrig(b, R, ST)) { P.bound = true; P.state = (P.p.states && P.p.states[1]) || P.state; } }
    ST.grow.forEach(g => { const want = Math.min(g.d.max || 10, stVal(R, g.d.grow)); while (g.n < want && ST.npcs.length < NPC_CAP) { ST.add(Object.assign({}, g.d, { count: 1 }), g.n, g.d.max || 10, { grown: true }); g.n++; } });
    if (ST.tintTo) { ST.tintK = Math.min(1, ST.tintK + dt / 0.6); const a = ST.tintFrom.alpha || 0, b = ST.tintTo.alpha || 0; ST.tint.alpha = a + (b - a) * ST.tintK; ST.tint.color = ST.tintTo.color || ST.tint.color; ST.tint.blend = ST.tintTo.blend || ST.tint.blend; if (ST.tintK >= 1) ST.tintTo = null; }
  }
  function stageEnd(win) {
    const R = S.R, m = S.m, ST = R && R.stage; if (!ST) return;
    (m.stage.events || []).forEach((ev, i) => { if (ev.on === (win ? 'win' : 'lose') && !ST.fired[i]) { ST.fired[i] = true; stThen(ST, ev.then); } });
    if (win) for (const k in ST.props) { const P = ST.props[k]; if (P.p.bind === 'objective_win') P.state = (P.p.states && P.p.states[1]) || P.state; }
    const en = ST.nexus.enemy, d = en && en.cfg.defeat;
    if (win && d && state.cores.red.hp <= 0) { if (d.mode === 'transform') { en.state = d.to; if (d.fx) stBurst(ST, d.fx); } }
  }
  S.stageSpawnAs = function (u, idx) {   // M02: the Nth evac unit uses a named NPC sprite (spawnAs:{index, sprite})
    const sg = S.m && S.m.stage; if (!sg) return; (sg.npcs || []).forEach(d => { if (d.spawnAs && d.spawnAs.index === idx) u.npcSprite = d.spawnAs.sprite; });
  };
  // ---- drawing
  function drawNpc(c, n, now) {
    const [nm, bob0] = npcFrames(n.sprite, n.anim); if (!nm) return;
    const img = stImg('npc', nm); if (!img) return;
    const [fr, fps, ax, ay] = NPC_ART[nm], f = fr > 1 ? Math.floor(now * (fps || 8) + n.ph) % fr : 0;
    const fw = (img.naturalWidth || img.width) / Math.max(1, fr), fh = img.naturalHeight || img.height || fw;   // v39.21 support 256px single-frame NPCs (drevlar kneel)
    const sz = 42 * n.sc, bob = bob0 ? Math.sin(now * 2.2 + n.ph) * bob0 : 0;
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.beginPath(); c.ellipse(n.x, n.y + 1, sz * 0.22, sz * 0.08, 0, 0, Math.PI * 2); c.fill();
    if (n.flip) { c.save(); c.translate(n.x, 0); c.scale(-1, 1); c.drawImage(img, f * fw, 0, fw, fh, -sz * ax, n.y - sz * ay + bob, sz, sz); c.restore(); }
    else c.drawImage(img, f * fw, 0, fw, fh, n.x - sz * ax, n.y - sz * ay + bob, sz, sz);
  }
  function stageDrawNpcs(c) {
    const ST = S.R && S.R.stage; if (!ST || !ST.npcs.length) return;
    const now = performance.now() / 1000;
    if (ST.sorted !== ST.npcs.length) { ST.npcs.sort((a, b) => a.y - b.y); ST.sorted = ST.npcs.length; }   // back-to-front, re-sorted only when NPCs are added
    const dt = Math.min(0.1, now - (ST.lastNow || now)); ST.lastNow = now;
    for (const n of ST.npcs) { if (n.vx) { n.x += n.vx * dt; n.flip = n.vx < 0;   // v37.2 walkers (horse art faces right; mirrored when moving left)
        if (n.tx != null && (n.vx > 0 ? n.x >= n.tx : n.x <= n.tx)) { n.x = n.tx; n.vx = 0; } }
      if (n.y < state.cameraY - 80 || n.y > state.cameraY + viewportH + 80 || n.hidden) continue; drawNpc(c, n, now); }
  }
  function stageDrawProps(c) {
    const ST = S.R && S.R.stage; if (!ST) return;
    for (const k in ST.props) { const P = ST.props[k], p = P.p; if (P.hidden) continue; let pst = P.state; if (p.art && p.bind && /^protect:/.test(p.bind)) { const o = Object.values(S.R.obj || {}).find(q => q.o.k === 'protect'), i = o ? o.o.structs.findIndex(x => x.name === p.bind.slice(8)) : -1, su = i >= 0 && o.structs[i];
        if (su && (su.dead || su.hp < (su.maxHp || 1) * 0.5)) pst = 'burning'; }   // v39.2 damaged (<50%) or destroyed target shows its _burning art
      const aimg = p.art && (stImg('prop', p.art + '_' + (pst === 'broken' ? 'burning' : pst)) || (pst === 'normal' || !stImg('prop', p.art + '_burning')) && stImg('prop', p.art) || stImg('prop', p.art + '_burning'));
      const img = aimg || stImg('prop', p.sprite + '_' + P.state) || stImg('prop', p.sprite);   if (!img) continue;   // v39.1 p.art = Cut's per-target art hook
      const w = p.w || 80, h = w * img.height / img.width, x = p.x * WORLD_W, y = p.y * WORLD_H; c.drawImage(img, x - w / 2, y - h, w, h);
      const fi = !aimg && P.state === 'burning' && stImg('fx', 'fx_fire');   // fx_fire: flickering flame over burning props
      if (fi) { const t = performance.now() / 1000, fw = w * 0.5 * (1 + 0.08 * Math.sin(t * 11 + x)), fh = fw * fi.height / fi.width * (1 + 0.1 * Math.sin(t * 7.3 + y));
        c.save(); c.globalAlpha = 0.85; c.drawImage(fi, x - fw / 2, y - h * 0.55 - fh * 0.6, fw, fh); c.restore(); } }
  }
  // nexus override (sprite only; HP/shield untouched): nexus_<id>_<state>.webp, else nexus_<id>.webp, else the default leader art
  S.nexusImg = function (team) {
    const ST = S.R && S.R.stage; if (!ST) return null; const N = ST.nexus[team === 'blue' ? 'ally' : 'enemy']; if (!N || !N.cfg.sprite) return null;
    return (N.state && N.state !== 'normal' && stImg('nexus', N.cfg.sprite + '_' + N.state)) || stImg('nexus', N.cfg.sprite) || null;
  };
  // code-particle overlays: fx_ash | fx_rain | fx_wind | fx_embers | fx_confetti (screen-space, drawn over the world)
  const FX_N = { fx_ash: 36, fx_rain: 80, fx_wind: 18, fx_embers: 28, fx_confetti: 50, fx_snow: 36 };
  const CONF = ['#facc15', '#f472b6', '#60a5fa', '#4ade80', '#fb923c', '#e879f9'];
  function stBurst(ST, fx) { for (let i = 0; i < 70; i++) ST.parts.push(newPart(fx, true)); }
  function newPart(fx, burst) {
    const W = WORLD_W, H = viewportH, r = Math.random;
    switch (fx) {
      case 'fx_rain': return { fx, x: r() * W * 1.2, y: r() * H, vx: -60, vy: 900 + r() * 300, l: 14 + r() * 10 };
      case 'fx_wind': return { fx, x: -80 - r() * W, y: r() * H, vx: 260 + r() * 160, vy: 0, l: 40 + r() * 60, ph: r() * 6 };
      case 'fx_embers': return { fx, x: r() * W, y: H + r() * 40, vx: (r() - 0.5) * 30, vy: -40 - r() * 50, l: 1.5 + r() * 2, ph: r() * 6, life: 0 };
      case 'fx_confetti': return { fx, x: burst ? W / 2 + (r() - 0.5) * 120 : r() * W, y: burst ? H * 0.3 : -10 - r() * H, vx: burst ? (r() - 0.5) * 420 : (r() - 0.5) * 30, vy: burst ? -200 - r() * 260 : 60 + r() * 60, l: 3 + r() * 3, ph: r() * 6, col: CONF[(r() * CONF.length) | 0], g: burst ? 420 : 0, burst };
      default: return { fx: 'fx_ash', x: r() * W, y: r() * H - (burst ? 0 : 0), vx: 8 + r() * 14, vy: 18 + r() * 22, l: 1.2 + r() * 1.8, ph: r() * 6 };
    }
  }
  let stLastT = 0;
  S.drawTop = function (c) {
    const ST = S.R && S.R.stage; if (!ST) return;
    const now = performance.now() / 1000, dt = Math.min(0.05, stLastT ? now - stLastT : 0.016); stLastT = now;
    const y0 = state.cameraY;
    if (ST.tint && ST.tint.alpha > 0) { c.save(); c.globalCompositeOperation = ST.tint.blend || 'source-over'; c.globalAlpha = ST.tint.alpha; c.fillStyle = ST.tint.color; c.fillRect(0, y0, WORLD_W, viewportH); c.restore(); }
    const ov = ST.overlay, want = ov ? FX_N[ov] || 0 : 0;
    let live = 0; for (const p of ST.parts) if (p.fx === ov && !p.burst) live++;
    for (let i = live; i < want; i++) ST.parts.push(newPart(ov));
    if (!ST.parts.length) return;
    if (window.SETTINGS && SETTINGS.reduceMotion && !ov) { ST.parts.length = 0; return; }
    c.save();
    const keep = [];
    for (const p of ST.parts) {
      p.x += p.vx * dt; p.y += p.vy * dt; if (p.g) p.vy += p.g * dt;
      const H = viewportH, W = WORLD_W;
      let dead = p.fx !== ov && !p.burst;
      if (p.fx === 'fx_rain') { if (p.y > H) { p.y = -20; p.x = Math.random() * W * 1.2; } c.strokeStyle = 'rgba(186,213,255,0.45)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(p.x, y0 + p.y); c.lineTo(p.x + p.vx * 0.016, y0 + p.y - p.l); c.stroke(); }
      else if (p.fx === 'fx_wind') { if (p.x > W + 80) { p.x = -80 - Math.random() * 200; p.y = Math.random() * H; } c.strokeStyle = 'rgba(236,252,203,0.22)'; c.lineWidth = 1.5; c.beginPath(); const yy = y0 + p.y + Math.sin(now * 3 + p.ph) * 4; c.moveTo(p.x, yy); c.quadraticCurveTo(p.x + p.l / 2, yy - 5, p.x + p.l, yy); c.stroke(); }
      else if (p.fx === 'fx_embers') { if (p.y < -10) { p.y = H + 10; p.x = Math.random() * W; } c.fillStyle = `rgba(251,146,60,${0.55 + 0.35 * Math.sin(now * 7 + p.ph)})`; c.fillRect(p.x + Math.sin(now + p.ph) * 6, y0 + p.y, p.l, p.l); }
      else if (p.fx === 'fx_confetti') { if (p.burst) { if (p.y > H + 20) dead = true; } else if (p.y > H) { p.y = -10; p.x = Math.random() * W; } c.fillStyle = p.col; c.save(); c.translate(p.x, y0 + p.y); c.rotate(now * 4 + p.ph); c.fillRect(-p.l / 2, -p.l / 4, p.l, p.l / 2); c.restore(); }
      else { if (p.y > H) { p.y = -5; p.x = Math.random() * W; } c.fillStyle = 'rgba(203,213,225,0.55)'; c.fillRect(p.x + Math.sin(now * 1.3 + p.ph) * 8, y0 + p.y, p.l, p.l); }
      if (!dead) keep.push(p);
    }
    ST.parts = keep;
    c.restore();
  };

  // ---- Act 1 stage blocks: only what level_engine_spec_v1 states per mission (overlays §4, nexus §1/§5, NPCs §2, props §6, example chain §3).
  // bg/lane/prop/nexus art has not been delivered yet: those names are wired and fall back to today's art until the files land.
  const STAGES = {
    P0: { bg: 'bg_p0_festival', overlay: null,   // bg already paints the festival cobbles (matches mock_p0_top_v37); lane_cobble tile left unused here
      nexus: { ally: { sprite: 'nexus_garrow_dais' },
               enemy: { sprite: 'nexus_puppet', states: ['normal', 'burning', 'lantern'], defeat: { mode: 'transform', to: 'lantern', fx: 'fx_confetti' } } },
      npcs: [{ id: 'garrow', sprite: 'npc_garrow_dais', at: 'ally_nexus', dx: -88, dy: 6 },
             { id: 'rufus', sprite: 'npc_rufus_torch', at: 'ally_nexus', dx: 88, dy: 30 },
             { id: 'dancers', sprite: 'npc_villager', count: 6, at: 'lane_edge', anim: 'dance', mix: 6 }],
      // lanterns x3 (off/lit) = the existing Lanterns objective posts, drawn with prop_lantern_<off|lit> when staged (see the lantern draw)
      props: [{ id: 'chair', sprite: 'prop_empty_chair', x: 0.93, y: 0.95, w: 54, states: ['normal'] }],
      events: [{ on: 'nexus_hp<=50:enemy', once: true, then: { nexus: 'burning' } }] },
    M01: { bg: 'bg_m01_farmland_dawn', lane: 'lane_dirt_road',
      npcs: [{ id: 'garrow', sprite: 'npc_garrow', at: 'ally_nexus', dx: -86, anim: 'point' },
             { id: 'villagers', sprite: 'npc_farmer', count: 3, at: 'lane_edge', anim: 'flee', team: 'green' }],
      props: [1, 2, 3, 4].map(i => ({ id: 'hay' + i, sprite: 'prop_haystack', x: i % 2 ? 0.06 : 0.94, y: 0.3 + i * 0.1, w: 56, state: 'normal', states: ['normal', 'burning'] }))
        .concat([0.3, 0.55].flatMap((y, i) => [{ id: 'post' + i + 'l', sprite: 'prop_lantern_post_dark', x: 0.31, y, w: 40, states: ['normal'] }, { id: 'post' + i + 'r', sprite: 'prop_lantern_post_dark', x: 0.69, y, w: 40, states: ['normal'] }])),
      events: [{ on: 'gold>=120', once: true, lines: [['Garrow', 'm01_garrow_bark1', 'They\u2019re falling back!'], ['Rufus', 'm01_rufus_bark1', 'After them!']], gap: 0.4, pause: false, then: { prop: 'hay1', state: 'burning' } }] },
    M02: { bg: 'bg_m02_farmland_ash', overlay: 'fx_ash',
      npcs: [{ id: 'rescued', sprite: 'npc_farmer', grow: 'evac_saved', max: 10, at: 'ally_nexus', dy: 22 }, { id: 'tam_unit', spawnAs: { index: 10, sprite: 'npc_tam' } }],
      props: [{ id: 'cart', sprite: 'prop_cart_overturned', x: 0.2, y: 0.52, w: 74, states: ['normal'] }, { id: 'shield', sprite: 'prop_scorched_shield', x: 0.8, y: 0.6, w: 40, states: ['normal', 'gone'] }],
      events: [{ on: 'tam_saved', once: true, then: { prop: 'shield', state: 'gone' } }] },
    M03: { bg: 'bg_m03_road_dusk',
      props: [{ id: 'barrels', sprite: 'prop_oil_barrels', x: 0.84, y: 0.35, w: 64, states: ['normal'] }, { id: 'puddle', sprite: 'prop_oil_puddle', x: 0.16, y: 0.45, w: 70, states: ['normal'] }] },
    M04: { bg: 'bg_m04_farmland_ashmorning', overlay: 'fx_ash', nexus: { enemy: { defeat: { mode: 'none' } } },
      npcs: [{ id: 'tam', sprite: 'npc_tam', at: 'ally_nexus', dx: 86, anim: 'kneel' }],
      props: [{ id: 'banner', sprite: 'prop_banner', x: 0.72, y: 0.66, w: 50, state: 'green', states: ['green', 'blue'], bind: 'farm_taken:south' }] },
    M05: { bg: 'bg_m05_ridge_night', overlay: 'fx_wind', nexus: { enemy: { defeat: { mode: 'none' } } },
      props: [{ id: 'beacon', sprite: 'prop_windmill', x: 0.15, y: 0.6, w: 80, state: 'normal', states: ['normal', 'beacon_lit'], bind: 'objective_win' }],
      npcs: [{ id: 'horse', sprite: 'npc_horse_riderless', x: -0.05, y: 0.86, vx: 48, tx: 0.3, scale: 1.25 }] },   // v37.2 locked story M05: Garrow's horse comes back alone, saddle empty
    M06: { bg: 'bg_m06_camp_overcast', props: [{ id: 'tent', sprite: 'prop_felix_tent', x: 0.84, y: 0.22, w: 84, state: 'glow', states: ['glow', 'empty'] }] },
    M07: { bg: 'bg_m07_fortress_rain', lane: 'lane_wet_cobble', overlay: 'fx_rain',
      nexus: { enemy: { sprite: 'nexus_felix_fortress', states: ['normal', 'lantern_lit'], defeat: { mode: 'transform', to: 'lantern_lit' } } },
      props: [{ id: 'lantern', sprite: 'prop_green_lantern', x: 0.66, y: 0.1, w: 44, state: 'dark', states: ['dark', 'lit'], bind: 'objective_win' },
              { id: 'wa1', sprite: 'prop_wall_archer', x: 0.14, y: 0.12, w: 54, state: 'up', states: ['up', 'down'] }, { id: 'wa2', sprite: 'prop_wall_archer', x: 0.86, y: 0.12, w: 54, state: 'up', states: ['up', 'down'] }],
      events: [{ on: 'boss_phase:1', once: true, then: { prop: 'wa1', state: 'down' } }, { on: 'boss_phase:1', once: true, then: { prop: 'wa2', state: 'down' } },
               { on: 'boss_phase:2', once: true, then: { prop: 'wa1', state: 'up' } }, { on: 'boss_phase:2', once: true, then: { prop: 'wa2', state: 'up' } },
               { on: 'win', once: true, then: { spawn: { id: 'felix_kneel', sprite: 'npc_felix', anim: 'kneel', at: 'enemy_nexus', dy: 46, scale: 1.2 } } }] }
  };
  for (const k in STAGES) if (M[k]) M[k].stage = STAGES[k];
  const ST23 = {"M08": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "overlay": "fx_embers", "tint": {"color": "#ff8a3d", "alpha": 0.16, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_glade_library", "states": ["normal", "burning"], "state": "burning", "defeat": {"mode": "none"}}}, "npcs": [{"id": "garrow", "sprite": "npc_garrow", "at": "ally_nexus", "dx": 100, "scale": 2}, {"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "glade", "sprite": "npc_glade", "at": "enemy_nexus", "dy": 60, "scale": 2}, {"id": "fleeing", "sprite": "npc_villager", "count": 6, "mix": 6, "at": "lane_edge", "anim": "flee"}], "props": [{"id": "lib1", "sprite": "prop_library", "x": 0.08, "y": 0.3, "w": 70, "states": ["normal", "burning", "broken"], "state": "burning"}, {"id": "lib2", "sprite": "prop_library", "x": 0.92, "y": 0.42, "w": 70, "states": ["normal", "burning", "broken"], "state": "broken"}], "events": [{"on": "power_used:horn", "once": true, "lines": [["Garrow", "m08_garrow_bark1", "When I sound the horn, pull back to the walls. Live to hold the line."]], "gap": 0.4, "pause": false}, {"on": "nexus_hp<=50:enemy", "once": true, "lines": [["Glade", "m08_glade_bark1", "Go home, little king. There's nothing left here worth reading."]], "gap": 0.4, "pause": false, "then": {"prop": "lib1", "state": "broken"}}, {"on": "win", "once": true, "then": {"gold": 120, "spawn": {"id": "wagons", "sprite": "npc_felix", "at": "ally_nexus", "dx": -150, "scale": 2}}}]}, "M09": {"bg": "bg_m09_stacks", "lane": "lane_sand_cobble", "overlay": "fx_ash", "tint": {"color": "#4b3a8c", "alpha": 0.14, "blend": "multiply"}, "npcs": [{"id": "scholars", "sprite": "npc_scholar", "spawnAs": {"unit": "wizard", "sprite": "npc_scholar_flee"}}, {"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": -100, "scale": 2}], "props": [{"id": "cage1", "sprite": "prop_scholar_cage", "x": 0.12, "y": 0.52, "w": 60, "states": ["open"]}, {"id": "cage2", "sprite": "prop_scholar_cage", "x": 0.88, "y": 0.37, "w": 60, "states": ["open"]}, {"id": "stack", "sprite": "prop_bookshelf_gate", "x": 0.9, "y": 0.62, "w": 80, "states": ["normal", "broken"], "state": "normal"}], "events": [{"on": "rescue:1", "once": true, "lines": [["Scholar", "m09_scholar_bark1", "You came! We've been hiding behind the encyclopedias for two days."]], "gap": 0.4, "pause": false}, {"on": "rescue:2", "once": true, "lines": [["Scholar", "m09_scholar_bark2", "Mind the poetry on your way out. Some of it's quite good."]], "gap": 0.4, "pause": false}]}, "M10": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "tint": {"color": "#f5c542", "alpha": 0.1, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_glade_library", "states": ["normal", "burning", "lantern_lit"], "defeat": {"mode": "transform", "to": "lantern_lit"}}}, "npcs": [{"id": "glade", "sprite": "npc_glade", "at": "enemy_nexus", "dy": 60, "scale": 2}, {"id": "garrow", "sprite": "npc_garrow_point", "at": "ally_nexus", "dx": -100, "scale": 2, "anim": "point"}, {"id": "yellow", "sprite": "army_westreach_knight", "at": "lane_edge", "count": 6, "anim": "idle", "team": "yellow"}], "props": [{"id": "gate", "sprite": "prop_bookshelf_gate", "x": 0.5, "y": 0.24, "w": 150, "states": ["normal", "burning", "broken"], "state": "normal", "bind": "damage:fire"}], "events": [{"on": "prop_state:gate:burning", "once": true, "lines": [["Ruphene", "m10_ruphene_bark1", "The star charts. The old atlases. Oh, Glade."]], "gap": 0.4, "pause": false}, {"on": "nexus_hp<=40:enemy", "once": true, "then": {"prop": "gate", "state": "broken"}}]}, "M11": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "overlay": "fx_ash", "tint": {"color": "#1e3a8a", "alpha": 0.18, "blend": "multiply"}, "npcs": [{"id": "vesper", "sprite": "npc_vesper", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "scholars", "sprite": "npc_scholar_cower", "count": 4, "at": "lane_edge", "anim": "cower"}], "props": [{"id": "archive", "sprite": "prop_library", "art": "prop_m11_archive", "x": 0.87, "y": 0.675, "w": 80, "states": ["normal", "burning", "broken"], "state": "normal", "bind": "protect:Archive"}, {"id": "maproom", "sprite": "prop_library", "art": "prop_m11_maproom", "x": 0.12, "y": 0.585, "w": 70, "states": ["normal", "burning", "broken"], "state": "normal", "bind": "protect:Map Room"}, {"id": "hall", "sprite": "prop_library", "art": "prop_m11_hall", "x": 0.88, "y": 0.495, "w": 70, "states": ["normal", "burning", "broken"], "state": "normal", "bind": "protect:Reading Hall"}, {"id": "bar1", "sprite": "prop_barrier_kit", "x": 0.3, "y": 0.45, "w": 60, "states": ["built", "damaged", "broken"], "state": "built"}, {"id": "bar2", "sprite": "prop_barrier_kit", "x": 0.7, "y": 0.45, "w": 60, "states": ["built", "damaged", "broken"], "state": "built"}], "events": [{"on": "nexus_hp<=40:ally", "once": true, "lines": [["Garrow", "m11_garrow_bark1", "Hold your ground! Nobody runs!"]], "gap": 0.4, "pause": false}, {"on": "struct_lost", "once": true, "lines": [["Vesper", "m11_vesper_bark1", "We've lost a library! Hold the others!"]], "gap": 0.4, "pause": false}]}, "M12": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "tint": {"color": "#fbbf24", "alpha": 0.1, "blend": "multiply"}, "npcs": [{"id": "ruphene_vip", "sprite": "npc_ruphene_cline_cloak", "spawnAs": {"vip": true, "scale": 2}}], "props": [{"id": "archive_gate", "sprite": "prop_library", "x": 0.5, "y": 0.1, "w": 90, "states": ["normal"], "state": "normal"}, {"id": "cart", "sprite": "prop_cart_overturned", "x": 0.15, "y": 0.6, "w": 74, "states": ["normal"]}], "events": [{"on": "vip_hp<=50", "once": true, "lines": [["Ruphene", "m12_ruphene_bark1", "I'm fine! Mostly fine. Keep going!"]], "gap": 0.4, "pause": false}]}, "M13": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "overlay": "fx_wind", "tint": {"color": "#a16207", "alpha": 0.12, "blend": "multiply"}, "npcs": [{"id": "garrow", "sprite": "npc_garrow", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": 100, "scale": 2}], "props": [{"id": "rubble", "sprite": "prop_library", "x": 0.1, "y": 0.4, "w": 70, "states": ["broken"], "state": "broken"}, {"id": "rubble2", "sprite": "prop_bookshelf_gate", "x": 0.9, "y": 0.5, "w": 70, "states": ["broken"], "state": "broken"}], "events": [{"on": "nexus_hp<=60:enemy", "once": true, "lines": [["Garrow", "m13_garrow_bark1", "Shoot, step back... Oh, I like this!"]], "gap": 0.4, "pause": false}]}, "M14": {"bg": "bg_m14_canals", "lane": "lane_wet_cobble", "overlay": "fx_rain", "tint": {"color": "#1e3a8a", "alpha": 0.26, "blend": "multiply"}, "npcs": [{"id": "glade", "sprite": "npc_glade", "at": "enemy_nexus", "dy": 60, "scale": 2}, {"id": "villagers", "sprite": "npc_villager", "count": 5, "mix": 5, "at": "lane_edge", "anim": "flee"}], "props": [{"id": "dam1", "sprite": "prop_canal_dam", "x": 0.1, "y": 0.5, "w": 90, "states": ["normal", "broken"], "state": "normal"}, {"id": "dam2", "sprite": "prop_canal_dam", "x": 0.9, "y": 0.5, "w": 90, "states": ["normal", "broken"], "state": "normal"}], "events": [{"on": "time:2", "once": true, "then": {"prop": "dam1", "state": "broken"}}, {"on": "time:3", "once": true, "then": {"prop": "dam2", "state": "broken"}}, {"on": "power_used:horn", "once": true, "lines": [["Garrow", "m14_garrow_bark1", "Lock shields! Nothing gets through!"]], "gap": 0.4, "pause": false}, {"on": "time:60", "once": true, "lines": [["Ruphene", "m14_ruphene_bark1", "Here comes the second wave!"]], "gap": 0.4, "pause": false}]}, "M15": {"bg": "bg_westreach_library", "lane": "lane_sand_cobble", "overlay": "fx_embers", "tint": {"color": "#7c2d12", "alpha": 0.16, "blend": "multiply"}, "npcs": [{"id": "emberquill", "sprite": "npc_emberquill_cast", "x": 0.5, "y": 0.63, "dx": 70, "scale": 2}, {"id": "tam", "sprite": "npc_tam", "at": "ally_nexus", "dx": 100, "scale": 2, "hidden": true}, {"id": "reinf", "sprite": "npc_villager_farmhand", "count": 4, "at": "lane_edge", "anim": "cheer", "team": "green", "hidden": true}], "props": [{"id": "ward", "sprite": "prop_ward_circle", "x": 0.5, "y": 0.63, "w": 200, "states": ["dim", "lit"], "state": "lit"}], "events": [{"on": "time:100", "once": true, "lines": [["Tam", "m15_tam_bark1", "Eastmarch is here, Majesty! Felix sent every farmer who can swing a pitchfork!"]], "gap": 0.4, "pause": false, "then": {"show": ["tam", "reinf"]}}, {"on": "zone_enemy>=20", "once": true, "lines": [["Emberquill", "m15_emberquill_bark1", "Get them off my circle!"]], "gap": 0.4, "pause": false, "then": {"prop": "ward", "state": "dim"}}]}, "M16": {"bg": "bg_m16_library_dusk", "lane": "lane_wet_cobble", "overlay": "fx_embers", "tint": {"color": "#f59e0b", "alpha": 0.18, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_glade_library", "states": ["normal", "burning", "lantern_lit"], "defeat": {"mode": "transform", "to": "lantern_lit"}}}, "npcs": [{"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "rufus", "sprite": "npc_rufus_torch", "at": "ally_nexus", "dx": 100, "scale": 2}, {"id": "yellow", "sprite": "army_westreach_knight", "at": "lane_edge", "count": 6, "anim": "idle", "team": "yellow"}], "props": [{"id": "shelf1", "sprite": "prop_bookshelf_gate", "x": 0.1, "y": 0.25, "w": 80, "states": ["normal", "burning", "broken"], "state": "normal"}, {"id": "shelf2", "sprite": "prop_bookshelf_gate", "x": 0.9, "y": 0.25, "w": 80, "states": ["normal", "burning", "broken"], "state": "normal"}], "events": [{"on": "boss_phase:1", "once": true, "lines": [["Glade", "m16_glade_bark1", "Read this!"]], "gap": 0.4, "pause": false, "then": {"prop": "shelf1", "state": "burning"}}, {"on": "boss_phase:2", "once": true, "lines": [["Glade", "m16_glade_bark2", "The Final Chapter!"]], "gap": 0.4, "pause": false, "then": {"prop": "shelf2", "state": "burning", "tint": {"color": "#b91c1c", "alpha": 0.22}}}, {"on": "win", "once": true, "then": {"nexus": "lantern_lit", "spawn": {"id": "glade_kneel", "sprite": "npc_glade", "at": "enemy_nexus", "dy": 60, "scale": 2}, "npc": {"id": "yellow", "team": "blue", "anim": "cheer"}}}]}, "M17": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "overlay": "fx_ash", "tint": {"color": "#93c5fd", "alpha": 0.14, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_highwatch", "states": ["normal", "lantern_lit"], "defeat": {"mode": "transform", "to": "lantern_lit"}}}, "npcs": [{"id": "cline", "sprite": "npc_cline", "at": "enemy_nexus", "dy": 60, "scale": 2}, {"id": "glade", "sprite": "npc_glade", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "rufus", "sprite": "npc_rufus_torch", "at": "ally_nexus", "dx": 100, "scale": 2}], "props": [{"id": "banner1", "sprite": "prop_silver_banner", "x": 0.1, "y": 0.3, "w": 50, "states": ["silver", "blue"], "state": "silver"}, {"id": "stumps", "sprite": "prop_pine_stumps", "x": 0.9, "y": 0.6, "w": 60, "states": ["normal"]}], "events": [{"on": "nexus_hp<=50:enemy", "once": true, "lines": [["Cline", "m17_cline_bark1", "Go home, Rufus. She's warm, she's fed, and she stays."]], "gap": 0.4, "pause": false}], "note": "overlay fx_ash = stand-in snowfall (else-branch flakes); add fx_snow alias if wanted"}, "M18": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "overlay": "fx_wind", "tint": {"color": "#64748b", "alpha": 0.2, "blend": "multiply"}, "npcs": [{"id": "yellow", "sprite": "army_westreach_knight", "at": "lane_edge", "count": 5, "anim": "cower", "team": "blue"}], "props": [{"id": "slide1", "sprite": "prop_avalanche", "x": 0.12, "y": 0.35, "w": 90, "states": ["normal"]}, {"id": "slide2", "sprite": "prop_avalanche", "x": 0.88, "y": 0.5, "w": 90, "states": ["normal"], "hidden": true}], "events": [{"on": "time:100", "once": true, "lines": [["Garrow", "m18_garrow_bark1", "Here comes the slide! Brace!"]], "gap": 0.4, "pause": false, "then": {"show": ["slide2"], "shake": 0.6}}]}, "M19": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "overlay": "fx_ash", "tint": {"color": "#93c5fd", "alpha": 0.12, "blend": "multiply"}, "npcs": [{"id": "rufus", "sprite": "npc_rufus_torch", "at": "ally_nexus", "dx": 100, "scale": 2}, {"id": "glade", "sprite": "npc_glade", "at": "ally_nexus", "dx": -100, "scale": 2}], "props": [{"id": "catapult", "sprite": "prop_catapult", "x": 0.2, "y": 0.8, "w": 70, "states": ["normal"]}], "events": [{"on": "nexus_hp<=50:enemy", "once": true, "lines": [["Rufus", "m19_rufus_bark1", "Ha! Still hits like it's throwing turnips!"]], "gap": 0.4, "pause": false}]}, "M20": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "overlay": "fx_ash", "tint": {"color": "#1e293b", "alpha": 0.3, "blend": "multiply"}, "npcs": [{"id": "vesper", "sprite": "npc_vesper", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "silver", "sprite": "army_cline_knight", "at": "lane_edge", "count": 6, "anim": "idle", "team": "silver"}], "props": [{"id": "beacon0", "sprite": "prop_beacon", "x": 0.84, "y": 0.676, "w": 60, "states": ["dark", "lit"], "state": "dark", "bind": "beacon:0"}, {"id": "beacon1", "sprite": "prop_beacon", "x": 0.84, "y": 0.495, "w": 60, "states": ["dark", "lit"], "state": "dark", "bind": "beacon:1"}, {"id": "beacon2", "sprite": "prop_beacon", "x": 0.84, "y": 0.315, "w": 60, "states": ["dark", "lit"], "state": "dark", "bind": "beacon:2"}, {"id": "shrine", "sprite": "prop_shrine", "x": 0.14, "y": 0.5, "w": 70, "states": ["normal", "lit"], "state": "normal"}, {"id": "banner", "sprite": "prop_silver_banner", "x": 0.14, "y": 0.3, "w": 50, "states": ["silver", "blue"], "state": "silver"}], "events": [{"on": "beacon_lit:1", "once": true, "lines": [["Glade", "m20_glade_bark1", "One fire's lit!"]], "gap": 0.4, "pause": false, "then": {"prop": "shrine", "state": "lit"}}, {"on": "beacon_lit:3", "once": true, "lines": [["Garrow", "m20_garrow_bark1", "Look! Silver soldiers are lowering their swords!"]], "gap": 0.4, "pause": false, "then": {"npc": {"id": "silver", "team": "blue", "anim": "kneel"}, "prop": "banner", "state": "blue"}}]}, "M21": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "overlay": "fx_wind", "tint": {"color": "#475569", "alpha": 0.18, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_highwatch", "states": ["normal", "lantern_lit"], "defeat": {"mode": "transform", "to": "lantern_lit"}}}, "npcs": [{"id": "cline", "sprite": "npc_cline", "at": "enemy_nexus", "dy": 60, "scale": 2}], "props": [{"id": "stumps", "sprite": "prop_pine_stumps", "x": 0.1, "y": 0.4, "w": 60, "states": ["normal"]}, {"id": "banner", "sprite": "prop_silver_banner", "x": 0.9, "y": 0.2, "w": 50, "states": ["silver"]}], "events": [{"on": "nexus_hp<=50:enemy", "once": true, "lines": [["Cline", "m21_cline_bark1", "Stop climbing, Rufus! She asked for you every night. I hated it."]], "gap": 0.4, "pause": false}]}, "M22": {"bg": "bg_act3_northcrag_keep", "lane": "lane_snow_cobble", "overlay": "fx_ash", "tint": {"color": "#bfdbfe", "alpha": 0.12, "blend": "multiply"}, "npcs": [{"id": "sled", "sprite": "npc_supply_sled", "spawnAs": {"vip": true}}, {"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "spawnAs": {"vip": true, "ride": "sled", "scale": 2}}], "props": [{"id": "cell", "sprite": "prop_cell_door", "x": 0.85, "y": 0.1, "w": 60, "states": ["open"]}], "events": [{"on": "vip_hp<=50", "once": true, "lines": [["Ruphene", "m22_ruphene_bark1", "They're shooting at the sled! Rude!"]], "gap": 0.4, "pause": false}]}, "M23": {"bg": "bg_northcrag_pass", "lane": "lane_snow_cobble", "tint": {"color": "#93c5fd", "alpha": 0.1, "blend": "multiply"}, "npcs": [{"id": "cline", "sprite": "npc_cline", "at": "enemy_nexus", "dy": 60, "scale": 2}, {"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": -100, "scale": 2}], "props": [{"id": "catapult", "sprite": "prop_catapult", "x": 0.2, "y": 0.8, "w": 70, "states": ["normal"]}], "events": [{"on": "nexus_hp<=50:enemy", "once": true, "lines": [["Cline", "m23_cline_bark1", "Lucky shot!"]], "gap": 0.4, "pause": false}]}, "M24": {"bg": "bg_act3_northcrag_keep", "lane": "lane_snow_cobble", "overlay": "fx_ash", "tint": {"color": "#1e1b4b", "alpha": 0.28, "blend": "multiply"}, "nexus": {"enemy": {"sprite": "nexus_highwatch", "states": ["normal", "lantern_lit"], "defeat": {"mode": "transform", "to": "lantern_lit"}}}, "npcs": [{"id": "ruphene", "sprite": "npc_ruphene_cline_cloak", "at": "ally_nexus", "dx": -100, "scale": 2}, {"id": "rufus", "sprite": "npc_rufus_torch", "at": "ally_nexus", "dx": 100, "scale": 2}], "props": [{"id": "beacon", "sprite": "prop_beacon", "x": 0.85, "y": 0.12, "w": 60, "states": ["dark", "lit"], "state": "dark", "bind": "objective_win"}], "events": [{"on": "boss_phase:1", "once": true, "lines": [["Cline", "m24_cline_bark1", "The light is mine!"]], "gap": 0.4, "pause": false}, {"on": "boss_phase:2", "once": true, "lines": [["Doom", "m24_doom_bark1", "Keep the light, Cline. Keep the girl."]], "gap": 0.4, "pause": false, "then": {"tint": {"color": "#7f1d1d", "alpha": 0.25}}}, {"on": "win", "once": true, "then": {"nexus": "lantern_lit", "tint": {"color": "#fde68a", "alpha": 0.12}, "spawn": {"id": "cline_kneel", "sprite": "npc_cline_kneel", "at": "enemy_nexus", "dy": 60, "scale": 2}}}]}};   // v38.1 Cut's stages_act2/3.json (M10 gate y .2->.24, M11 archive x .5->.8: clear of the lane/structs)
  for (const k in ST23) if (M[k]) M[k].stage = ST23[k];
  { const PH = { M08: 'bg_m03_road_dusk', M09: 'bg_m06_camp_overcast', M10: 'bg_m07_fortress_rain', M11: 'bg_m05_ridge_night', M12: 'bg_m03_road_dusk', M13: 'bg_m04_farmland_ashmorning',
      M14: 'bg_m07_fortress_rain', M15: 'bg_m05_ridge_night', M16: 'bg_m07_fortress_rain', M17: 'bg_m05_ridge_night', M18: 'bg_m05_ridge_night', M19: 'bg_m03_road_dusk', M20: 'bg_m05_ridge_night',
      M21: 'bg_m07_fortress_rain', M22: 'bg_m06_camp_overcast', M23: 'bg_m04_farmland_ashmorning', M24: 'bg_m07_fortress_rain' };   // v38 PLACEHOLDER Act 1 art (TODO media: act2/act3_media_manifest.md)
    for (const k in PH) if (M[k] && !M[k].stage) M[k].stage = Object.assign({ bg: PH[k], placeholder: true }, /M1[04]|M16|M21|M24/.test(k) ? { lane: 'lane_wet_cobble' } : {}, /M14/.test(k) ? { overlay: 'fx_rain' } : {}); }
  { const draw0 = S.draw; S.draw = function (c) { draw0(c); if (S.R && S.R.stage) stageDrawProps(c);
      const sp = S.R && S.R.shatteredSpire;   // v39.21 keep the approved shattered still on the field after the unit dies
      if (sp && !state.units.some(u => u.story && u.type === 'spire' && u.label === 'Crystal Spire' && !u.dead)) {
        const img = stImg('prop', 'prop_crystal_spire_shattered');
        if (img) { const sc = 1.7; c.drawImage(img, sp.x - img.width * sc / 2, sp.y - img.height * sc * 0.92, img.width * sc, img.height * sc); label(c, 'SHATTERED SPIRE', sp.x, sp.y - Math.round(img.height * sc * 0.92) - 8); }
      }
    }; }
  function label(c, t, x, y) { c.save(); c.font = 'bold 12px sans-serif'; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(15,23,42,0.85)'; c.strokeText(t, x, y); c.fillStyle = '#f8fafc'; c.fillText(t, x, y); c.restore(); }

  // ------------------------------------------------------------------ DOM / UI
  const $ = id => document.getElementById(id);
  const esc = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  function injectUI() {
    const root = $('app') || document.body.querySelector('#game-container') || document.body;
    const host = document.getElementById('modal-menu').parentElement;
    host.insertAdjacentHTML('beforeend', `
      <div id="story-hud" class="hidden absolute z-30 pointer-events-none" style="top:calc(var(--sat, 0px) + 8px);left:64px;right:52px"></div>
      <div id="modal-story" class="hidden absolute inset-0 z-[58] flex flex-col items-center overflow-y-auto text-center" style="background:radial-gradient(circle at 50% 45%,#3f3a2c 0%,#1c1a14 70%,#0b0a07 100%)">
        <div class="w-full max-w-sm px-3 pt-3 flex items-center justify-between">
          <button id="st-back" class="py-1.5 px-3 rounded-lg bg-slate-700 text-slate-100 font-black text-[11px] uppercase">\u2190 Menu</button>
          <div class="text-[11px] font-black text-amber-200" id="st-purse"></div>
        </div>
        <h2 class="text-2xl font-black text-amber-300 uppercase tracking-wider mt-1" style="font-family:serif">The Realm of Paradale</h2>
        <div class="text-[10px] text-amber-100/70 mb-1">Act 1 \u00B7 The Red-Eyed Crowns</div>
        <div id="st-map" class="relative w-full max-w-sm" style="aspect-ratio:1/1"></div>
        <div id="st-legend" class="flex flex-wrap justify-center gap-1 text-[9px] font-bold text-slate-200 px-2 mb-1"></div>
        <div id="st-region" class="w-full max-w-sm px-3 pb-3"></div>
        <div class="w-full max-w-sm px-3 pb-4 grid grid-cols-2 gap-2">
          <button id="st-cine" class="py-2 rounded-lg bg-indigo-800/80 text-indigo-100 font-black text-[10px] uppercase">\u{1F3AC} Cinematics</button>
          <button id="st-prologue" class="py-2 rounded-lg bg-sky-800/80 text-sky-100 font-black text-[10px] uppercase">\u{1F3EE} Replay Prologue</button>
          <button id="st-cineall" class="py-2 rounded-lg bg-fuchsia-900/80 text-fuchsia-100 font-black text-[10px] uppercase">\u{1F513} Unlock all cinematics (beta)</button>
          <button id="st-shop" class="py-2 rounded-lg bg-amber-800/80 text-amber-100 font-black text-[10px] uppercase">\u{1F4B0} Treasury</button>
          <button id="st-export" class="py-2 rounded-lg bg-slate-700 text-slate-100 font-black text-[10px] uppercase">Export save</button>
          <button id="st-import" class="py-2 rounded-lg bg-slate-700 text-slate-100 font-black text-[10px] uppercase">Import save</button>
        </div>
      </div>
      <div id="modal-brief" class="hidden absolute inset-0 z-[59] bg-black/90 backdrop-blur-md flex flex-col items-center justify-start overflow-y-auto p-4 text-center"></div>`);
    $('st-back').onclick = () => { $('modal-story').classList.add('hidden'); $('modal-menu').classList.remove('hidden'); };
    $('st-export').onclick = () => { const s = exportSave(); try { navigator.clipboard && navigator.clipboard.writeText(s); } catch (e) {} prompt('Your story save (copied). Keep it somewhere safe:', s); };
    $('st-import').onclick = () => { const s = prompt('Paste a ' + (window.RB_TITLE || 'Paradale: Dark March') + ' save (RB1....):'); if (!s) return; const r = importSave(s); alert(r === true ? 'Save imported!' : 'Could not import: ' + r); S.openMap(); };
    $('st-shop').onclick = () => openTreasury();
    $('st-cine').onclick = () => S.openCinematics();
    $('st-prologue').onclick = () => S.brief('P0');                     // v34.2: tutorial/prologue always replayable
    $('st-cineall').onclick = () => { SAVE.cineAll = true; persist(); S.openCinematics(); };
    // menu entry (keeps Quick Match + multiplayer intact)
    const menuBox = $('btn-loadout');
    menuBox.insertAdjacentHTML('beforebegin', `<button id="btn-story" class="w-full max-w-xs mb-2 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-yellow-500 text-slate-950 font-black text-sm uppercase tracking-wider shadow-lg active:scale-95">\u{1F4D6} Story <span class="normal-case font-bold text-[10px]">\u00B7 Act 1</span></button>`);
    // v35.5: Story always plays the narrator intro (skippable), then the map
    $('btn-story').onclick = () => {
      const pr = S.playCine('intro_realm'); S._introJust = true;
      const tap = document.querySelector('#rb-cine [data-c=tap]'); if (tap) tap.click();   // inside the user gesture -> plays with sound
      pr.then(() => S.openMap());
    };
    // v29: voices toggle + credits
    // v35.6: home = exactly Story, Skirmish (accordion: army, difficulty, loadout), Multiplayer, Options.
    //        Loadout also reachable from Multiplayer; Voices + Credits live in Options.
    (() => {
      const menu = $('modal-menu'), card = menu.querySelector('.diff-btn').closest('#modal-menu > div');
      const lbl = card.querySelector('div'); if (lbl) lbl.remove();
      card.querySelectorAll('.army-btn, .diff-btn').forEach(b => { b.classList.remove('py-2'); b.classList.add('py-3'); });
      card.className = 'w-full bg-slate-800/90 rounded-xl p-3 border border-slate-700 mt-2';
      const lo = $('btn-loadout'); lo.className = 'w-full mt-3 py-3 rounded-lg bg-slate-700 text-slate-100 font-black text-xs uppercase tracking-wider active:scale-95'; card.appendChild(lo);
      const wrap = document.createElement('div'); wrap.id = 'skirmish-wrap'; wrap.className = 'w-full max-w-xs mb-2';
      wrap.innerHTML = `<button id="btn-skirmish" aria-expanded="false" class="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 text-white font-black text-sm uppercase tracking-wider shadow-lg active:scale-95 flex items-center justify-center gap-2">\u2694\uFE0F Skirmish <span class="normal-case font-bold text-[10px]">\u00B7 vs Computer</span><span id="skirm-chev" style="display:inline-block;transition:transform .25s">\u25BE</span></button><div id="skirmish-panel" style="display:grid;grid-template-rows:0fr;transition:grid-template-rows .28s ease, opacity .28s ease;opacity:0"><div style="overflow:hidden;min-height:0"></div></div>`;
      wrap.querySelector('#skirmish-panel > div').appendChild(card);
      const panel = wrap.querySelector('#skirmish-panel'), sb = wrap.querySelector('#btn-skirmish'), chev = wrap.querySelector('#skirm-chev');
      const setOpen = o => { panel.style.gridTemplateRows = o ? '1fr' : '0fr'; panel.style.opacity = o ? '1' : '0'; panel.inert = !o; sb.setAttribute('aria-expanded', o); chev.style.transform = o ? 'rotate(180deg)' : ''; };
      setOpen(false);
      sb.onclick = () => setOpen(sb.getAttribute('aria-expanded') !== 'true');
      const fr = $('btn-friend'); fr.className = 'w-full max-w-xs mb-2 py-3 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white font-black text-sm uppercase tracking-wider shadow-lg active:scale-95'; fr.innerHTML = '\u{1F465} Multiplayer <span class="normal-case font-bold text-[10px]">(2 phones)</span>';
      const st = $('btn-settings'), sum = $('settings-summary'); st.innerHTML = '\u2699\uFE0F Options '; if (sum) st.appendChild(sum);
      st.className = 'w-full max-w-xs mb-2 py-3 rounded-xl bg-slate-600 text-slate-50 font-black text-sm uppercase tracking-wider active:scale-95';
      const acc = $('xflex-account');
      const keep = new Set([$('menu-logo'), $('menu-title'), acc].filter(Boolean)), main = [$('btn-story'), wrap, fr, st];
      [...menu.children].filter(e => !keep.has(e) && !main.includes(e) && e.tagName !== 'STYLE' && e.tagName !== 'P').forEach(e => e.remove());
      const sub = menu.querySelector('p');
      main.forEach(e => menu.appendChild(e));
      if (acc) { if (sub && sub.nextSibling) menu.insertBefore(acc, sub.nextSibling); else menu.insertBefore(acc, $('btn-story')); }
      menu.classList.add('overflow-y-auto'); menu.style.justifyContent = 'safe center';
      // Voices + Credits -> Options
      const vc = document.createElement('div'); vc.className = 'w-full max-w-xs grid grid-cols-2 gap-2 mt-3';
      vc.innerHTML = `<button id="btn-vo" class="py-3 rounded-xl bg-slate-700 text-slate-100 font-black text-xs uppercase active:scale-95"></button><button id="btn-credits" class="py-3 rounded-xl bg-slate-700 text-slate-100 font-black text-xs uppercase active:scale-95">\u{1F4DC} Credits</button>`;
      const ms = $('modal-settings'); $('settings-done').before(vc); ms.classList.remove('justify-center'); ms.classList.add('justify-start', 'overflow-y-auto');
      const h2 = ms.querySelector('h2'); if (h2) h2.textContent = 'Options';
      // Loadout also in Multiplayer
      const ch = $('mp-step-choose'); if (ch) { const mb = document.createElement('button'); mb.id = 'btn-mp-loadout'; mb.className = 'w-full py-3 rounded-xl bg-slate-700 text-slate-100 font-black text-xs uppercase tracking-wider active:scale-95'; mb.innerHTML = '\u2694\uFE0F Leader, loadout &amp; map'; mb.onclick = () => lo.click(); ch.children[0].after(mb); }
    })();
    const voLbl = () => $('btn-vo').textContent = S.voMuted() ? '\u{1F507} Voices off' : '\u{1F50A} Voices on';
    voLbl(); $('btn-vo').onclick = () => { S.setVoMute(!S.voMuted()); voLbl(); };
    $('btn-credits').onclick = () => showPanel('Credits', CREDITS_HTML);
  }
  function showPanel(title, html, buttons) {
    const b = $('modal-brief');
    b.innerHTML = `<div class="w-full max-w-sm bg-slate-900/95 border border-amber-700/60 rounded-2xl p-4 mt-6 text-left">
      <h3 class="text-lg font-black text-amber-300 uppercase mb-2 text-center">${title}</h3>${html}
      <div class="grid ${buttons && buttons.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} gap-2 mt-3">${(buttons || [['Close', 'close']]).map(([t, k], i) => `<button data-k="${k}" class="py-3 rounded-xl ${i === (buttons || []).length - 1 && k !== 'close' ? 'bg-amber-500 text-slate-950' : 'bg-slate-700 text-slate-100'} font-black text-xs uppercase">${t}</button>`).join('')}</div></div>`;
    b.classList.remove('hidden');
    return new Promise(res => b.querySelectorAll('button[data-k]').forEach(x => x.onclick = () => { b.classList.add('hidden'); res(x.dataset.k); }));
  }

  // ---- v29: dialogue (portraits + speech bubbles + pre-rendered Piper voice) ----
  const BARKS = {
    farm_won: ['Farmer', 'That\u2019s my father\u2019s barn! Plant it, plant it!'],
    farm_lost: ['Farmer', 'They took a farm back! Hurry!'],
    guard_down: ['Garrow', 'One less guard. Felix will feel that.'],
    lantern: ['Ruphene', 'That one\u2019s for Eastmarch!'],
    lantern_2: ['Ruphene', 'Westreach! Somebody tell Glade to look up from his book!'],
    lantern_3: ['Ruphene', 'And Northcrag. Wherever you are, love.'],
    freed: ['Garrow', 'Free! Where\u2019s my horse? \u2026Where\u2019s my sword?'],
    reinf: ['Ruphene', 'Reinforcements! Right on time.'],
    wagon_in: ['Felix', 'More oil! Burn it all. Nobody gets it.'],
    phase2: ['Felix', 'I\u2019ll cut this field in two. Pick a side, Rufus.'],
    phase3: ['Felix', 'Archers! Rain on everything Paradale ever touched!'],
    felix_down: ['Felix', 'The fire\u2026 it\u2019s going out\u2026 why is it so cold\u2026'],
    felix_flee: ['Felix', 'Not yet! Back to the walls!'],
    // v39.6 M16 boss: Glade's own lines (spellbound mentor, bad orders). Text-only until Cut records them.
    m16_felix_flee: ['Glade', 'Back to the stacks! Seal the doors behind me. Leave the wounded, they\u2019ll only slow us.'],
    m16_phase2: ['Glade', 'You always skipped to the last page, Rufus. Let me read you the middle.'],
    m16_phase3: ['Glade', 'Archers, fire into the stacks! Burn what\u2019s left. It was only ever paper.'],
    m16_felix_down: ['Glade', 'That feeling\u2026 it\u2019s gone. Rufus? Ruphene? What did I just order them to do?'],
  };
  S.BARKS = BARKS;
  const PORTRAIT = { Rufus: 'rufus', Ruphene: 'ruphene', Vesper: 'vesper', Garrow: 'garrow', Felix: 'felix', Pip: 'pip', Farmer: 'farmer', Tam: 'tam', Glade: 'glade', Tobb: 'tobb', Storyteller: 'storyteller', Outrider: 'outrider', 'Garrow\u2019s Outrider': 'outrider', '???': 'mystery', Cline: 'cline', Emberquill: 'emberquill', 'Ember Quill': 'emberquill', Scholar: 'scholar', Messenger: 'outrider', Doom: 'mystery' };
  let gladeAfter = false, briefM = null;   // v39.2: Glade is spellbound in Act 2 until his M16 turn (M16 after-dialogue); clean after that
  const gladeTainted = S.gladeTainted = () => { const m = S.m || briefM; if (gladeAfter || !m || m.act !== 2) return false; const n = parseInt(String(m.id).slice(1), 10); return n >= 8 && n <= 16; };
  const gladePortrait = () => gladeTainted() ? 'glade_tainted' : 'glade';
  let felixAfter = false;   // v36.7: Felix wears felix_tainted in Act 1 until his redemption (M07 after-dialogue); clean from Act 2 on
  const felixPortrait = () => (felixAfter || (S.m && S.m.act > 1)) ? 'felix' : 'felix_tainted';   // v36.7 X5: keyed on the mission, not the save
  const LEFT = { Rufus: 1, Ruphene: 1, Garrow: 1, Pip: 1, Farmer: 1, Tam: 1, Vesper: 1, Outrider: 1, 'Garrow\u2019s Outrider': 1 };
  let VO = null;
  // ---- v37.3 VO manager: one voice at a time, priority story(3) > stage barks(2) > unit barks(1).
  // A line never interrupts an equal/higher one; it waits in the queue (unit barks: max 1 queued, dropped when stale).
  // Only a new story line replaces the current story line (player tapped ahead). onend(why) always fires exactly once.
  const VOQ = { cur: null, q: [], log: [] }; S.VOQ = VOQ;
  const voLog = (ev, j) => { VOQ.log.push([Math.round(performance.now()), ev, j.prio, j.file]); if (VOQ.log.length > 200) VOQ.log.shift(); };
  function voEnd(j, why) { if (j.fin) return; j.fin = true; voLog(why, j); if (j.a) { try { j.a.onended = j.a.onerror = null; if (why !== 'ended') j.a.pause(); j.a.removeAttribute('src'); j.a.load(); } catch (e) {} }
    if (VOQ.cur === j) VOQ.cur = null; try { j.onend && j.onend(why); } catch (e) {} if (!VOQ.cur) voNext(); }
  function voNext() { const now = performance.now();
    while (VOQ.q.length) { const j = VOQ.q.shift(); const age = now - j.t;
      if ((j.prio === 1 && age > 4000) || (j.prio === 2 && age > 15000) || S.voMuted()) { voEnd(j, 'dropped'); continue; } return voStart(j); } }
  function voStart(j) { VOQ.cur = j; voLog('start', j);
    try { const a = j.a = new Audio('assets/vo/' + j.file); a.volume = 0.95; a.onended = () => voEnd(j, 'ended'); a.onerror = () => voEnd(j, 'error');
      const p = a.play(); if (p && p.catch) p.catch(() => voEnd(j, 'error')); } catch (e) { voEnd(j, 'error'); } }
  function voSay(file, prio, onend) {
    if (S.voMuted()) return null;
    const j = { file, prio, onend, t: performance.now() }, c = VOQ.cur;
    if (c && !c.fin) {
      if (prio >= 3) { VOQ.cur = j; voEnd(c, 'stopped'); }   // story line: takes over now
      else { if (prio === 1 && (c.prio === 1 || VOQ.q.some(x => x.prio === 1))) { voLog('dropped', j); return null; }
        voLog('queued', j); VOQ.q.push(j); VOQ.q.sort((a, b) => b.prio - a.prio); return j; }
    }
    voStart(j); return j;
  }
  S.voStop = (minPrio) => { VOQ.q.slice().forEach(j => { if (j.prio >= (minPrio || 0)) { VOQ.q.splice(VOQ.q.indexOf(j), 1); voEnd(j, 'dropped'); } }); if (VOQ.cur && VOQ.cur.prio >= (minPrio || 0)) voEnd(VOQ.cur, 'stopped'); };
  const VO_LINE = {"m01_garrow_bark1": "m01_garrow_bark1.m4a?be62fd", "m01_rufus_bark1": "m01_rufus_bark1.m4a?5099d7", "P0_b0": "p0_ruphene_01_v2.m4a?v394", "P0_b1": "p0_rufus_01.m4a?b00906", "P0_b2": "p0_ruphene_02.m4a?v394", "P0_b3": "p0_vesper_02.m4a?2d210a", "P0_b4": "p0_garrow_01.m4a?7e7925", "P0_b5": "p0_garrow_02.m4a?601911", "bark_lantern": "p0_ruphene_03_v2.m4a?v394", "bark_lantern_2": "p0_ruphene_04.m4a?v394", "bark_lantern_3": "p0_ruphene_05_v2.m4a?v394", "P0_a0": "p0_vesper_03.m4a?0f41b4", "P0_a1": "p0_rufus_02.m4a?cda406", "prologue_lanterns_l0": "p0_storyteller_04.m4a?051159", "prologue_lanterns_l1": "p0_tobb_01.m4a?90bc3b", "prologue_lanterns_l2": "p0_vesper_01.m4a?f5b24a", "prologue_lanterns_l3": "p0_tobb_02.m4a?392171", "M01_b0": "m01_vesper_01.m4a?050bb5", "M01_b1": "m01_garrow_brief.m4a?4f3991", "M01_a0": "m01_rufus_02.m4a?f8fc22", "M01_a1": "m01_felix_01.m4a?ec7bb8", "M01_a2": "m01_rufus_03.m4a?79254d", "M01_a3": "m01_felix_02.m4a?e9036e", "M02_b0": "m02_rufus_02.m4a?b63d96", "M02_b1": "m02_garrow_02.m4a?dfa0bd", "M02_a0": "m02_farmer_01.m4a?f14da3", "M02_a1": "m02_rufus_03.m4a?8ff55a", "M03_b0": "m03_garrow_01.m4a?d40200", "bark_wagon_in": "m03_felix_01.m4a?63707a", "M03_a0": "m03_rufus_01.m4a?15b168", "M03_a1": "m03_garrow_02.m4a?8f7f67", "M04_b0": "m04_garrow_01.m4a?528b8b", "M04_b1": "m04_vesper_01.m4a?3f4605", "M04_b2": "m04_garrow_02.m4a?8a83cd", "bark_farm_won": "m04_farmer_01.m4a?f6ae59", "bark_farm_lost": "m04_farmer_02.m4a?e3d457", "bark_guard_down": "m04_garrow_03.m4a?7f45d2", "M04_a0": "m04_rufus_01.m4a?e4bf19", "M05_b0": "m05_rufus_02.m4a?d7cc80", "M05_b1": "m05_vesper_01.m4a?7307f9", "M05_b2": "m05_rufus_03.m4a?154949", "M05_a0": "m05_farmer_01.m4a?44faa6", "M05_a1": "m05_rufus_04.m4a?3aaffb", "M06_b0": "m06_vesper_01.m4a?02e150", "M06_b1": "m06_rufus_01.m4a?bba3c8", "M06_b2": "m06_vesper_02.m4a?1d8689", "bark_freed": "m06_garrow_01.m4a?9edeee", "M06_a0": "m06_garrow_02.m4a?2855bd", "M06_a1_garrow": "ch1_m06_garrow_somebody.m4a?637301", "M07_b0": "m07_felix_01.m4a?f3dce6", "M07_b1": "m07_rufus_01.m4a?f20ea0", "bark_phase2": "m07_felix_02.m4a?679afe", "bark_phase3": "m07_felix_03.m4a?047a84", "bark_felix_down": "m07_felix_04.m4a?dd7614", "bark_felix_flee": "m07_felix_05.m4a?7bd2cb", "M07_a0": "m07_felix_06.m4a?1d34f8", "M07_a1": "m07_rufus_02.m4a?2c6d1b", "M07_a2": "m07_vesper_01.m4a?7b3884", "M07_a3": "m07_garrow_01.m4a?5445f0", "M07_a4": "m07_felix_07.m4a?4d38dc", "M07_a5": "m07_vesper_02.m4a?d07eeb", "bark_reinf": "ch1_global_ruphene_01.m4a?v394", "M01_b2": "m01_rufus_01.m4a?f2cb1e", "M05_a2": "ch1_m05_vesper_beacon.m4a?8979d2", "M06_a2": "m06_garrow_03.m4a?9d5470", "P0_a2": "p0_garrow_05.m4a?e87c1c", "M08_a4": "m08_a4_rufus.m4a?97f6b7", "M08_a5": "m08_a5_garrow.m4a?c8bf7d", "M09_a3": "m09_a3_scholar.m4a?a09545", "M10_a4": "m10_a4_rufus.m4a?b435ff", "M11_a3": "m11_a3_scholar.m4a?eb434a", "M11_a4": "m11_a4_vesper.m4a?d655b6", "M13_a3": "m13_a3_garrow.m4a?caaca9", "M15_a3": "m15_a3_emberquill.m4a?0996e6", "M16_a7": "m16_a7_glade.m4a?3a4ede", "M16_a8": "m16_a8_rufus.m4a?440742"};
  Object.assign(VO_LINE, {"tut_m08_roster": "tut_m08_roster.m4a?v381", "M08_b0": "m08_b0_storyteller.m4a?v381", "M08_b1": "m08_b1_rufus.m4a?v381", "M08_b2": "m08_b2_ruphene_v2.m4a?v394", "M08_b3": "m08_b3_rufus.m4a?v381", "M08_b4": "m08_b4_ruphene_v2.m4a?v394", "M08_b5": "m08_b5_garrow.m4a?v381", "M08_a0": "m08_a0_rufus.m4a?v381", "M08_a1": "m08_a1_felix.m4a?v381", "M08_a2": "m08_a2_vesper.m4a?v381", "M08_a3": "m08_a3_vesper.m4a?v381", "M08_l0": "m08_l0_garrow.m4a?v381", "m08_garrow_bark1": "m08_garrow_bark1.m4a?v381", "m08_glade_bark1": "m08_glade_bark1.m4a?v381", "tut_m09_roster": "tut_m09_roster_v2.m4a?v394", "M09_b0": "m09_b0_vesper.m4a?v381", "M09_b1": "m09_b1_garrow.m4a?v381", "M09_b2": "m09_b2_ruphene_v2.m4a?v394", "M09_b3": "m09_b3_rufus.m4a?v381", "M09_a0": "m09_a0_scholar.m4a?v381", "M09_a1": "m09_a1_ruphene_v2.m4a?v394", "M09_a2": "m09_a2_rufus.m4a?v381", "M09_l0": "m09_l0_garrow.m4a?v381", "m09_scholar_bark1": "m09_scholar_bark1.m4a?v381", "m09_scholar_bark2": "m09_scholar_bark2.m4a?v381", "tut_m10_roster": "tut_m10_roster.m4a?v381", "M10_b0": "m10_b0_glade.m4a?v381", "M10_b1": "m10_b1_ruphene_v2.m4a?v394", "M10_b2": "m10_b2_garrow.m4a?v381", "M10_b3": "m10_b3_rufus.m4a?v381", "M10_a0": "m10_a0_rufus.m4a?v381", "M10_a1": "m10_a1_garrow.m4a?v381", "M10_a2": "m10_a2_tobb.m4a?v381", "M10_a3": "m10_a3_rufus.m4a?v381", "M10_l0": "m10_l0_ruphene_v2.m4a?v394", "m10_ruphene_bark1": "m10_ruphene_bark1_v2.m4a?v394", "tut_m11_roster": "tut_m11_roster.m4a?v381", "M11_b0": "m11_b0_vesper.m4a?v381", "M11_b1": "m11_b1_ruphene_v2.m4a?v394", "M11_b2": "m11_b2_rufus.m4a?v381", "M11_a0": "m11_a0_ruphene_v2.m4a?v394", "M11_a1": "m11_a1_scholar.m4a?v381", "M11_a2": "m11_a2_vesper.m4a?v381", "M11_l0": "m11_l0_rufus.m4a?v381", "m11_garrow_bark1": "m11_garrow_bark1.m4a?v381", "m11_vesper_bark1": "m11_vesper_bark1.m4a?v381", "tut_m12_roster": "tut_m12_roster.m4a?v381", "M12_b0": "m12_b0_ruphene_v2.m4a?v394", "M12_b1": "m12_b1_rufus.m4a?v381", "M12_b2": "m12_b2_garrow.m4a?v381", "M12_b3": "m12_b3_rufus.m4a?v381", "M12_a0": "m12_a0_ruphene_v2.m4a?v394", "M12_a1": "m12_a1_rufus.m4a?v381", "M12_a2": "m12_a2_vesper.m4a?v381", "M12_a3": "m12_a3_rufus.m4a?v381", "M12_l0": "m12_l0_garrow.m4a?v381", "m12_ruphene_bark1": "m12_ruphene_bark1_v2.m4a?v394", "tut_m13_roster": "tut_m13_roster.m4a?v381", "M13_b0": "m13_b0_rufus.m4a?v381", "M13_b1": "m13_b1_ruphene_v2.m4a?v394", "M13_b2": "m13_b2_garrow.m4a?v381", "M13_b3": "m13_b3_ruphene_v2.m4a?v394", "M13_a0": "m13_a0_garrow.m4a?v381", "M13_a1": "m13_a1_ruphene_v2.m4a?v394", "M13_a2": "m13_a2_rufus.m4a?v381", "M13_l0": "m13_l0_ruphene_v2.m4a?v394", "m13_garrow_bark1": "m13_garrow_bark1.m4a?v381", "tut_m14_roster": "tut_m14_roster.m4a?v381", "M14_b0": "m14_b0_glade.m4a?v381", "M14_b1": "m14_b1_vesper.m4a?v381", "M14_b2": "m14_b2_rufus.m4a?v381", "M14_b3": "m14_b3_garrow.m4a?v381", "M14_a0": "m14_a0_ruphene_v2.m4a?v394", "M14_a1": "m14_a1_vesper.m4a?v381", "M14_a2": "m14_a2_rufus.m4a?v381", "M14_l0": "m14_l0_garrow.m4a?v381", "m14_garrow_bark1": "m14_garrow_bark1.m4a?v381", "m14_ruphene_bark1": "m14_ruphene_bark1_v2.m4a?v394", "tut_m15_roster": "tut_m15_roster.m4a?v381", "M15_b0": "m15_b0_emberquill.m4a?v381", "M15_b1": "m15_b1_rufus.m4a?v381", "M15_b2": "m15_b2_emberquill.m4a?v381", "M15_a0": "m15_a0_emberquill.m4a?v381", "M15_a1_rufus": "m15_a1_rufus.m4a?v381", "M15_a2": "m15_a2_emberquill.m4a?v381", "M15_l0": "m15_l0_emberquill.m4a?v381", "m15_tam_bark1": "m15_tam_bark1.m4a?v381", "m15_emberquill_bark1": "m15_emberquill_bark1.m4a?v381", "tut_m16_roster": "tut_m16_roster.m4a?v381", "M16_b0": "m16_b0_glade.m4a?v381", "M16_b1": "m16_b1_rufus.m4a?v381", "M16_b2": "m16_b2_glade.m4a?v381", "M16_b3": "m16_b3_ruphene_v2.m4a?v394", "M16_a0": "m16_a0_glade.m4a?v381", "M16_a1": "m16_a1_rufus.m4a?v381", "M16_a2": "m16_a2_glade.m4a?v381", "M16_a3": "m16_a3_vesper.m4a?v381", "M16_a4": "m16_a4_emberquill.m4a?v381", "M16_a5": "m16_a5_ruphene_v2.m4a?v394", "M16_a6": "m16_a6_rufus.m4a?v381", "M16_l0": "m16_l0_glade.m4a?v381", "m16_glade_bark1": "m16_glade_bark1.m4a?v381", "m16_glade_bark2": "m16_glade_bark2.m4a?v381"});   // v38.1 Act 2 VO (M16_a7 + Act 3 text-only)
  Object.assign(VO_LINE, {"M22_a0": "m22_a0_ruphene.m4a?v394", "M22_a2": "m22_a2_ruphene.m4a?v394", "M22_a3": "m22_a3_ruphene.m4a?v394", "M22_b2": "M22_b2.m4a?v3921", "M22_b4": "m22_b4_ruphene.m4a?v394", "m22_ruphene_bark1": "m22_ruphene_bark1_ruphene.m4a?v394", "M23_a1": "m23_a1_ruphene.m4a?v394", "M23_b0": "M23_b0.m4a?v3921", "M24_a0": "M24_a0.m4a?v3921", "M24_a1": "M24_a1.m4a?v3921", "M24_b1": "m24_b1_ruphene.m4a?v394", "M24_l0": "m24_l0_ruphene.m4a?v394"});
  Object.assign(VO_LINE, {"M06_w1": "M06_w1.m4a?v3924", "M06_w2": "M06_w2.m4a?v3924", "M06_w3": "M06_w3.m4a?v3924", "M06_w4": "M06_w4.m4a?v3924", "M06_w5": "M06_w5.m4a?v3924", "M06_w6": "M06_w6.m4a?v3924", "M06_w7": "M06_w7.m4a?v3924", "M06_w8": "M06_w8.m4a?v3924", "M06_w9": "M06_w9.m4a?v3924", "M06_w10": "M06_w10.m4a?v3924", "M06_a1": "M06_a1.m4a?v3924", "M15_t1": "M15_t1.m4a?v3924", "M15_t2": "M15_t2.m4a?v3924", "M15_t3": "M15_t3.m4a?v3924", "M15_t4": "M15_t4.m4a?v3924", "M15_t5": "M15_t5.m4a?v3924", "M15_t6": "M15_t6.m4a?v3924", "M15_t7": "M15_t7.m4a?v3924", "M15_t8": "M15_t8.m4a?v3924", "M15_t9": "M15_t9.m4a?v3924", "M15_t10": "M15_t10.m4a?v3924", "M15_a1": "M15_a1.m4a?v3924", "M19_n1": "M19_n1.m4a?v3924", "M19_n2": "M19_n2.m4a?v3924", "M19_n3": "M19_n3.m4a?v3924", "M19_n4": "M19_n4.m4a?v3924", "M19_n5": "M19_n5.m4a?v3924", "M19_n6": "M19_n6.m4a?v3924", "M19_e1": "M19_e1.m4a?v3924", "M19_e3": "M19_e3.m4a?v3924", "M19_e4": "M19_e4.m4a?v3924", "M24_a6b": "M24_a6b.m4a?v3924", "M25_h0": "M25_h0.m4a?v3924", "M25_h1": "M25_h1.m4a?v3924", "M25_hA": "M25_hA.m4a?v3924", "M25_hA2": "M25_hA2.m4a?v3924", "M25_hB2": "M25_hB2.m4a?v3924", "M25_hB3": "M25_hB3.m4a?v3924", "M25_hC": "M25_hC.m4a?v3924", "M25_hC2": "M25_hC2.m4a?v3924", "M25_hC3": "M25_hC3.m4a?v3924"});   // v39.24 Nov 16 hero / debrief VO (41 lines)   // v39.4 Ruphene RB3 Act 3 lines

  // ------------------------------------------------------------------ v39.13 ACT 3 v5 (Northcrag, Cut's FINAL v5 script + Nov 4 fixes)
  // Replaces the v38 skeleton (M17-M24). Old data is kept untouched in CH23/ST23 above and copied to S.LEGACY_ACT3 + docs/legacy_act3_v38.json.
  // TEXT-ONLY: new lines carry an explicit VO key; '' = silent. An old clip is reused only when its text is identical.
  {
    const A3V5 = {"M17": {"brief": "Act 3. Someone has walled off the mountain pass from Paradale. Break the gate and find out why.", "roster": ["Garrow", "Brutes on the gate, archers on the wall. Keep the shields up front."], "before": [["§", "THE NORTHCRAG GATE|Placeholder card (cutscene ch3_m17_gate). A raw timber wall across the mountain road, silver banners on top.", ""], ["Storyteller", "Act Three. Northcrag. The road from Paradale climbs into the snow, and this winter, someone has built a gate across it.", "M17_b0"], ["Rufus", "Cline taught me to ride on this road. He said if I fell off, the mountain would keep me.", "M17_b1"], ["Ruphene", "That's new. He never said anything about a gate. He never says anything anymore.", "M17_b2"], ["Garrow", "Silver banners on the wall, Majesty. Those are Cline's own men.", "M17_b3"], ["Rufus", "Then we knock. Loudly.", "M17_b4"]], "after": [["Emberquill", "That gate went up in a hurry. Green timber, still wet. Whoever built it was afraid of something.", "M17_a0"], ["Rufus", "Afraid of us?", "M17_a1"], ["Emberquill", "Or afraid for you. Let's find out which.", "M17_a2"]], "lose": [["Garrow", "Back from the wall! Regroup down the road!", "M17_l0"]], "barks": [["time:10", "Silver Knight", "m17_silver_bark1", "Turn back! The pass is closed by order of the Light Keeper!"], ["gate_hp<=50", "Rufus", "m17_rufus_bark1", "It's cracking! Keep at it!"]]}, "M18": {"brief": "Cline's soldiers are holding the pass against you. They don't look tainted. Push through.", "roster": ["Garrow", "They're good soldiers, lad. Shields in front, archers behind."], "before": [["Vesper", "No glow in their eyes, Majesty. These men aren't amulet-bound. They're just following orders.", "M18_b0"], ["Rufus", "Then go easy where you can. They're Cline's men.", "M18_b1"]], "after": [["Rufus", "They kept saying it isn't safe. Not \"go home.\" Not safe.", "M18_a0"], ["Garrow", "He's still in there somewhere, lad. Same as the others.", "M18_a1"]], "lose": [["Garrow", "Fall back to the gate!", "M18_l0"]], "barks": [["wave:1", "Silver Knight", "m18_silver_bark1", "Stay back! We are ordered to keep everyone out!"], ["wave:3", "Silver Knight", "m18_silver_bark2", "It's not safe!"], ["nexus_hp<=50:enemy", "Garrow", "m18_garrow_bark1", "Not safe for who?"]]}, "M19": {"brief": "A Silver Army outpost is under attack by the dead. Help them hold.", "roster": ["Garrow", "Survive. Your allies fight beside you. Don't let them fall."], "before": [["§", "COMMANDER BRANNOCK|Placeholder card (cutscene ch3_m19_commander). A silver outpost under siege by the dead.", ""], ["Brannock", "Paradale colours. Thank the mountain. You came.", "M19_b0"], ["Rufus", "Your men have been trying to kill us since the gate.", "M19_b1"], ["Brannock", "Keeping you out, Majesty. Orders. There's worse than us on this mountain.", "M19_b2"], ["Brannock", "Cline and I thought no one was coming. We haven't received a bird back since the shadow realm started attacking.", "M19_b3"], ["Vesper", "I sent birds every week. Every single week.", "M19_b4"]], "after": [["Rufus", "Where's Cline?", "M19_a0"], ["Brannock", "This means Cline is trapped in the furthest north fort.", "M19_a1"], ["Brannock", "The switchbacks are the only way up. They'll be crawling with them.", "M19_a2"], ["Ruphene", "Then we go up the switchbacks.", "M19_a3"]], "lose": [["Brannock", "Inside the walls! Everyone inside!", "M19_l0"]], "barks": [["wave:2", "Brannock", "m19_brannock_bark1", "Silver, with Paradale! Hold the wall!"], ["time:120", "Rufus", "m19_rufus_bark1", "Almost there! Hold!"]]}, "M20": {"brief": "Fight up the switchbacks with Commander Brannock. The dead hold every turn.", "roster": ["Garrow", "They hold the high ground. Archers and longbows to the front."], "before": [["Brannock", "Six turns to the top. They'll drop on us from every one.", "M20_b0"], ["Garrow", "Then we take them one at a time, lad.", "M20_b1"]], "after": [["Brannock", "The fort's just over the ridge. Majesty, what you see in there... he's still Cline. Remember that.", "M20_a0"], ["Rufus", "I know.", "M20_a1"]], "lose": [["Garrow", "Too steep! Back down the slope.", "M20_l0"]], "barks": [["wave:2", "Brannock", "m20_brannock_bark1", "Watch the upper turn!"], ["nexus_hp<=50:enemy", "Garrow", "m20_garrow_bark1", "Halfway! Keep climbing!"]]}, "M21": {"brief": "Cline is being turned by the crystal behind him. Beat him, then shatter the spire.", "roster": ["Garrow", "Everything you've got. Cline first, then the crystal."], "before": [["§", "THE LIGHT KEEPER|Placeholder card (cutscene ch3_m21_intro). Cline stands before a pulsing crystal spire, half his face gone grey.", ""], ["Rufus", "Cline... half his face...", "M21_b0"], ["Emberquill", "The crystal behind him. It's feeding on him. Look at it pulse.", "M21_b1"], ["Cline", "Rufus? No... RUN. It's using my hands, Rufus. RUN!", "M21_b2"], ["Rufus", "Cline, you held me on that horse when I was six. Hold on one more time.", "M21_b3"]], "after": [["§", "THE CURE|Placeholder card (cutscene ch3_m21_cure). The spire shatters. Emberquill opens the book from the library fire.", ""], ["Emberquill", "Hold him still. This book came out of the library fire for a reason.", "M21_a0"], ["Emberquill", "It was written to make the dead. Read backwards, it unmakes them. I hope.", "M21_a1"], ["Cline", "I held out as long as I could. I thought you had forgotten about me.", "M21_a2"], ["Rufus", "Never.", "M21_a3"], ["Rufus", "The amulet. What did the note say? The one that came with it.", "M21_a4"], ["Cline", "The amulet showed up with a note, all it said was \"this will help.\" In handwriting that almost looked like Rufus's, but his fat hands could never write that small. So I never wore it, it's been on my desk playing tricks on my mind ever since.", "M21_a5"], ["Cline", "But just having it near me... I wanted to join them. To march them to Paradale.", "M21_a6"], ["Ruphene", "Cline! What is this? What have you done?", "M21_a7"], ["Rufus", "(reading) A shadow-realm commander takes an army through the southern swamps. Hits Paradale from the south while Cline marches from the north.", "M21_a8"], ["Cline", "I thought it was a dream. I don't know what is real.", "M21_a9"], ["Ruphene", "We can fix this. I'm so sorry you had to go through all this alone, Cline.", "M21_a10"], ["Garrow", "Majesty, if that's real, Paradale's open from the south.", "M21_a11"], ["§", "THE SCREAM|Placeholder card (cutscene ch3_m21_scream). A scream from outside. Vesper’s birds scatter into the snow.", ""], ["Vesper", "Rufus, help! (distant, off-screen)", "M21_a12"], ["Rufus", "Vesper? VESPER!", "M21_a13"], ["Garrow", "She was right here. Her birds, her bag. She's gone, lad.", "M21_a14"], ["Storyteller", "And so the light came back to Northcrag. But someone had been listening all along. And by morning, the south was moving.", "M21_a15"]], "lose": [["Garrow", "Back! Back down the ridge!", "M21_l0"]], "barks": [["boss_hp<=75", "Cline", "m21_cline_bark1", "I can't stop it! It won't let me stop!"], ["boss_hp<=50", "Cline", "m21_cline_bark2", "Break it, Rufus! The crystal! Break it!"], ["boss_hp<=50", "Brannock", "m21_brannock_bark1", "The spire! Bring it down!"]]}};
    const old = {}; ['M17', 'M18', 'M19', 'M20', 'M21', 'M22', 'M23', 'M24'].forEach(k => { old[k] = JSON.parse(JSON.stringify(Object.assign({}, M[k], { stage: M[k].stage }))); });
    ['M17', 'M18', 'M19', 'M20', 'M21', 'M22', 'M23', 'M24'].forEach(k => { if (CH23[k]) old[k].roster = CH23[k].roster; });
    S.LEGACY_ACT3 = old;
    ['M17', 'M18', 'M19', 'M20', 'M21'].forEach(k => { const r = A3V5[k].roster; if (r && CH23[k]) CH23[k].roster = [r[0], 'tut_' + k.toLowerCase() + '_roster', r[1], false]; });   // text-only roster briefings
    const norm = t => String(t || '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u2014/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
    const voByText = {};   // identical old text -> its recorded clip key
    for (const [k, m] of Object.entries(old)) {
      [['before', '_b'], ['after', '_a'], ['lose', '_l']].forEach(([sec, p]) => (m[sec] || []).filter(l => l && l[1]).forEach((l, i) => { if (VO_LINE[k + p + i]) voByText[norm(l[1])] = k + p + i; }));
      ((m.stage && m.stage.events) || []).forEach(ev => (ev.lines || []).forEach(l => { if (l[1] && VO_LINE[l[1]]) voByText[norm(l[2])] = l[1]; }));
    }
    S.A3_REUSED_VO = [];
    const vo = (t, id) => { const k = voByText[norm(t)]; if (k) S.A3_REUSED_VO.push(id + '<-' + k); return k || ''; };
    const lines = L => L.map(([w, t, id]) => [w, t, w === '\u00A7' ? '' : vo(t, id)]);
    const bark = b => ({ on: b[0], once: true, lines: [[b[1], vo(b[3], b[2]) || null, b[3]]], gap: 0.4, pause: false });
    const SNOW = { bg: 'bg_northcrag_pass', lane: 'lane_snow_cobble', overlay: 'fx_ash' };
    const GATE = { enemy: { sprite: 'nexus_northcrag_gate', states: ['normal', 'damaged', 'broken'], defeat: { mode: 'transform', to: 'broken' } } };   // v39.21 the gate IS the nexus
    const KEEP = { enemy: { sprite: 'nexus_highwatch', states: ['normal'] } };
    const RUF = { id: 'rufus', sprite: 'npc_rufus_torch', at: 'ally_nexus', dx: 100, scale: 2 };
    const RUPH = { id: 'ruphene', sprite: 'npc_ruphene_cline_cloak', at: 'ally_nexus', dx: -100, scale: 2 };
    const stage = (k, o) => Object.assign({}, SNOW, o, { events: A3V5[k].barks.map(bark) });
    const defs = {
      M17: { name: 'The Northcrag Gate', type: 'BREACH', needs: 'M16', redCore: 0.85, stars: ['Win the mission', 'Break the gate before 3:00', 'Nexus never below 75%'],
        starFn: (s, R) => { s[1] = R.t <= 180; s[2] = R.minCoreFrac >= 0.75; },
        stage: stage('M17', { tint: { color: '#93c5fd', alpha: 0.14, blend: 'multiply' }, nexus: GATE, npcs: [RUPH, RUF],
          props: [{ id: 'banner1', sprite: 'prop_silver_banner', x: 0.1, y: 0.3, w: 50, states: ['silver', 'blue'], state: 'silver' }, { id: 'stumps', sprite: 'prop_pine_stumps', x: 0.9, y: 0.6, w: 60, states: ['normal'] }] }) },
      M18: { name: 'Stay Back', type: 'STANDARD', countLost: true, mercy: true, stars: ['Win the mission', 'Lose no more than 5 units', 'Nexus never below 50%'],   // v39.21 mercy knockouts
        starFn: (s, R) => { s[1] = (R.lostN || 0) <= 5; s[2] = R.minCoreFrac >= 0.5; },
        stage: stage('M18', { tint: { color: '#93c5fd', alpha: 0.18, blend: 'multiply' }, nexus: KEEP, npcs: [RUPH, RUF], props: [] }) },
      M19: { name: 'Not Alone', type: 'SURVIVE', leader: 'necro', enemyArmy: 'necro', brannock: true, allies: { every: 24, units: ['pawn', 'pawn', 'archer'], silver: true }, objectives: [{ k: 'survive', secs: 180, reinforce: [] }],
        stars: ['Survive 3:00', 'Brannock\u2019s squad survives', 'Nexus never below 50%'],
        starFn: (s, R) => { s[1] = !!(R.bran && !R.bran.dead); s[2] = R.minCoreFrac >= 0.5; },
        stage: stage('M19', { tint: { color: '#1e293b', alpha: 0.3, blend: 'multiply' }, npcs: [RUF, { id: 'brannock', sprite: 'army_cline_knight', at: 'ally_nexus', dx: -100, scale: 2 }], props: [] }) },
      M20: { name: 'The Switchbacks', type: 'STANDARD', leader: 'necro', enemyArmy: 'necro', brannock: true, redCore: 1.3, switchbacks: true, stars: ['Win the mission', 'Brannock survives', 'Win in under 4:00'],
        starFn: (s, R) => { s[1] = !!(R.bran && !R.bran.dead); s[2] = R.t < 240; },
        stage: stage('M20', { tint: { color: '#1e293b', alpha: 0.3, blend: 'multiply' }, npcs: [RUPH, RUF], props: [{ id: 'stumps', sprite: 'prop_pine_stumps', x: 0.12, y: 0.45, w: 60, states: ['normal'] }, { id: 'stumps2', sprite: 'prop_pine_stumps', x: 0.88, y: 0.7, w: 60, states: ['normal'] }] }) },
      M21: { name: 'BOSS: The Light Keeper', type: 'BOSS', final: true, reward: ['G5', 'X3'], unlock: ['region:northcrag'], leader: 'necro', enemyArmy: 'necro', brannock: true, redFloor: 0.05,
        boss: { hp: 1300, atk: 34, range: 170, interval: 1.15, speed: 24, y: 300, name: 'Cline' },
        objectives: [{ k: 'boss', name: 'Cline' }, { k: 'spire', hp: 900, name: 'Crystal Spire' }],
        stars: ['Win the mission', 'Destroy the spire before Cline falls', 'Nexus never below 50%'],
        starFn: (s, R) => { s[1] = !!R.spireFirst; s[2] = R.minCoreFrac >= 0.5; },
        stage: stage('M21', { bg: 'bg_act3_northcrag_keep', tint: { color: '#1e1b4b', alpha: 0.28, blend: 'multiply' }, nexus: GATE, npcs: [RUPH, RUF], props: [] }) }
    };
    for (const [k, o] of Object.entries(defs)) {
      const v = A3V5[k];
      M[k] = Object.assign(a3({ id: k }), o, { id: k, brief: v.brief, before: lines(v.before), after: lines(v.after), lose: lines(v.lose), rosterLine: v.roster, a3v: 5 });
    }
    delete M.M22; delete M.M23; delete M.M24;   // those IDs belong to Act 4 (Southmire) from v39.15
    REGIONS.northcrag.missions = ['M17', 'M18', 'M19', 'M20', 'M21']; REGIONS.northcrag.skeleton = false;
    BOSSES.M21 = { name: 'Cline', short: 'CLINE', art: 'cline_boss', portrait: 'cline', fort: 'the Light Keeper\u2019s tower' };   // PLACEHOLDER: half-lich Cline art
  }

  // ------------------------------------------------------------------ v39.15 ACT 4: Southmire (M22–M24). Rufus blue army (army swap is Reclamation + Act 5 only).
  // PENDING Nov 4 lines installed verbatim. Text-only dialogue; existing sprites as placeholders.
  {
    delete CH23.M22; delete CH23.M23; delete CH23.M24;   // no legacy Act 3 data in Act 4 slots
    const a4 = (o) => Object.assign({ region: 'southmire', act: 4, map: 'swamp', reward: ['G4', 'X2'], leader: 'necro',
      ai: { level: 'hard', strat: 'balanced', income: 1.1 }, gold: 280,
      stars: ['Win the mission', 'Nexus above 50%', 'Nexus never below 75%'], objectives: [{ k: 'nexus' }],
      before: [], after: [], lose: [] }, o);
    const L = (w, t, id) => [w, t, id || ''];   // v39.21 Nov 15 Act 4 VO when an id is passed
    const bark = (on, who, id, txt) => ({ on, once: true, lines: [[who, null, txt]], gap: 0.4, pause: false });
    const SWAMP = { bg: null, lane: null, overlay: 'fx_ash' };   // PLACEHOLDER: bg_southmire_* (Cut); uses arena_swamp map
    const defs = {
      M22: a4({ needs: 'M21', name: 'The Green Line Holds', type: 'STD + 2FAC',
        brief: 'Act 4. The necromancer army is creeping out of the southern swamp, and pirates are coming with it. Hold Eastmarch\'s southern fields. Two armies, two directions.',
        rosterLine: ['Felix', 'Two enemies. Archers on the swamp lane, shields for the landing.'],
        commander: 'Felix', playerArmy: 'green', blueLeader: 'felix', factionWaves: { alt: 'pirate', first: 50, every: 40, n: 5 },
        stars: ['Win the mission', 'Don\'t let a pirate wave reach your mines', 'Nexus never below 75%'],
        starFn: (s, R) => { s[1] = !(R.pirateMine); s[2] = R.minCoreFrac >= 0.75; },
        before: [
          ['\u00A7', 'ACT FOUR — SOUTHMIRE|Placeholder card (cutscene ch4_m22_intro). Reeds where Eastmarch meets the swamp. A rider on horseback.', ''],
          L('Storyteller', 'Act Four. Southmire. The scroll was right. Something was moving in the swamp.'),
          L('Rufus', 'Ride for Eastmarch and Westreach. Tell Felix and Glade: the south. Now.'),
          L('Messenger', 'King Felix! Rufus sent me on horseback, because the birds aren\'t reaching anyone anymore! The dead are marching on Paradale and he needs your bows!', 'M22_b2'),
          L('Felix', 'I burned these fields once. Nobody burns them again. Green Army, to the reeds!'),
          L('Felix', 'Pirates? In a swamp? Fine. Two armies, twice the arrows.')
        ],
        after: [
          L('Felix', 'Skeletons and pirates, marching together. Who pays a pirate to walk through a swamp?'),
          L('Felix', 'Send word to Rufus. The Green Army is coming south.')
        ],
        lose: [L('Felix', 'Back to the barley! Regroup!')],
        stage: Object.assign({}, SWAMP, { tint: { color: '#14532d', alpha: 0.22, blend: 'multiply' }, events: [
          bark('wave_faction:pirate:1', 'Pirate', 'm22_pirate_bark1', 'Plenty of grain up here, lads! Take the carts!'),
          bark('nexus_hp<=50:enemy', 'Felix', 'm22_felix_bark1', 'Flame arrows on the boats!')
        ]}) }),
      M23: a4({ needs: 'M22', name: 'The Yellow Line Holds', type: 'STD + 2FAC', talkAfterCine: true, playerArmy: 'yellow', blueLeader: 'glade',
        brief: 'The necromancers are pushing up the west bank, and outlaws are riding with them. Hold the Westreach road.',
        rosterLine: ['Glade', 'Two enemies. Guard the mines. Outlaws steal.'],
        commander: 'Glade', factionWaves: { alt: 'outlaw', first: 50, every: 40, n: 4 },
        stars: ['Win the mission', 'Lose no more than 1 miner', 'Nexus never below 75%'],
        starFn: (s, R) => { s[1] = (R.minerLost || 0) <= 1; s[2] = R.minCoreFrac >= 0.75; },
        before: [
          ['\u00A7', 'THE YELLOW LINE|Placeholder card (cutscene ch4_m23_intro). West bank of the swamp. A messenger on horseback finds Glade.', ''],
          L('Messenger', 'Master Glade! The king needs you in the south, now! His words were "Tell the old goat to bring his shield wall."', 'M23_b0'),
          L('Glade', 'I told him the Yellow Army marches with him. All of us. Shields up, lads.'),
          L('Glade', 'Outlaws, with the dead. Somebody bought them. Mark it down.')
        ],
        after: [
          L('Glade', 'I wore a gift once that made me burn my own library. These outlaws wear no gifts. They were paid.'),
          L('Glade', 'To Rufus. The Yellow Army rides south.')
        ],
        lose: [L('Glade', 'Back to the road! Hold the bridge!')],
        stage: Object.assign({}, SWAMP, { tint: { color: '#713f12', alpha: 0.2, blend: 'multiply' }, events: [
          bark('wave_faction:outlaw:1', 'Outlaw', 'm23_outlaw_bark1', 'Grab the gold and run, the dead can hold the line!'),
          bark('nexus_hp<=50:enemy', 'Glade', 'm23_glade_bark1', 'Read this!')
        ]}) }),
      M24: a4({ needs: 'M23', name: 'BOSS: Where the March Ended', type: 'BOSS', final: true, reward: ['G5', 'X3'], unlock: ['region:southmire'], noNexusWin: true,
        brief: 'General Drevlar holds the heart of Southmire with the dead, the pirates and the outlaws. Hold until Felix and Glade arrive, then break him. Destroy every bone totem.',
        rosterLine: ['Garrow', 'Everything you\'ve got, lad. Felix and Glade will come. Hold till they do.'],
        redFloor: 0.05, commander: 'Rufus',
        factionWaves: { alt: 'pirate', first: 55, every: 35, n: 3, also: 'outlaw' },
        kingAllies: [
          { id: 'felix', on: 'time:30|nexus_hp<=80:ally', army: 'green', side: 1, hero: 'FELIX', units: ['pawn', 'pawn', 'pawn', 'archer', 'archer', 'brute'] },
          { id: 'glade', on: 'boss_hp<=66', army: 'yellow', side: -1, hero: 'GLADE', units: ['pawn', 'pawn', 'brute', 'brute', 'wizard'] }
        ],
        boss: { hp: 1400, atk: 36, range: 170, interval: 1.1, speed: 22, y: 300, name: 'Drevlar' },
        objectives: [{ k: 'boss', name: 'Drevlar' }, { k: 'totem', hp: 550, n: 3, name: 'Bone Totems' }],
        stars: ['Win the mission', 'Rufus\'s nexus never below 50%', 'Felix and Glade both survive'],
        starFn: (s, R) => { s[1] = R.minCoreFrac >= 0.5; s[2] = !!(R.kings && R.kings.felix && !R.kings.felix.dead && R.kings.glade && !R.kings.glade.dead); },
        before: [
          ['\u00A7', 'WHERE THE MARCH ENDED|Placeholder card (cutscene ch4_m24_intro). Fog, sunken stones, rotting Lantern-Pact banners in the mud.', ''],
          L('Garrow', 'This is it, Majesty. The heart of the swamp. Old banners in the mud.'),
          L('Rufus', 'Felix and Glade are on their way. Until then, it\'s us.'),
          L('Drevlar', 'The little king of Paradale. Come to the mud, like the last ones. The March ended here. So will you.')
        ],
        after: [
          ['\u00A7', 'THE UNMASK|Placeholder card (cutscene ch4_m24_unmask). Drevlar falls. The totems crumble. He remembers.', ''],
          L('Drevlar', 'I was told your realm poisoned my king. I came to see it for myself, but you\'re not fighting for power, you\'re fighting for each other. Please help me save my King.', 'M24_a0'),
          L('Drevlar', 'Eleven hundred years ago someone I loved gave me a gift. It made me feel unstoppable, and it made everything I loved look like the reason I was hurting. So I destroyed it all: my brothers in arms, my kingdom, the whole realm of light. That\'s how the 1000 Year March began. For the last hundred years I\'ve stood beside the Skeleton King, and all he wants is to give the dead their rest. Someone poisoned him again, and I mean to find out who.', 'M24_a1'),
          L('Drevlar', 'How poetic that I would be freed in the very spot the 1000-year march ended, 100 years ago.'),
          L('Rufus', 'Where is Vesper!'),
          L('Drevlar', 'Vesper who?'),
          L('Rufus', 'Don\'t play dumb with me. You took my most precious advisor.'),
          L('Drevlar', 'I did no such thing. I have my full memory. I remember everything the crystal made me do, but capturing a noble was not one of them.'),
          L('Drevlar', 'They don\'t feel like a curse. They make you feel awesome, stronger than you\'ve ever been, and they make everyone you love look like the source of your pain. Who would fight something that makes them feel like that? No one. By the time anyone sees it, you\'ve already turned on them.', 'M24_a6b'),
          ['\u00A7', 'SMOKE OVER PARADALE|Placeholder card (cutscene ch4_m24_paradale). Far to the north, smoke rises.', ''],
          L('Storyteller', 'Far to the north, smoke rose over Paradale.'),
          L('Rufus', 'Oh no. Cline didn\'t? He was better… He\'s my best friend. My brother-in-law. No, he\'d never. Wait… did someone get to Ruphene?')
        ],
        lose: [L('Rufus', 'Fall back to the reeds! Wait for Felix and Glade!')],
        stage: Object.assign({}, SWAMP, { tint: { color: '#1e1b4b', alpha: 0.32, blend: 'multiply' }, events: [
          bark('ally_arrive:felix', 'Felix', 'm24_felix_bark1', 'Green Army\'s here, Rufus! Did you miss me?'),
          bark('boss_hp<=66', 'Drevlar', 'm24_drevlar_bark1', 'Pirates! To the bank!'),
          bark('ally_arrive:glade', 'Glade', 'm24_glade_bark1', 'Yellow Army! The three of us, like old times.'),
          bark('boss_hp<=33', 'Drevlar', 'm24_drevlar_bark2', 'Outlaws! Earn your coin!'),
          bark('boss_hp<=15', 'Drevlar', 'm24_drevlar_bark3', 'You can\'t kill what\'s already dead!'),
          { on: 'boss_hp<=0', once: true, then: { spawn: { id: 'drevlar_kneel', sprite: 'npc_drevlar', anim: 'kneel', at: 'boss', scale: 1.2 } } },   // v39.21 Nov 15 kneel #1
          { on: 'win', once: true, then: { spawn: { id: 'drevlar_kneel', sprite: 'npc_drevlar', anim: 'kneel', at: 'boss', scale: 1.2 } } }
        ]}) })
    };
    for (const [k, o] of Object.entries(defs)) { o.id = k; M[k] = o; }
    REGIONS.southmire.missions = ['M22', 'M23', 'M24']; REGIONS.southmire.soon = false; REGIONS.southmire.count = 3; REGIONS.southmire.act = 4;
    REGIONS.southmire.cards = [['map:swamp', '\u{1F480}', 'Southmire swamp']];
    BOSSES.M24 = { name: 'Drevlar', short: 'DREVLAR', art: 'drevlar_boss', portrait: 'mystery', fort: 'the swamp heart' };   // PLACEHOLDER: Drevlar boss art (no amulet) — reuse nexus_drevlar until Cut delivers
    Object.assign(PORTRAIT, { Drevlar: 'mystery', Pirate: 'mystery', Outlaw: 'mystery', Brannock: 'cline', Narrator: 'storyteller', Messenger: 'mystery', 'Silver Knight': 'mystery' });
    // Roster briefings (text-only) for Act 4
    for (const k of ['M22', 'M23', 'M24']) {
      const r = M[k] && M[k].rosterLine; if (!r) continue;
      CH23[k] = CH23[k] || {};
      CH23[k].roster = [r[0], 'tut_' + k.toLowerCase() + '_roster', r[1], false];
    }
  }

  // ------------------------------------------------------------------ v39.17 ACT 5 FINALE: M25 "March of Doom" (one continuous battle, 3 stages).
  // Player = Drevlar's dead (blue side, skeleton art, necro ARMY_TUNE via armyAs); Rufus/Felix/Glade (+Cline in C) reinforce.
  // Stage A/B: break the necro totems. Stage C: Doom (3-bar boss) -> his crown erupts into a spire with Vesper caged ->
  // break the cage (free her) -> she transforms -> HP thresholds: absorbs a remnant + tries to re-turn an ally (bond holds) -> escapes as birds = win.
  // Text-only. PLACEHOLDERS: Doom = nexus_doom art (ruby crystal bird crown pending), Vesper boss = nexus_vexis art, cage = crystal spire draw, stage maps = tints.
  // Post-credits epilogue (ch5_post_credits) deliberately NOT included.
  {
    const L = (w, t) => [w, t, ''];
    const bark = (on, who, txt) => ({ on, once: true, lines: [[who, null, txt]], gap: 0.4, pause: false });
    M.M25 = { id: 'M25', region: 'southmire', act: 5, needs: 'M24', map: 'farmland', name: 'FINALE: March of Doom', type: 'FINALE', final: true, reward: ['G5', 'X3'], talkAfterCine: true,
      brief: 'Act 5. One battle, no rest. Drevlar\'s dead lead the charge; the kings fight at your back. Break each necro totem and push north to Paradale.',
      rosterLine: ['Garrow', 'Everything, lad. Every army we\'ve got. No breaks.'],
      leader: 'necro', blueLeader: 'drevlar', playerNecro: true, armyAs: { blue: 'necro' }, noNexusWin: true, redFloor: 0.05, commander: 'Drevlar', gold: 320,
      ai: { level: 'hard', strat: 'balanced', income: 1.1 }, finale: true,
      kingAllies: [
        { id: 'rufus', on: 'time:4', hero: 'RUFUS', units: ['pawn', 'archer'] },
        { id: 'felix', on: 'time:20', hero: 'FELIX', units: ['pawn', 'pawn', 'archer', 'archer'] }
      ],
      objectives: [{ k: 'finale', name: 'March of Doom' }],
      stars: ['Win the mission', 'Nexus never below 50%', 'Every king survives'],
      starFn: (s, R) => { s[1] = R.minCoreFrac >= 0.5; s[2] = !!R.kings && Object.values(R.kings).every(u => u && !u.dead); },
      before: [
        ['\u00A7', 'ACT FIVE — MARCH OF DOOM|Placeholder card (cutscene ch5_m25_intro). The swamp edge, seconds after Drevlar\'s fall. Smoke on the northern horizon.', ''],
        L('Glade', 'They didn\'t come through the only pass, Rufus, they came under it. Remember the ancient tunnel system?'),
        L('Rufus', 'But those paths are too tight for an army to fit through. And Tobb has the only key to the tunnels.'),
        L('Felix', 'Then don\'t think. Ride.'),
        L('Drevlar', 'Eleven hundred years ago a gift turned me, and my fall lit the March. A thousand years Doom bled for my mistake. He is no more the master of that army than I was of mine. Something wears him, the way the amulet wore me.'),
        L('Drevlar', 'He was my king before he was anyone\'s puppet. I started the March. I will end it. I will free him from the evil that holds him. My dead will lead the charge. Kings, follow behind us!'),
        L('Rufus', 'Then lead, North Guardian. Paradale marches at your back.'),
        L('Storyteller', 'They never made it out of the swamp.')
      ],
      after: [
        ['\u00A7', 'THE BIRDS|Placeholder card. She bursts into a storm of black birds that scream past Rufus and vanish into the smoke. One black feather drifts down where she stood.', ''],
        L('Doom', 'The master… I never saw a face. Only a gift.'),
        L('Drevlar', 'My king. Eleven hundred years. Forgive me.'),
        L('Doom', 'Forgive? Guardian, you brought me back. Now help me give my lost souls the rest they deserve.'),
        L('Rufus', 'How could I have been so naive. She played me like a fiddle. We can\'t let a darkness like that infect anyone else. We have to find her, wherever she goes.'),
        L('Storyteller', 'And so the March of Doom ended where it began, under the lanterns of Paradale. But somewhere, someone was already planning the next one.')
      ],
      lose: [L('Rufus', 'Hold the line! We go again!')],
      stage: { bg: null, lane: null, overlay: 'fx_ash', tint: { color: '#14532d', alpha: 0.28, blend: 'multiply' }, events: [
      ] } };
    M.M25.events = null;
    BOSSES.M25 = { name: 'Doom', short: 'DOOM', art: 'doom_boss', portrait: 'mystery', fort: 'the fallen festival' };   // PLACEHOLDER: Doom sprite with ruby crystal bird crown (Cut)
    REGIONS.southmire.missions = ['M22', 'M23', 'M24', 'M25']; REGIONS.southmire.count = 4;
    const FB = { A: { bg: 'bg_m04_farmland_ashmorning', tint: { color: '#14532d', alpha: 0.22, blend: 'multiply' }, name: 'EASTMARCH' }, B: { bg: 'bg_m14_canals', tint: { color: '#713f12', alpha: 0.22, blend: 'multiply' }, name: 'WESTREACH' }, C: { bg: 'bg_p0_festival', tint: { color: '#1e1b4b', alpha: 0.32, blend: 'multiply' }, name: 'PARADALE' } };
    M.M25.stage.bg = FB.A.bg;
    const say = (who, txt) => { const ST = S.R && S.R.stage; if (!ST) return;   // v39.18: at most one taunt waits; a newer one replaces a stale one
      if (ST.queue) ST.queue = ST.queue.filter(e => !e.fin); stFire(ST, { lines: [[who, null, txt]], gap: 0.4, priority: 1, fin: true }); };
    const tintTo = t => { const ST = S.R && S.R.stage; if (!ST || !ST.tint) return; ST.tintFrom = Object.assign({}, ST.tint); ST.tintTo = t; ST.tintK = 0; };
    const FIN_BAND = { A: { redY: 1480, totY: 1620, name: 'EASTMARCH' }, B: { redY: 780, totY: 920, name: 'WESTREACH' }, C: { redY: 90, totY: 280, name: 'PARADALE' } };   // v39.23 climb north
    const totems = (n, hp, atY) => { const h = Math.round(hp * (BOSS_DIFF[SAVE.diff] || 1)), y = atY != null ? atY : ((FIN_BAND[(S.R && S.R.fin && S.R.fin.stage) || 'A'] || FIN_BAND.A).totY); const out = [];
      for (let i = 0; i < n; i++) { const u = storyUnit({ type: 'totem', team: 'red', x: LANE_X + (i - (n - 1) / 2) * 80, y: y + (i % 2) * 30, hp: h, speed: 0, radius: 20, label: 'Necro Totem ' + (i + 1) }); u.noHeal = true; out.push(u); }
      return out; };
    const startMarch = (stg) => {
      const R = S.R, F = R.fin, band = FIN_BAND[stg], cr = state.cores.red;
      F.march = { from: cr.y, to: band.redY, k: 0, dur: 3.6, stg: stg };
      toast('THE MARCH MOVES NORTH — ' + band.name + '!', '#fde68a');
    };
    const tickMarch = (dt) => {
      const R = S.R, F = R && R.fin, M = F && F.march; if (!M) return;
      M.k = Math.min(1, M.k + dt / M.dur);
      const e = 1 - Math.pow(1 - M.k, 2);
      state.cores.red.y = M.from + (M.to - M.from) * e;
      const wantCam = state.cores.red.y - 80;
      if (state.cameraY > wantCam) state.targetCameraY = state.cameraY = state.cameraY + (wantCam - state.cameraY) * Math.min(1, dt * 1.6);
      if (M.k >= 1) { state.cores.red.y = M.to; F.march = null; if (F.needSurge === 'march') { F.needSurge = null; S.resetSurge('march'); } }
    };
    S.resetSurge = function (why) {
      const R = S.R, F = R && R.fin; if (!F || F.surging) return;
      F.surging = true; F.surgeBackupT = 2.3; F.surges = (F.surges || 0) + 1;
      toast('RESET SURGE! THE DEAD POUR IN!', '#f87171');
      const cr = state.cores.red, types = ['pawn','pawn','pawn','pawn','archer','archer','brute','brute','wizard','pawn','archer','brute'];
      types.forEach((tp, i) => {
        const st0 = Object.assign({}, UNIT_STATS[tp] || UNIT_STATS.pawn, { type: tp, team: 'red', lane: i % 3 === 0 ? 'L' : i % 3 === 1 ? 'C' : 'R', x: LANE_X + (i % 3 - 1) * 36, y: cr.y + 80 + (i % 4) * 16 });
        const u = new Unit(st0); u.surge = true; state.units.push(u);
      });
    };
    S.surgeBackup = function () {
      const R = S.R, F = R && R.fin; if (!F) return;
      F.surging = false; toast("THE KINGS' ARMIES ANSWER!", '#4ade80');
      const waves = [
        { army: 'green', side: 1, units: ['pawn','pawn','archer','brute'] },
        { army: 'yellow', side: -1, units: ['pawn','pawn','brute','wizard'] },
        { army: 'blue', side: 0, units: ['pawn','archer','pawn'] }
      ];
      if ((R.kings || {}).cline) waves.push({ army: 'blue', side: 0, units: ['pawn','brute'], silver: true });
      waves.forEach(w => {
        const x0 = w.side === 0 ? LANE_X : (S.flankX ? S.flankX(w.side) : LANE_X + w.side * 90);
        const y0 = Math.min(state.cores.blue.y - 80, (state.cores.red.y || 1480) + 260);   // v39.23 pour in just behind the front, not off-map at the south core
        w.units.forEach((tp, i) => {
          const st0 = Object.assign({}, UNIT_STATS[tp] || UNIT_STATS.pawn, { type: tp, team: 'blue', lane: i % 2 ? 'L' : 'R', x: x0 + (i % 2 ? -16 : 16), y: y0 - i * 18 });
          const u = new Unit(st0); u.kingAlly = true; u.allyArmy = w.army; if (w.silver) u.silverArmy = true; state.units.push(u);
        });
      });
    };
    const midDialogue = (lines) => { const F = S.R.fin; F.talk = true; state.paused = true; Promise.resolve(S.dialogue(lines, 'M25_m')).then(() => { state.paused = false; F.talk = false; }); };
    const ally = (id, hero, x) => { const R = S.R, cb = state.cores.blue; R.kings = R.kings || {}; const st = Object.assign({}, UNIT_STATS.brute, { type: 'brute', team: 'blue', lane: 'C', x: LANE_X + x, y: cb.y - 100 });
      const u = new Unit(st); u.maxHp = u.hp = Math.round(u.maxHp * 2.8); u.atk = Math.round(u.atk * 1.4); u.hero3 = hero; u.kingAlly = true; state.units.push(u); R.kings[id] = u; toast(hero + ' ARRIVES!', '#4ade80'); };
    const enterStage = (stg, resumed) => { const R = S.R, F = R.fin || (R.fin = { stage: stg, t: 0 }); S.ckpt = { id: 'M25', stage: stg };   // v39.18 checkpoint: a loss retries this stage
      S.m.stage.bg = FB[stg].bg; if (resumed) { const ST = R.stage; if (ST && ST.tint) Object.assign(ST.tint, FB[stg].tint); } else tintTo(FB[stg].tint);
      const band = FIN_BAND[stg];
      if (resumed || stg === 'A') { state.cores.red.y = band.redY; toast((resumed ? 'CHECKPOINT · ' : '') + 'STAGE ' + stg + ': ' + FB[stg].name, '#fde68a'); }
      else { startMarch(stg); F.needSurge = 'march'; toast('STAGE ' + stg + ': ' + FB[stg].name, '#fde68a'); }
      if (stg !== 'A' && !(R.kings || {}).glade) ally('glade', 'GLADE', -40);
      if (resumed && !(R.kings || {}).felix) ally('felix', 'FELIX', 30);
      if (resumed && stg === 'C' && !(R.kings || {}).cline) { ally('cline', 'CLINE', 60); ['pawn', 'pawn', 'brute', 'archer'].forEach(t => state.spawnQ.blue.push(t)); }   // v39.19 Cline already cleared on a resumed C
      if (stg !== 'A' || resumed) S.m25Hero(stg, resumed);   // v39.20
      if (stg === 'C') spawnBoss({ hp: 1500, atk: 38, range: 170, interval: 1.1, speed: 22, y: 300, name: 'Doom' }); };
    S.finaleTick = function (dt) {
      const R = S.R, m = S.m; if (!R || !m.finale) return; const F = R.fin = R.fin || { stage: 'A', t: 0, th: [] }; F.t += dt;
      if (!F.init) { F.init = 1; const ck = S.ckpt && S.ckpt.id === 'M25' ? S.ckpt.stage : 'A'; if (ck !== 'A') { F.stage = ck; enterStage(ck, true); } else { S.ckpt = { id: 'M25', stage: 'A' }; S.m.stage.bg = FB.A.bg; state.cores.red.y = FIN_BAND.A.redY; ['bg_m04_farmland_ashmorning','bg_m14_canals','bg_p0_festival'].forEach(n => stImg('bg', n)); S.m25Hero('start'); } }
      if (F.stage === 'A' && !F.hA && F.t > 20 && !F.talk) { F.hA = 1; if (!(state.heroForce && state.heroForce.blue === 'nettle')) S.m25Hero('A'); }
      if (F.talk) return;
      tickMarch(dt);
      if (F.surgeBackupT) { F.surgeBackupT -= dt; if (F.surgeBackupT <= 0) { F.surgeBackupT = 0; S.surgeBackup(); } }
      if (!F.tot && F.stage !== 'C' && !F.march) { F.tot = totems(F.stage === 'A' ? 2 : 3, F.stage === 'A' ? 450 : 520, FIN_BAND[F.stage].totY); }
      if (F.clineT && (F.clineT -= dt) <= 0) { F.clineT = 0; say('Rufus', 'Cline… I knew it.'); ally('cline', 'CLINE', 60); ['pawn', 'pawn', 'brute', 'archer'].forEach(t => state.spawnQ.blue.push(t)); setTimeout(() => say('Cline', 'Northcrag answers, Rufus! Silver Army, CHARGE!'), 3500); }
      if ((F.stage === 'A' || F.stage === 'B') && F.tot) {
        if (F.stage === 'A' && !F.aSaid && F.t > 2) { F.aSaid = 1; say('Felix', 'Those are my farmers. Their eyes… Don\'t kill them, break the totem!'); }   // v39.18+: stage-A only (not on a resumed checkpoint)
        if (F.stage === 'B' && !F.bSaid && F.t > 2) { F.bSaid = 1; say('Glade', 'My own lads, in yellow and white. Hold, I\'m coming for you.'); }
        const left = F.tot.filter(u => !u.dead && u.hp > 0);
        if (!F.half && left.length <= Math.floor(F.tot.length / 2)) { F.half = 1; say('Doom', F.stage === 'A' ? 'The light realm. One whisper and you turn on each other.' : 'Kings who burn their own fields and their own books. So easy.'); if (!F.surging) S.resetSurge('half'); }
        if (!left.length) { createSparks(LANE_X, state.cores.red.y + 150, '#a3e635', 30); state.shake = 0.5;
          say('Rufus', F.stage === 'A' ? 'Totem\'s down! Forward, keep moving!' : 'One more! Paradale\'s next!');
          F.stage = F.stage === 'A' ? 'B' : 'C'; F.tot = null; F.half = 0; F.t = 0; enterStage(F.stage, false);
          const cr0 = state.cores.red; cr0.hp = Math.max(cr0.hp, cr0.maxHp * 0.6);   // v39.18: enemy nexus tops up to 60%, never a full refill
                  }
        return;
      }
      if (F.stage === 'C') {   // Doom, 3 bars
        const fr = S.bossFrac();
        if (!F.d1 && fr <= 0.75) { F.d1 = 1; say('Doom', 'Look at you. Three kings, three gifts, three fools. The light realm was so easy to turn.'); if (!F.surging) S.resetSurge('bar'); }
        if (!F.d2 && fr <= 0.5) { F.d2 = 1; say('Doom', 'I knew Cline would never fully turn. He and Drevlar were mere distractions while I overtook your capital.'); F.clineT = 6; }
        if (!F.d3 && fr <= 0.25) { F.d3 = 1; say('Doom', 'You fools, I am just a pawn. Even if you beat me you will have stopped nothing. I\'m a puppet. The shadow realm is but one of many tools in the master\'s hands.'); }
        if (R.boss && R.boss.dead) { F.stage = 'cage'; const cr = state.cores.red;
          createSparks(R.boss.x, R.boss.y, '#e11d48', 40); state.shake = 0.8; toast('THE CROWN ERUPTS INTO A SPIRE!', '#fda4af');
          F.cage = storyUnit({ type: 'spire', team: 'red', x: LANE_X, y: cr.y + 130, hp: Math.round(700 * (BOSS_DIFF[SAVE.diff] || 1)), speed: 0, radius: 24, label: 'Vesper\'s Cage' });
          midDialogue([['\u00A7', 'THE SPIRE|Placeholder card. Doom\'s crown explodes and a ruby crystal spire tears up out of the festival grounds. Someone is caged inside.', ''],
            L('Vesper', 'Rufus! Please, get me out of here! It\'s taking me!')]); }
        return;
      }
      if (F.stage === 'cage') {
        if (F.cage.dead || F.cage.hp <= 0) { F.stage = 'vesper'; const cr = state.cores.red;
          midDialogue([L('Vesper', 'What fools, now I have you right where I want you. Every amulet you broke, I kept. Every bit of their power is mine now. And you brought every one of them right to me. Felix, Glade, Cline, you were mine once. One more push and you will all be mine. Drevlar too. And even you, Rufus.'),
            ['\u00A7', 'THE TRANSFORMATION|Placeholder card. The broken amulets\' light pours into her. She rises over the ruined festival, changed.', '']]);
          const hp = Math.round(1800 * (BOSS_DIFF[SAVE.diff] || 1));
          const v = new Unit({ type: 'wizard', team: 'red', lane: 'C', x: LANE_X, y: cr.y + 120, hp, atk: 40, range: 160, interval: 1.2, speed: 16, radius: 22, resist: { ranged: 0.25, magic: 0.25 } });
          v.boss = true; v.bossArt = 'nexus_vexis'; v.vesper = true; v.label = 'Vesper'; state.units.push(v); F.v = v; }   // PLACEHOLDER: Vesper transformed art
        return;
      }
      if (F.stage === 'vesper') {
        const v = F.v, fr = v.dead ? 0 : v.hp / v.maxHp;
        [0.75, 0.5, 0.25].forEach((th, i) => { if (F.th[i] || fr > th) return; F.th[i] = 1;
          v.hp = Math.min(v.maxHp, v.hp + v.maxHp * 0.08); createSparks(v.x, v.y, '#a855f7', 26); toast('SHE ABSORBS AN AMULET REMNANT!', '#d8b4fe');
          const ks = Object.entries(R.kings || {}).filter(([k, u]) => u && !u.dead); const pick = ks[Math.floor(Math.random() * ks.length)];
          if (pick) { const [k, u] = pick; u.stunT = Math.max(u.stunT || 0, 1.6); addFloatingText(u.x, u.y - 30, 'THE BOND HOLDS', '#93c5fd', 13, true);
            setTimeout(() => toast('SHE REACHES FOR ' + k.toUpperCase() + '… THE BOND HOLDS!', '#93c5fd'), 600); } });
        if (fr <= 0.1) { F.stage = 'done'; createSparks(v.x, v.y, '#0f172a', 50); createSparks(v.x, v.y, '#a855f7', 30); v.dead = true; v.hp = 0; state.shake = 0.7;
          toast('SHE ESCAPES AS A STORM OF BIRDS!', '#e9d5ff'); setTimeout(() => { F.done = true; }, 1800); }
      }
    };
  }

  fetch('assets/vo/index.json').then(r => r.json()).then(j => VO = j).catch(() => {});
  S.voMuted = () => localStorage.getItem('rb.voMute') === '1';
  S.setVoMute = m => { localStorage.setItem('rb.voMute', m ? '1' : '0'); if (m) S.voStop(0); };
  S.pauseVo = p => { const c = VOQ.cur; if (!c || !c.a) return; if (p) c.a.pause(); else if (!S.voMuted() && !c.a.ended) c.a.play().catch(() => {}); };
  function playVo(key, prio, onend) {
    const fx = VO_LINE[key];   // v34.9: Cut's recorded lines (lineId files) override old Piper VO
    if (S.voMuted() || (!fx && (!VO || !VO[key]))) return null;
    return voSay(fx || key + '.m4a?' + VO[key].h, prio || 3, onend);
  }
  const portraitHtml = (who, size) => { const p = who === 'Felix' ? felixPortrait() : who === 'Glade' ? gladePortrait() : PORTRAIT[who];
    return p ? `<img src="assets/portraits/${p}.webp" alt="${esc(who)}" style="width:${size}px;height:${size}px" class="rounded-2xl bg-gradient-to-b from-sky-700 to-slate-900 border-[3px] border-amber-300 shadow-xl object-contain">`
             : `<div style="width:${size}px;height:${size}px" class="rounded-2xl bg-slate-800 border-[3px] border-amber-300 shadow-xl flex items-center justify-center text-4xl">\u{1F4DC}</div>`; };
  // full-screen dialogue: tap to advance, Skip, mute toggle. prefix = mission id + '_b' / '_a'
  S.dialogue = function (lines, prefix) {
    felixAfter = prefix === 'M07_a'; gladeAfter = prefix === 'M16_a';   // redemption point: M07 after-dialogue ("Rufus… I wrote it") / apology cutscene
    lines = (lines || []).filter(l => l && l[1]);
    if (!lines.length) return Promise.resolve();
    let el = $('rb-dialogue');
    if (!el) { el = document.createElement('div'); el.id = 'rb-dialogue'; el.className = 'fixed inset-0 z-[80] flex flex-col justify-end'; document.body.appendChild(el); }
    el.classList.remove('hidden');
    return new Promise(done => {
      let i = 0, t = null;
      const finish = () => { clearTimeout(t); stPose(null); S.voStop(3); el.classList.add('hidden'); el.innerHTML = ''; done(); };
      const show = () => {
        clearTimeout(t);
        if (i >= lines.length) return finish();
        const [w0, txt] = lines[i], card = w0 === '\u00A7', who = card ? 'Narrator' : (w0 || 'Narrator'), left = !!LEFT[who] || who === 'Narrator', muted = S.voMuted();
        const clean = String(txt); stPose(who);
        if (card) { const [ct, cd] = clean.split('|');   // v39.13 text/still placeholder card for an unmade cutscene
          el.innerHTML = `<div class="absolute inset-0 bg-black/80"></div><div class="relative m-auto max-w-sm px-6 text-center" style="animation:rbpop .25s ease-out"><div class="text-amber-300 text-2xl font-black tracking-widest">${esc(ct)}</div><div class="mt-3 text-slate-200 text-sm italic">${esc(cd || '')}</div><div class="mt-6 text-[11px] text-slate-400 font-black">${i + 1}/${lines.length} \u00B7 tap \u25B6</div></div><style>@keyframes rbpop{from{transform:translateY(14px) scale(.96);opacity:.3}to{transform:none;opacity:1}}</style>`;
          el.style.justifyContent = 'center'; const nx = () => { i++; el.style.justifyContent = ''; show(); }; t = setTimeout(nx, 4200); el.onclick = () => nx(); return; }
        el.innerHTML = `<div class="absolute inset-0 bg-black/55"></div>
          <div class="absolute right-3 flex gap-2 z-10" style="top:calc(var(--sat, 0px) + 12px)">
            <button data-d="mute" class="px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-500 text-lg" aria-label="Toggle voices">${muted ? '\u{1F507}' : '\u{1F50A}'}</button>
            <button data-d="skip" class="px-3 py-2 rounded-xl bg-slate-800/90 border border-slate-500 text-xs font-black text-slate-100 uppercase">Skip \u23ED</button></div>
          <div class="relative w-full max-w-md mx-auto px-3 flex ${left ? 'flex-row' : 'flex-row-reverse'} items-end gap-2" style="padding-bottom:calc(var(--sab, 0px) + 2rem);animation:rbpop .18s ease-out">
            <div class="shrink-0 flex flex-col items-center">${portraitHtml(who, 96)}<div class="mt-1 px-2 rounded-md bg-amber-400 text-slate-950 text-[11px] font-black uppercase">${esc(who === 'Narrator' ? 'Narrator' : who)}</div></div>
            <div class="relative flex-1 mb-6 bg-white text-slate-900 rounded-2xl px-3 py-3 shadow-2xl border-[3px] border-slate-900 text-[15px] font-bold leading-snug">
              <div class="absolute bottom-3 ${left ? '-left-3' : '-right-3'} w-0 h-0" style="border-top:10px solid transparent;border-bottom:10px solid transparent;${left ? 'border-right:12px solid #0f172a' : 'border-left:12px solid #0f172a'}"></div>
              ${who === 'Narrator' ? `<i>${esc(clean)}</i>` : esc(clean).replace(/\*([^*]+)\*/g, '<b><i>$1</i></b>').replace(/\(([^)]*)\)/g, '<span class="block text-[11px] text-slate-500 italic font-semibold">($1)</span>')}
              <div class="text-right text-[10px] text-slate-500 font-black mt-1">${i + 1}/${lines.length} \u00B7 tap \u25B6</div></div></div>
          <style>@keyframes rbpop{from{transform:translateY(14px) scale(.96);opacity:.3}to{transform:none;opacity:1}}</style>`;
        // auto-advance after voice ends (+0.9s) or reading time when muted
        const next = () => { i++; show(); }, li = i;
        const a = playVo(lines[i].length > 2 ? lines[i][2] : prefix + i, 3, why => { if (li !== i) return; if (why === 'ended') t = setTimeout(next, 900); else if (why === 'error') t = setTimeout(next, 1800 + clean.length * 55); });
        if (!a) t = setTimeout(next, 1800 + clean.length * 55);
        el.onclick = e => { const d = e.target.closest('[data-d]'); if (d && d.dataset.d === 'skip') return finish();
          if (d && d.dataset.d === 'mute') { S.setVoMute(!S.voMuted()); d.textContent = S.voMuted() ? '\u{1F507}' : '\u{1F50A}'; return; } next(); };
      };
      show();
    });
  };
  // small non-blocking mid-mission bubble (top of screen)
  let barkT = null;

  // ---------- v39.20 hero story scenes (TEXT ONLY, pending Ian OK + voice; see STORY_BIBLE.md) ----------
  const HERO_LINES = {
    M06_w1: ['Rufus', "Ha! They're running! That's it? That's ALL Felix had?"],
    M06_w2: ['Garrow', "Don't celebrate yet, lad. The ground's shaking."],
    M06_w3: ['Storyteller', "Then Felix's cavalry came over the hill."],
    M06_w4: ['Ruphene', "That's every horse in the farmlands! We can't hold that!"],
    M06_w5: ['Rufus', 'Hold the line! Somebody help us!'],
    M06_w6: ['Wren', 'Duck, Your Majesty.'],
    M06_w7: ['Wren', 'One arrow, one problem. I brought plenty.'],
    M06_w8: ['Rufus', 'Who ARE you?!'],
    M06_w9: ['Wren', "Wren. Felix's scouts couldn't catch me. Neither could his volleys."],
    M06_w10: ['Garrow', 'Fast hands. Keep her close, Rufus.'],
    M06_a1: ['Wren', "Felix hasn't been the same king for months. Point me at his fortress and let's bring him back."],
    M15_t1: ['Torvald', 'HALT! No one but the GREATEST commanders gets past BIG TOAST!'],
    M15_t2: ['Rufus', 'Big what?'],
    M15_t3: ['Torvald', 'TOAST! Because I leave my enemies CRISPY!'],
    M15_t4: ['Ember Quill', "He's Glade's royal axeman. Hit him hard, he won't take it personally."],
    M15_t5: ['Torvald', 'WHIRL OF THE TWIN AXES!'],
    M15_t6: ['Torvald', 'Ha! You tickle like a library mouse!'],
    M15_t7: ['Torvald', 'Down. Big Toast is DOWN. Nobody puts Big Toast down!'],
    M15_t8: ['Torvald', "You've proven your worth, little king. Master Glade hasn't been himself, and he's locked himself in that tower. Help me bring him back, and my axes are yours."],
    M15_t9: ['Rufus', "We came here for Glade. We're not leaving without him."],
    M15_t10: ['Torvald', 'Then Big Toast walks in front. Mind the spin.'],
    M15_a1: ['Ember Quill', "I'm going back to the ward. Bring Glade home."],
    M19_n1: ['Nettle', 'Shhh. Breathe in, little soldiers. Breathe DEEP.'],
    M19_n2: ['Ruphene', 'Green poison on every arrow! Our men are dropping!'],
    M19_n3: ['Nettle', 'One scratch and even your heroes go down.'],
    M19_n4: ['Rufus', "We can't even get close to her!"],
    M19_e1: ['Ember Quill', "Then don't. Stand behind the angry old woman."],
    M19_e2: ['Ember Quill', 'Page nine. Purge. Read it and WEEP, sprout.'],
    M19_n5: ['Nettle', 'My poison, burned off?! Who taught you that?!'],
    M19_e3: ['Ember Quill', 'Nobody. I wrote it. Run along, sprout.'],
    M19_n6: ['Nettle', "This isn't over, bookworm!"],
    M19_e4: ['Ember Quill', "You're not alone, Rufus. You never were. Now let's climb."],
    M25_h0: ['Drevlar', 'My dead march for you now, Rufus. Take my acolyte. He can talk the dead into resting.'],
    M25_h1: ['Acolyte', 'Every soul I put to rest is one less the Skeleton King can throw at us.'],
    M25_hA: ['Nettle', 'Remember me? Drevlar set me straight. Different side, same arrows.'],
    M25_hA2: ['Ember Quill', 'Behave, sprout.'],
    M25_hB: ['Ossuar', 'OSSUAR STANDS! OSSUAR CRUSHES!'],
    M25_hB2: ['Rufus', 'Did he just say his own name twice?'],
    M25_hB3: ['Drevlar', "Bones don't make good poets. They make good walls."],
    M25_hC: ['Mother Wail', "Hush now, children. Mother's here. Lie down and rest."],
    M25_hC2: ['Doom', 'You turn MY dead against me?!'],
    M25_hC3: ['Drevlar', "That's not my king talking. Hold on, Doom. We're coming for you."]
  };
  S.HERO_LINES = HERO_LINES;
  function heroSay(...ids) {   // v39.24: queue text + play Cut's line-ID VO when present
    const rows = ids.map(id => { const row = HERO_LINES[id]; return row ? [row[0], id, row[1]] : null; }).filter(Boolean);
    if (!rows.length || !S.R) return;
    const ST = S.R.stage; if (ST) { stFire(ST, { lines: rows, gap: 0.5, priority: 1 }); return; }
    rows.forEach((r, i) => setTimeout(() => { toast(r[0] + ': ' + r[2], '#e2e8f0'); if (!S.voMuted()) playVo(r[1], 2); }, i * 2600)); }
  S.heroLine = heroSay;
  const DIFF = () => (BOSS_DIFF[SAVE.diff] || 1);
  const heroUnit = (key, team, hpMul) => { const u = spawnUnit(key, team, 'C', 0); if (hpMul) { u.maxHp = u.hp = Math.round(u.maxHp * hpMul); } u.sceneHero = true; return u; };
  const HERO_SCENES = {
    M06(dt, R) {   // fake win -> overrun -> Wren rescue at 20% nexus -> normal play
      const W = R.wren = R.wren || { ph: 0 }, cb = state.cores.blue, cr = state.cores.red;
      if (W.ph === 0) { R.redFloor = 0.25; if (cr.hp <= cr.maxHp * 0.3 || R.t > 150) { W.ph = 1; W.t = 0; toast('VICTORY?', '#fde68a'); state.shake = 0.3; heroSay('M06_w1', 'M06_w2'); } return; }
      W.t += dt;
      if (W.ph === 1 && W.t > 4) { W.ph = 2; W.t = 0; R.nexusFloor = 0.15; state.shake = 0.8; toast('THE HILL MOVES!', '#fca5a5'); heroSay('M06_w3', 'M06_w4', 'M06_w5');
        W.foes = []; for (let i = 0; i < 15; i++) { const b = i < 3, u = spawnUnit(b ? 'brute' : 'pawn', 'red', 'C', b ? 0 : (i % 4) * 8); u.x += (i % 5 - 2) * 18; u.y = cb.y - 520 - (i % 4) * 26;   /* they crest the hill close to our camp */ u.resist = { physical: 0.7, ranged: 0.7, magic: 0.7 }; u.overrun = b ? 'b' : 'p'; W.foes.push(u); } return; }
      if (W.ph === 2) { const near = W.foes.some(u => !u.dead && Math.hypot(u.x - cb.x, u.y - cb.y) < 160);
        if (cb.hp <= cb.maxHp * 0.2 || (near && W.t > 25) || W.t > 45) { W.ph = 3; W.t = 0;
          const w = heroUnit('wren', 'blue'); w.y = cb.y - 140; W.w = w; createSparks(w.x, w.y, '#86efac', 30); state.shake = 0.5;
          W.foes.forEach(u => { if (u.dead) return; if (u.overrun === 'p') { createSparks(u.x, u.y, '#86efac', 6); u.hp = 0; u.dead = true; } else { u.resist = {}; u.hp = Math.ceil(u.hp / 2); } });
          toast('NEW HERO: WREN, Quickdraw', '#86efac'); heroSay('M06_w6', 'M06_w7', 'M06_w8', 'M06_w9', 'M06_w10'); } return; }
      if (W.ph === 3 && W.t > 6) { W.ph = 4; R.nexusFloor = 0; R.redFloor = 0; cb.hp = Math.max(cb.hp, cb.maxHp * 0.35); heroSay('M06_a1'); }
    },
    M15(dt, R) {   // Torvald gatekeeper: kneels at 0 HP and joins
      const T = R.tor = R.tor || { ph: 0 };
      if (T.ph === 0 && R.t > 20) { T.ph = 1; const u = heroUnit('torvald', 'red', 2); u.maxHp = u.hp = Math.round(2600 * DIFF()); u.label = 'Torvald'; T.u = u;
        u.onSpin = () => { if (R.t - (T.spinSaid || -99) > 20) { T.spinSaid = R.t; heroSay('M15_t5'); } };
        u.onZero = v => { T.ph = 2; v.team = 'blue'; v.target = null; v.hp = Math.round(v.maxHp * 0.6); v.stunT = 2; v.burnT = 0; state.units.forEach(e => { if (e.target === v) e.target = null; });
          createSparks(v.x, v.y, '#facc15', 30); addFloatingText(v.x, v.y - 40, 'KNEELS', '#facc15', 15, true); toast('NEW HERO: TORVALD, Twin-Axe Whirl', '#facc15'); heroSay('M15_t7', 'M15_t8', 'M15_t9', 'M15_t10', 'M15_a1'); };
        toast('THE GATEKEEPER: TORVALD', '#fca5a5'); heroSay('M15_t1', 'M15_t2', 'M15_t3', 'M15_t4'); }
      if (T.ph === 1 && !T.tick && T.u && T.u.hp < T.u.maxHp * 0.7) { T.tick = 1; heroSay('M15_t6'); }
    },
    M19(dt, R) {   // Nettle: spreading poison; Ember's cleanse counters; Nettle retreats at 10%
      const N = R.net = R.net || { ph: 0 }, cb = state.cores.blue;
      if (N.ph === 0 && R.t > 40) { N.ph = 1; const u = heroUnit('nettle', 'red'); u.maxHp = u.hp = Math.round(2200 * DIFF()); u.label = 'Nettle'; N.u = u; N.pT = 3;
        u.onZero = () => retreat(); toast('NETTLE, THE BLIGHT-ARCHER', '#a3e635'); heroSay('M19_n1', 'M19_n2', 'M19_n3', 'M19_n4'); }
      function retreat() { if (N.ph >= 3) return; N.ph = 3; const u = N.u; createSparks(u.x, u.y, '#a3e635', 30); u.dead = true; u.hp = 0; toast('NETTLE RETREATS!', '#a3e635'); heroSay('M19_n6', 'M19_e4'); }
      if (N.ph === 1 || N.ph === 2) { const u = N.u; if (u.dead) { N.ph = 3; return; }
        if ((N.pT -= dt) <= 0) { N.pT = 6; state.units.filter(a => !a.dead && a.team === 'blue' && a.type !== 'worker' && Math.hypot(a.x - u.x, a.y - u.y) < 280).sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y)).slice(0, 3)
          .forEach(a => { a.burnT = 5; a.burnDps = Math.round(9 * DIFF()); a.burnBy = u; createSparks(a.x, a.y, '#4ade80', 6); addFloatingText(a.x, a.y - 24, 'POISON', '#4ade80', 11); }); }
        if (N.ph === 1 && (u.hp <= u.maxHp * 0.6 || cb.hp <= cb.maxHp * 0.5)) { N.ph = 2; const q = heroUnit('quill', 'blue'); q.y = cb.y - 120; q.cleanseR = 140; N.q = q;
          state.units.forEach(a => { if (!a.dead && a.team === 'blue' && a.burnT > 0) { a.burnT = 0; createSparks(a.x, a.y, '#fde047', 8); } });
          state.particles.push({ type: 'shockwave', color: '253,224,71', x: q.x, y: q.y, radius: 10, maxRadius: 220, life: 0.7, maxLife: 0.7 });
          toast('NEW HERO: EMBER QUILL, Cleansing Script', '#fde047'); heroSay('M19_e1', 'M19_e2', 'M19_n5', 'M19_e3'); }
        if (u.hp <= u.maxHp * 0.1) retreat(); }
    }
  };
  S.m25Hero = function (stg, resumed) {   // M25 test-drive heroes: Acolyte -> Nettle (A) -> Ossuar (B) -> Mother Wail (C)
    const key = stg === 'start' ? 'acolyte' : stg === 'A' ? 'nettle' : stg === 'B' ? 'ossuar' : 'wail';
    state.heroForce = { blue: key }; const R = S.R; if (!R) return;
    state.units.forEach(u => { if (!u.dead && u.team === 'blue' && u.sceneHero) { createSparks(u.x, u.y, '#a855f7', 12); u.dead = true; u.hp = 0; } });
    const u = heroUnit(key === 'acolyte' ? 'acolyte' : key, 'blue'); u.sceneHero = true; createSparks(u.x, u.y, '#c084fc', 24);
    if (key !== 'acolyte') toast('NEW HERO: ' + HEROX[key].name.toUpperCase() + ' (TEST DRIVE)', '#c084fc');
    if (resumed) return;
    if (key === 'acolyte') heroSay('M25_h0', 'M25_h1'); else if (key === 'nettle') heroSay('M25_hA', 'M25_hA2'); else if (key === 'ossuar') heroSay('M25_hB', 'M25_hB2', 'M25_hB3');
    else { heroSay('M25_hC'); setTimeout(() => heroSay('M25_hC2', 'M25_hC3'), 9000); } };
  S.bark = function (key) {
    if (S.m && S.m.act > 1 && /^(phase[23]|felix_(down|flee))$/.test(key)) { if (!BARKS[S.m.id.toLowerCase() + '_' + key]) return; key = S.m.id.toLowerCase() + '_' + key; }   // v39.6: no Felix lines outside Act 1
    const b = BARKS[key]; if (!b || !S.R) return;
    if (S.m && S.m.id === 'M05' && /outrider|cavalier|charg/i.test(key + ' ' + b[0])) return;   // v37.5: Outrider barks never fire in M05
    if (S.R.stage && S.R.stage.chain) { playVo('bark_' + key, 1); return; }   // v37.3: don't overwrite / auto-hide a stage line's bubble
    let el = $('rb-bark');
    if (!el) { el = document.createElement('div'); el.id = 'rb-bark'; el.className = 'fixed left-1/2 -translate-x-1/2 z-[60] pointer-events-none w-[92%] max-w-sm'; el.style.top = 'calc(var(--sat, 0px) + 118px)'; document.body.appendChild(el); }
    el.innerHTML = `<div class="flex items-center gap-2" style="animation:rbpop .18s ease-out">${portraitHtml(b[0], 54)}<div class="flex-1 bg-white text-slate-900 rounded-2xl px-2 py-1.5 border-[3px] border-slate-900 shadow-xl text-[12px] font-bold leading-tight"><span class="text-[10px] font-black uppercase text-amber-700">${esc(b[0])}</span><br>${esc(b[1])}</div></div>`;
    el.style.display = 'block'; playVo('bark_' + key, 1);
    clearTimeout(barkT); barkT = setTimeout(() => { el.style.display = 'none'; }, 3800);
  };
  const CREDITS_HTML = `<div class="text-xs text-slate-200 space-y-2">
    <p><b class="text-amber-300">${esc(window.RB_TITLE || 'Paradale: Dark March')}</b> \u00B7 design, code &amp; art direction: XstreamFlex</p>
    <div><div class="text-[10px] font-black text-amber-300 uppercase">Character voices</div>
    <p>Voices synthesized with <b>Piper</b> (rhasspy/piper, piper-tts 1.8.0, GPL-3.0; used offline, not shipped).</p>
    <p>Voices synthesized with Piper using the <b>LibriTTS-R dataset (CC BY 4.0)</b>, Koizumi et al., derived from LibriVox / LibriTTS. Voice model en_US-libritts_r-medium (Ruphene, Vesper, Felix, Garrow, Farmer, Narrator, ???). <a class="underline text-sky-300" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">License</a></p>
    <p>en_US-joe-medium (Rufus): CC0 \u00B7 en_US-kristin-medium (Pip): public domain.</p>
    <p class="text-slate-400">Voice lines were rendered with pitch, tempo and echo filters (ffmpeg).</p></div>
    <div><div class="text-[10px] font-black text-amber-300 uppercase">Art</div><p>Sprites, portraits and maps generated and edited for ${esc(window.RB_TITLE || 'Paradale: Dark March')}.</p></div></div>`;
  // ---- v33 CINEMATICS: the voiced Ch1 cutscenes (assets/cine/<key>.mp4, 720p H.264/AAC, streamed, not precached)
  // 'start' plays after tapping Start on the first attempt; 'end' plays after the first clear. Seen ones go to the gallery.
  const CINE = [
    ['intro_realm', 'P0', 'start', 'The Lanternlands'], ['prologue_lanterns', 'P0', 'end', 'Festival of Lanterns'],
    ['prologue_contact_lost', 'P0', 'end', 'Contact Lost'],
    ['ch1_m01_briefing', 'M01', 'start', 'Smoke on the Horizon'], ['ch1_m01_red_eyes', 'M01', 'end', 'Red Eyes'],
    ['ch1_m02_farmers', 'M02', 'start', 'Save the Harvest'], ['ch1_m03_wagons', 'M03', 'start', 'Fire-Oil Wagons'],
    ['ch1_m04_fields_reclaimed', 'M04', 'end', 'Fields Reclaimed'], ['ch1_m05_garrow_scout', 'M05', 'start', 'Garrow Scouts Ahead'], ['ch1_m05_windmill', 'M05', 'start', 'The Windmill'],   // v37.5 Cut's scout scene (v3) plays first
    ['ch1_m06_garrow', 'M06', 'end', 'Garrow Rides Again'], ['ch1_m07_apology', 'M07', 'end', "Felix's Apology"], ['ch1_m07_cliffhanger', 'M07', 'end', 'The First Bird'],
    ['ch4_m23_intro_s1', 'M23', 'start', 'A Bird for the Old Goat'], ['ch5_m25_intro_s2', 'M25', 'start', 'The Tunnels Under the Pass'], ['ch5_m25_end_s3', 'M25', 'end', 'We Have To Find Her']   // v39.21 Nov 15 cine-fix clips (play, then dialogue)
  ];
  S.CINE = CINE;
  // v36.1: intro_realm v2 (27s, Storyteller voice + text baked into the video, no in-game captions). Per Cut's act1_story_changes_v9 /
  // intro_realm_v2_script: p0_storyteller_04 + p0_tobb_01 + p0_vesper_01 + p0_tobb_02 left the intro and play in prologue_lanterns (P0 end), text unchanged.
  const CINE_LINES = {
    prologue_lanterns: [
      ['p0_storyteller_04', 'Storyteller', 'The King\u2019s birds carry the King\u2019s letters, and for ten years his advisor, Vesper, has kept every one of them flying.'],
      ['p0_tobb_01', 'Tobb', 'One key, Chancellor, and it never leaves my neck. Not even the king gets a copy. He\u2019d lose it in a pie.'],
      ['p0_vesper_01', 'Vesper', 'The door that goes nowhere.'],
      ['p0_tobb_02', 'Tobb', 'Why it stays locked.']
    ]
  };
  S.CINE_LINES = CINE_LINES;
  const cinesFor = (id, when) => CINE.filter(c => c[1] === id && c[2] === when).map(c => c[0]);
  // full-screen 9:16 player. Always starts from a tap (iOS needs a user gesture for sound). Resolves when done/skipped.
  S.playCine = function (keys) {
    keys = [].concat(keys).filter(Boolean); if (!keys.length) return Promise.resolve(false);
    let el = $('rb-cine'); if (!el) { el = document.createElement('div'); el.id = 'rb-cine'; el.className = 'fixed inset-0 z-[90] bg-black flex items-center justify-center'; document.body.appendChild(el); }
    el.classList.remove('hidden');
    return new Promise(done => {
      let i = 0;
      const finish = () => { const v = el.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); } el.classList.add('hidden'); el.innerHTML = ''; done(true); };
      const one = () => {
        if (i >= keys.length) return finish();
        const k = keys[i], meta = CINE.find(c => c[0] === k) || [k, '', '', k];
        if (!SAVE.seen.includes('cine:' + k)) { SAVE.seen.push('cine:' + k); persist(); }
        el.innerHTML = `<video playsinline webkit-playsinline preload="auto" src="assets/cine/${k}.mp4?v=${window.APP_VERSION||1}" poster="assets/cine/${k}.jpg?v=${window.APP_VERSION||1}" class="h-full w-full object-contain bg-black"></video>
          <button data-c="skip" style="top:calc(var(--sat, 0px) + 12px);right:calc(var(--sar, 0px) + 12px);touch-action:manipulation" class="absolute z-20 px-4 py-3 min-w-[64px] min-h-[44px] rounded-xl bg-slate-900/80 border border-slate-500 text-xs font-black text-white uppercase">Skip \u23ED</button>
          <div data-c="tap" class="absolute inset-0 flex flex-col items-center justify-center bg-black/40"><div class="w-20 h-20 rounded-full bg-amber-500 text-slate-950 text-4xl flex items-center justify-center shadow-2xl">\u25B6</div>
          <div class="mt-3 text-amber-200 font-black text-sm uppercase tracking-wider">${esc(meta[3])}</div><div class="text-slate-300 text-[11px]">Tap to watch</div></div>`;
        const v = el.querySelector('video'), tap = el.querySelector('[data-c=tap]');
        const after = () => { const cl = CINE_LINES[k]; i++; if (!cl) return one(); el.classList.add('hidden'); S.dialogue(cl.map(l => [l[1], l[2]]), k + '_l').then(() => { el.classList.remove('hidden'); one(); }); };
        v.onended = after; v.onerror = after;
        el.querySelector('[data-c=skip]').onclick = e => { e.stopPropagation(); finish(); };
        tap.onclick = () => { v.muted = false; const p = v.play(); tap.style.display = 'none'; if (p && p.catch) p.catch(() => { tap.style.display = 'flex'; }); };
        v.onclick = () => { if (v.paused) v.play(); else v.pause(); };
      };
      one();
    });
  };
  // v34.2: unlocked if watched, OR its mission was ever started/cleared (retroactive for old and cloud saves),
  // OR it belongs to the Prologue (always open), OR the beta "unlock all" switch is on.
  function cineUnlocked(c) { return SAVE.cineAll || c[1] === 'P0' || SAVE.seen.includes('cine:' + c[0]) || !!SAVE.missions[c[1]]; }
  S.cineUnlocked = cineUnlocked;
  S.openCinematics = function () {
    const seen = CINE.filter(cineUnlocked);
    const h = `<p class="text-[11px] text-slate-300 mb-2 text-center">Cutscenes you have unlocked. They play the first time you start or clear a mission.</p><div class="grid grid-cols-2 gap-2">` +
      CINE.map(c => { const ok = seen.includes(c); return `<button data-cine="${c[0]}" ${ok ? '' : 'disabled'} class="rounded-xl overflow-hidden border-2 ${ok ? 'border-amber-500' : 'border-slate-700 opacity-50'} bg-slate-900 text-left">
        <div class="aspect-[9/16] max-h-32 w-full bg-black flex items-center justify-center" style="${ok ? `background:url('assets/cine/${c[0]}.jpg?v=${window.APP_VERSION||1}') center/cover` : ''}">${ok ? '<span class="text-2xl">\u25B6</span>' : '\u{1F512}'}</div>
        <div class="px-1.5 py-1 text-[10px] font-black ${ok ? 'text-amber-200' : 'text-slate-500'}">${c[1]} \u00B7 ${ok ? esc(c[3]) : '???'}</div></button>`; }).join('') + `</div>` +
      `<button id="cine-all" class="mt-2 w-full py-2 rounded-lg bg-slate-700 text-slate-100 text-[11px] font-black uppercase" ${seen.length ? '' : 'disabled'}>\u25B6 Play all unlocked (${seen.length}/${CINE.length})</button>`;
    showPanel('\u{1F3AC} Cinematics', h);
    const b = $('modal-brief');
    b.querySelectorAll('[data-cine]').forEach(x => x.onclick = () => { b.classList.add('hidden'); S.playCine(x.dataset.cine).then(() => S.openCinematics()); });
    const all = $('cine-all'); if (all) all.onclick = () => { b.classList.add('hidden'); S.playCine(seen.map(c => c[0])).then(() => S.openCinematics()); };
  };
  const BIG_CUTS = { prologue_contact_lost: 1, ch1_m01_red_eyes: 1, ch1_m07_apology: 1, ch1_m07_cliffhanger: 1 };   // v29: video slots only for big story moments
  const cutSlot = key => '';   // v33: real cutscenes play instead (see CINE); gallery on the story map
  const cutSlot0 = key => `<div class="my-2 mx-auto rounded-lg border border-dashed border-amber-500/60 bg-black/60 flex flex-col items-center justify-center text-amber-200/80" style="width:120px;aspect-ratio:9/16" data-cutscene="${key}"><div class="text-2xl">\u{1F3AC}</div><div class="text-[9px] font-bold px-1">Cutscene<br>${esc(key)}<br>(9:16, coming)</div></div>`;
  const beats = lines => lines.map(([who, t]) => `<p class="text-xs text-slate-200 mb-1">${who ? `<b class="text-amber-300">${esc(who)}:</b> ` : ''}<i>${esc(t)}</i></p>`).join('');
  S.openMap = function () {
    S.ckpt = null;   // v39.18
    $('modal-menu').classList.add('hidden'); $('modal-gameover').classList.add('hidden'); $('modal-story').classList.remove('hidden');
    $('st-purse').textContent = `\u{1FA99} ${SAVE.gold}  \u2B50 XP ${SAVE.xp} (Lv ${level()})`;
    const map = $('st-map');
    // v27: illustrated kingdom map; each region = progress-tinted area with a border in its controlling army's color
    const shapes = Object.keys(REGIONS).map(k => { const col = COLOR[regionColor(k)], [an, ac] = controller(k);
      return `<path d="${regionPath(k)}" fill="${col}" fill-opacity="0.26" stroke="#000" stroke-opacity="0.45" stroke-width="2.4" stroke-linejoin="round"/>` +
             `<path d="${regionPath(k)}" fill="none" stroke="${controller(k)[2] || ac}" stroke-width="${controller(k)[2] ? 2 : 1.3}" stroke-linejoin="round" stroke-dasharray="${REGIONS[k].hub ? 'none' : '3 1.2'}"><title>${an}</title></path>`; }).join('');
    map.style.background = "url('assets/kingdom_map.jpg') center/cover"; map.style.borderRadius = '14px'; map.style.boxShadow = '0 6px 24px #0009';
    const defs = `<defs><pattern id="rbWheat" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#a3a322"/><path d="M1.5 0.3 L1.5 2.7 M1.5 1 L0.7 0.5 M1.5 1 L2.3 0.5 M1.5 1.8 L0.7 1.3 M1.5 1.8 L2.3 1.3" stroke="#fde68a" stroke-width="0.35"/></pattern></defs>`;   // v29: olive wheat border = Green Army
    map.innerHTML = `<svg viewBox="0 0 100 100" class="absolute inset-0 w-full h-full">${defs}${shapes}</svg>` +
      Object.entries(REGIONS).map(([k, r]) => {
        const col = regionColor(k), w = r.missions.filter(won).length, n = r.missions.length || r.count;
        const pulse = col === 'lightgreen' ? 'animation:stpulse 1.2s infinite' : '';
        const [an, ac] = controller(k), sz = r.hub ? 40 : 34;
        return `<button data-region="${k}" class="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center" style="left:${r.pos[0]}%;top:${r.pos[1]}%">
          <div class="rounded-full shadow-xl flex items-center justify-center text-base" style="width:${sz}px;height:${sz}px;background:${COLOR[col]};border:3px solid ${ac};${pulse}">${r.hub ? '\u{1F3F0}' : r.soon ? '\u2601' : '\u2694'}</div>
          <div class="mt-0.5 px-1.5 rounded bg-black/70 text-[10px] font-black text-white leading-tight">${r.name}<br><span class="text-[9px] font-bold" style="color:${COLOR[col]}">${r.soon ? 'coming soon' : r.hub ? (won('P0') ? 'Festival of Lanterns \u2713' : 'Festival of Lanterns') : w + '/' + n}</span><br><span class="text-[8px] font-bold" style="color:${ac}">${an}</span></div></button>`;
      }).join('') + (window.Reclaim && Reclaim.mapNodes ? Reclaim.mapNodes() : '') + `<style>@keyframes stpulse{0%,100%{box-shadow:0 0 0 0 #86efac}50%{box-shadow:0 0 0 10px #86efac00}}</style>`;
    map.querySelectorAll('button[data-region]').forEach(b => b.onclick = () => S.openRegion(b.dataset.region)); if (window.Reclaim && Reclaim.bindMap) Reclaim.bindMap(map);   // v39.5 forts + camp on the story map
    $('st-legend').innerHTML = (won('P0') ? [['red', 'Under attack'], ['orange', '1+ win'], ['yellow', 'Contested / no contact'], ['lightgreen', 'Final left'], ['green', 'Freed']] : [['green', 'At peace \u2014 play the Prologue']]).map(([c, t]) => `<span class="px-1.5 py-0.5 rounded" style="background:${COLOR[c]}33;border:1px solid ${COLOR[c]}">${t}</span>`).join('');
    S.openRegion(S.curRegion || (won('P0') ? 'eastmarch' : 'paradale'));
  };
  S.openRegion = function (rk) {
    S.curRegion = rk; const r = REGIONS[rk], col = regionColor(rk);
    let h = `<div class="bg-slate-900/90 rounded-xl border-2 p-2 text-left" style="border-color:${COLOR[col]}"><div class="flex justify-between items-center"><div class="font-black text-amber-200 text-sm">${r.name} <span class="text-[10px] text-slate-400">\u00B7 ${r.ruler}</span></div><div class="text-[10px] font-black uppercase" style="color:${COLOR[col]}">${col === 'lightgreen' ? 'FINAL BATTLE' : col}</div></div>`;
    if (r.skeleton) h += `<p class="text-[11px] text-sky-300 mt-1">Act 3 preview: placeholder missions (art, story and new mechanics coming).</p>`;
    if (r.act && r.missions[0] && !won(M[r.missions[0]].needs) && !contentLocked(M[r.missions[0]])) h += `<p class="text-[11px] text-amber-300 mt-1">\u{1F512} Finish ${M[r.missions[0]].needs} to open Act ${r.act}.</p>`;
    if ((r.act || 0) >= 3 && window.XflexPass && !XflexPass.isFull()) h += `<p class="text-[11px] text-amber-200 mt-1">\u{1F512} Act 3 and later are in the full version of Paradale: Dark March.</p>`;
    if ((r.missions || []).some(id => contentLocked(M[id])) && !((r.act || 0) >= 3)) h += `<p class="text-[11px] text-amber-200 mt-1">\u{1F512} This chapter is in the full version of Paradale: Dark March.</p>`;
    if (r.soon) h += `<p class="text-[11px] text-slate-400 mt-1">Contact lost. This chapter arrives in a later update.</p>`;
    r.missions.forEach(id => {
      const m = M[id], rec = SAVE.missions[id], open = missionOpen(id), pay = contentLocked(m);
      h += `<button data-mission="${id}" data-pay="${pay ? '1' : '0'}" ${open || pay ? '' : 'disabled'} class="w-full mt-1 flex items-center justify-between rounded-lg px-2 py-1.5 ${open ? 'bg-slate-800 active:scale-[0.98]' : 'bg-slate-800/40 opacity-50'}">
        <span class="text-[11px] font-black text-slate-100 text-left">${id} \u00B7 ${esc(m.name)}<br><span class="text-[9px] font-bold text-slate-400">${pay ? 'Full version' : m.type}</span></span>
        <span class="text-sm">${[0, 1, 2].map(i => rec && rec.starSet[i] ? '\u2B50' : '\u2606').join('')}${open ? '' : ' \u{1F512}'}</span></button>`;
    });
    if (r.cards.length) h += `<div class="mt-2 text-[10px] font-black text-slate-300 uppercase">Unlocks</div><div class="grid grid-cols-5 gap-1 mt-1">` + r.cards.map(([k, ic, nm]) => {
      const hidden = col === 'red'; return `<div class="rounded-lg bg-slate-800 border border-slate-600 p-1 text-center" title="${esc(nm)}"><div class="text-lg">${hidden ? '?' : ic}</div><div class="text-[8px] font-bold text-slate-300 leading-tight">${hidden ? '???' : esc(nm)}</div></div>`; }).join('') + `</div>`;
    h += `</div>`;
    $('st-region').innerHTML = h;
    $('st-region').querySelectorAll('button[data-mission]').forEach(b => b.onclick = () => {
      if (b.dataset.pay === '1') { if (window.promptFullVersion) promptFullVersion('Act 3 and later, plus the rest of the realm, are in the full version.'); return; }
      S.brief(b.dataset.mission);
    });
  };
  S.brief = async function (id) {
    const m = M[id], rec = SAVE.missions[id]; briefM = m; gladeAfter = false;
    const obj = (m.objectives || []).map(o => `<li>${esc(objText(o, m))}</li>`).join('');
    const html = `<div class="text-[10px] font-black text-slate-400 uppercase text-center mb-1">${m.type} \u00B7 ${MAPS[m.map].name}</div>
            <p class="text-xs text-slate-300 my-2">${esc(m.brief)}</p>
      <div class="text-[10px] font-black text-amber-300 uppercase">Objectives</div><ul class="list-disc ml-4 text-xs text-slate-200 mb-2">${obj}</ul>
      <div class="text-[10px] font-black text-amber-300 uppercase">Stars</div><ul class="text-xs text-slate-200 mb-2">${m.stars.map((s, i) => `<li>${rec && rec.starSet[i] ? '\u2B50' : '\u2606'} ${esc(s)}</li>`).join('')}</ul>
      ${m.tips ? `<div class="text-[10px] font-black text-sky-300 uppercase">Drill notes</div><ul class="list-disc ml-4 text-[11px] text-slate-300 mb-2">${m.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="text-[11px] text-slate-300">Reward: <b class="text-amber-300">${G[m.reward[0]]}g</b> + <b class="text-sky-300">${X[m.reward[1]]} XP</b>${rec && rec.wins ? ' (replay: half, + new stars)' : ''}${m.cards ? ' \u00B7 Limited army: ' + m.cards.join(', ') : ''}</div>`;
    const guarded = (m.objectives || []).some(o => o.guards);
    const dsel = guarded ? `<div class="text-[10px] font-black text-amber-300 uppercase mt-2">Difficulty \u00B7 barn guards per farm</div><div class="text-xs text-slate-200">${['easy', 'normal', 'hard'].map(d => d === SAVE.diff ? `<b class="text-amber-300">[${d} ${GUARDS[d]}]</b>` : d + ' ' + GUARDS[d]).join(' \u00B7 ')}</div><p class="text-[10px] text-slate-400">Felix musters pawns at half rate while his barn guards stand; each guard you kill raises it.</p>` : '';
    const replayed = !!(rec && rec.wins);   // v31: replays auto-skip the story unless 'Replay story' is on
    const rs = replayed ? `<button id="st-rs" class="mt-2 w-full py-2 rounded-lg border-2 text-[11px] font-black uppercase ${SAVE.replayStory ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-slate-800 text-slate-300 border-slate-600'}">\u{1F4D6} Replay story: ${SAVE.replayStory ? 'ON' : 'OFF'}</button>` : '';
    const bsel = m.boss ? `<div class="text-[10px] font-black text-amber-300 uppercase mt-2">Difficulty \u00B7 boss health per phase</div><div class="text-xs text-slate-200">${['easy', 'normal', 'hard'].map(d => d === SAVE.diff ? `<b class="text-amber-300">[${d} ${Math.round(BOSS_DIFF[d] * 100)}%]</b>` : d + ' ' + Math.round(BOSS_DIFF[d] * 100) + '%').join(' \u00B7 ')}</div><div class="flex items-center gap-2 mt-1">${portraitHtml(bossOf(m).name.replace('King ', ''), 44).replace(/assets\/portraits\/[a-z_]+\.webp/, 'assets/portraits/' + bossOf(m).portrait + '.webp')}<p class="text-[10px] text-slate-400">Boss: <b class="text-amber-200">${esc(bossOf(m).name)}</b>. Three health bars. Each time ${esc(bossOf(m).name)} falls, the boss flees to ${bossOf(m).fort}, heals, and returns stronger.</p></div>` : '';
    const a2d = m.act >= 2 ? `<div class="text-[10px] font-black text-amber-300 uppercase mt-2">Difficulty: <span class="text-slate-100">${({ easy: 'Easy', normal: 'Normal', hard: 'Hard', veryhard: 'Very Hard' })[SAVE.diff]}</span></div><p class="text-[10px] text-slate-400">${vhOpen(m.act) ? 'Very Hard unlocked for this act.' : 'Beat this act\u2019s final mission on Hard to unlock Very Hard.'}</p>` : '';
    const lout = heroPickHtml(m) + (m.act >= 2 ? loadoutHtml(m) : '');
    const kP = showPanel(`${id}: ${esc(m.name)}`, html + lout + dsel + bsel + a2d + rs, guarded || m.boss || m.act >= 2 ? [['Back', 'back'], ['Easy', 'd:easy'], ['Normal', 'd:normal'], ['Hard', 'd:hard']].concat(vhOpen(m.act) ? [['Very Hard', 'd:veryhard']] : []).concat([['\u2694 Start', 'go']]) : [['Back', 'back'], ['\u2694 Start', 'go']]);
    bindLoadout();
    const rsb = $('st-rs'); if (rsb) rsb.onclick = () => { SAVE.replayStory = !SAVE.replayStory; persist(); rsb.textContent = '\u{1F4D6} Replay story: ' + (SAVE.replayStory ? 'ON' : 'OFF'); rsb.className = rsb.className.replace(SAVE.replayStory ? 'bg-slate-800 text-slate-300 border-slate-600' : 'bg-amber-500 text-slate-950 border-amber-300', SAVE.replayStory ? 'bg-amber-500 text-slate-950 border-amber-300' : 'bg-slate-800 text-slate-300 border-slate-600'); };
    const k = await kP;
    if (k && k.startsWith('d:')) { SAVE.diff = k.slice(2); persist(); return S.brief(id); }
    if (k === 'go') { $('modal-story').classList.add('hidden'); if (!replayed || SAVE.replayStory) { const cs = cinesFor(id, 'start').filter(c => (SAVE.replayStory || !SAVE.seen.includes('cine:' + c)) && !(c === 'intro_realm' && S._introJust)); S._introJust = false; S.backdrop(m); if (cs.length) await S.playCine(cs); if (!cs.length || m.talkAfterCine) await S.dialogue(m.before, id + '_b'); } S.start(id); S.backdropOff(); }
  };
  function objText(o, m) {
    switch (o.k) {
      case 'nexus': return m.objectives.some(x => x.k === 'boss') ? 'Then destroy ' + bossOf(m).name + '\u2019s nexus' : 'Destroy the enemy nexus';
      case 'beacons': return 'Bonus: light 3 lanterns by marching past them';
      case 'evac': return `Escort ${o.count} farmers to your nexus (lose at most ${o.lossMax})`;
      case 'intercept': return `Destroy ${o.need} of ${o.count} fire-oil wagons (${o.count - o.need + 1} arrivals = defeat)`;
      case 'escort': return `Get ${o.need} of ${o.count} wagons to the far mine`;
      case 'hold': return `Hold ${o.zones.length} farmsteads in turn (${o.secs}s each); enemies retake a farm they sit in`;
      case 'defend': return `Hold the ${o.zone.name} zone for ${Math.round(o.secs / 60)}:00 (enemy may hold it ${o.maxEnemy}s total)`;
      case 'rescue': return 'Free ' + o.cages.map(c => c.name).join(', ') + ': get troops to the cage with no enemies nearby';
      case 'boss': return 'Defeat ' + bossOf(m).name + ' (the nexus is shielded while the boss stands)';
      case 'minerKill': return `Take out ${o.count} enemy miner${o.count > 1 ? 's' : ''}: push archers up to where they dig`;
      case 'gold': return o.solo ? `Bank ${o.target} gold from your mines` : `Bank ${o.target} gold before the enemy`;
      case 'survive': return `Survive ${o.secs}s until reinforcements arrive`;
      case 'deadline': return `Win within ${o.secs}s, before enemy reinforcements arrive`;
      case 'protect': return `Protect the ${o.structs.map(s => s.name).join(', ')} (lose at most ${o.lossMax})`;
      case 'vip': return `Escort ${o.name} to the enemy gate`;
    }
    return o.k;
  }
  // v39.7 B2: light debrief recap of each mission's closing dialogue (full dialogue still plays in mission).
  // recaps reviewed by Cut (v39.8, /workspace/cut/recaps_review.md); M22-M24 blank until Act 4 recaps are written
  const HERO_RECAP = {   // v39.20 light hero summaries (debrief only, never on briefs)
    M06: 'Wren the scout turned the overrun and joins as an archer hero.',
    M15: 'Torvald Twin-Axe knelt at the gate and joins as a brute hero.',
    M19: 'Ember Quill burned off Nettle\u2019s poison and joins as a magic hero.',
    M25: 'Drevlar lent you his dead: Acolyte, Nettle, Ossuar and Mother Wail.' };
  const RECAP = {
    P0: "The festival ends in cheers and Felix saves Rufus a seat. Garrow thinks something is off about Felix\u2019s birds.",
    M01: "Felix admits he wrote the threat letter. Rufus forgave his tithe in front of every king, and Felix won\u2019t be pitied again.",
    M02: "The fire took everything from a farmer named Tam. He pledges his shield to Rufus.",
    M03: "The fire-oil wagons are stopped. Felix\u2019s archers won\u2019t have fire tonight.",
    M04: "The farms are coming back, one field at a time.",
    M05: "The mill is saved and the beacon burns toward Paradale. Now to find Garrow.",
    M06: "Garrow is free; a rider lured him out alone. He says Felix weeps in his tent, clutching his amulet.",
    M07: "Felix is freed and forgiven, and Eastmarch is pinned green.",
    M08: "Felix pledges his grain to the treasury. Rufus sees the same red glow in Glade\u2019s eyes: it\u2019s the amulets.",
    M09: "The scholars say Glade wept as he sealed them in, until his amulet glowed. Their old mentor is still in there.",
    M10: "The library burned. Tobb sends timber, and Rufus asks where the amulet stones came from.",
    M11: "The Archive survives. Glade\u2019s notes say the amulet made him feel unstoppable.",
    M12: "Ruphene learns the Ember Shard makes its wearers forget who they love. The amulets were Tobb\u2019s coronation gifts, and someone got to them after.",
    M13: "Glade is out of brutes and walls. No gem-cutter in Westreach cut those stones.",
    M14: "The ink flood is beaten. Glade\u2019s last stand will be the Magister\u2019s Hall.",
    M15: "Emberquill knows no mine that yields this stone. She wants to see Glade\u2019s amulet when this is over.",
    M16: "Glade is freed and stays to guard Westreach. Rufus and Ruphene turn north toward Cline, whose letters stopped this winter.",
    M17: "Someone has walled off the Northcrag pass. Rufus breaks the gate, and Emberquill thinks whoever built it was afraid.",
    M18: "The Silver Army fought to hold them back, not to kill. \"Not safe,\" they kept saying.",
    M19: "Rufus saves Commander Brannock from the dead. Cline isn\u2019t the enemy; something up the mountain is.",
    M20: "The switchbacks are clear. Brannock warns that whatever they find, he\u2019s still Cline.",
    M21: "The crystal shatters and Cline is cured, but a scroll shows the shadow realm will strike Paradale from the south. Then Vesper screams, and she\u2019s gone.",
    M22: "",
    M23: "",
    M24: "",
  };
  async function showResults(r) {
    const m = M[r.id]; setTimeout(() => { S.vhNew = 0; }, 0);
    if (r.win && (r.firstClear || SAVE.replayStory)) { const ce = cinesFor(r.id, 'end'); if (ce.length) await S.playCine(ce); if (!ce.length || m.talkAfterCine) await S.dialogue(m.after, r.id + '_a'); }
    else if (!r.win && m.lose && m.lose.length) await S.dialogue(m.lose, r.id + '_l');   // v38.1 lose lines
    const html = `<div class="text-center text-3xl mb-1">${r.win ? r.stars.map(s => s ? '\u2B50' : '\u2606').join('') : '\u{1F480}'}</div>
      <p class="text-center text-xs text-slate-300 mb-2">${r.win ? 'Victory in ' + Math.floor(r.t / 60) + ':' + String(r.t % 60).padStart(2, '0') : 'Defeat. Regroup and try again: losses still earn XP.'}</p>
      ${r.win ? m.stars.map((s, i) => `<p class="text-xs ${r.stars[i] ? 'text-amber-200' : 'text-slate-500'}">${r.stars[i] ? '\u2B50' : '\u2606'} ${esc(s)}</p>`).join('') : ''}
      ${S.vhNew ? `<p class="text-center text-[11px] font-black text-rose-300">\u{1F480} VERY HARD unlocked for Act ${S.vhNew}!</p>` : ''}<p class="text-center text-sm font-black mt-2"><span class="text-amber-300">+${r.gold}g</span>${S.lastRes ? ` \u00B7 <span class="text-lime-300">+${S.lastRes[1]} ${S.lastRes[0]}</span>` : ''} \u00B7 <span class="text-sky-300">+${r.xp} XP</span></p>
      ${r.win && m.unlock ? `<p class="text-center text-[11px] text-emerald-300 mt-1">${r.firstClear ? 'Unlocked: ' + m.unlock.map(u => (REGIONS[m.region].cards.find(c => c[0] === u) || [0, 0, u.replace('bonus:worker_east', '+1 starting worker in Eastmarch').replace('region:eastmarch', 'Eastmarch is free!')])[2]).join(', ') : ''}</p>` : ''}
      ${r.win && RECAP[r.id] ? `<div class="mt-2 border-t border-slate-700 pt-2"><div class="text-[10px] font-black text-amber-300 uppercase">Story so far</div><p class="text-xs text-slate-200 italic">${esc(RECAP[r.id])}</p>${HERO_RECAP[r.id] ? `<p class="text-xs text-emerald-300 mt-1">${esc(HERO_RECAP[r.id])}</p>` : ''}</div>` : ''}
      ${r.win && m.final && m.act === 2 && window.XflexPass && !XflexPass.isFull() ? `<p class="text-center text-sm text-amber-200 mt-3">Westreach is free \u2014 you\u2019ve reached the end of the free story. Sign in with Xstream Flex to continue into Act 3 and beyond.</p>` : ''}`;
    const btns = [['Retry', 'retry']].concat(won('M07') ? [['\u{1FA99} Shop', 'shop']] : []).concat(r.win && m.final && m.act === 2 && window.XflexPass && !XflexPass.isFull() ? [['Get the full version', 'full']] : []).concat([['Continue', 'map']]);
    const k = await showPanel(r.win ? 'Victory!' : 'Defeat', html + (window.matchStatsHtml ? '<div class="mt-2 flex justify-center">' + matchStatsHtml() + '</div>' : ''), btns);
    S.quit(); state.started = false; initGame();
    if (r.win || k !== 'retry') S.ckpt = null;   // v39.18 M25 checkpoint only survives a Retry after a loss
    if (k === 'retry') S.start(r.id);
    else if (k === 'full') { S.openMap(); if (window.promptFullVersion) promptFullVersion('The free story ends after Act 2. Sign in with Xstream Flex to unlock Acts 3\u20135, more skirmish options, and multiplayer.'); }
    else { S.openMap(); if (k === 'shop') openTreasury(); }
  }
  S.renderHud = function () {
    const R = S.R, m = S.m, el = $('story-hud'); if (!R || !el) return;
    const rows = [];
    for (const st of Object.values(R.obj)) {
      const o = st.o, ck = st.done ? '\u2705' : st.failed ? '\u274C' : '\u25AB';
      if (o.k === 'nexus') rows.push(`${ck} Destroy the nexus`);
      if (o.k === 'beacons') rows.push(`${ck} Lanterns ${st.lit.filter(Boolean).length}/3`);
      if (o.k === 'evac') rows.push(`${ck} Farmers safe ${st.saved}/${o.count} \u00B7 lost ${st.lost}/${o.lossMax}`);
      if (o.k === 'intercept') rows.push(`${ck} Wagons destroyed ${st.killed}/${o.need} \u00B7 arrived ${st.arrived}/${o.count - o.need}`);
      if (o.k === 'escort') rows.push(`${ck} Wagons delivered ${st.arrived}/${o.need} \u00B7 lost ${st.killed}`);
      if (o.k === 'hold' && R.guards) rows.push(`\u{1F6E1} Barn guards ${R.guards.length - R.guardsDown}/${R.guards.length} \u00B7 enemy muster ${Math.round(R.barnRate * 100)}%`);
      if (o.k === 'hold') rows.push(`${ck} Farms held ${st.owned.filter(Boolean).length}/${o.zones.length}` + (st.idx < o.zones.length && !st.owned[st.idx] ? ` \u00B7 ${o.zones[st.idx].name} ${Math.round(100 * st.held[st.idx] / o.secs)}%` : ''));
      if (o.k === 'defend') rows.push(`${ck} Hold ${o.zone.name} ${fmt(st.left)} \u00B7 enemy ${Math.round(st.enemyT)}/${o.maxEnemy}s`);
      if (o.k === 'rescue') rows.push(`${ck} Free ${o.cages.map(c => c.name).join(', ')}`);
      if (o.k === 'spire') rows.push(`${ck} Shatter the Crystal Spire` + (st.u && !st.u.dead && !st.done ? ` ${Math.round(100 * st.u.hp / st.u.maxHp)}%` + (st.u.untargetable ? ' (shielded until Cline is at half)' : '') : ''));
      if (o.k === 'finale') { const F = S.R && S.R.fin; rows.push(`${ck} March of Doom: ` + (!F ? 'Stage A' : ({ A: 'break the Eastmarch totems', B: 'break the Westreach totems', C: 'bring down Doom', cage: 'break the cage, free Vesper', vesper: 'drive her back', done: 'she escapes' })[F.stage] || '')); }
      if (o.k === 'totem') { const left = (st.totems || []).filter(u => !u.dead && u.hp > 0).length; rows.push(`${ck} Destroy Bone Totems (${(st.totems||[]).length - left}/${(st.totems||[]).length})`); }
      if (o.k === 'boss') rows.push(`${ck} Defeat ${(S.m && S.m.boss && S.m.boss.name) || 'Felix'}` + (R.boss && !R.boss.dead ? ` ${Math.round(100 * R.boss.hp / R.boss.maxHp)}% \u00B7 phase ${R.phase}` : ''));
      if (o.k === 'minerKill') rows.push(`${ck} Enemy miners down: ${Math.min(st.n || 0, o.count)}/${o.count}`);
      if (o.k === 'gold') rows.push(o.solo ? `${ck} Bank ${o.target} gold: ${Math.floor(st.mine || 0)}/${o.target}` : `${ck} Gold ${Math.floor(st.mine || 0)}/${o.target} (enemy ${Math.floor(st.theirs || 0)})`);
      if (o.k === 'survive') rows.push(`${ck} Reinforcements in ${fmt(st.left)}`);
      if (o.k === 'deadline') rows.push(`${ck} Enemy host arrives in ${fmt(st.left)}`);
      if (o.k === 'protect') rows.push(`${ck} Protect: lost ${st.lost || 0}/${o.lossMax}`);
      if (o.k === 'vip') rows.push(`${ck} Escort ${o.name}`);
    }
    if (m.timeLimit) rows.push(`\u23F3 ${fmt(Math.max(0, m.timeLimit - R.t))}`);
    // v39.1 GOALS BANNER: tap to collapse to a tab; auto-pops for ~3s when a goal is checked or a new one appears, then re-collapses
    const sts = Object.values(R.obj), sig = sts.map(st => (st.done ? 1 : st.failed ? 2 : 0) + '' + (st.lost || 0)).join(',') + ':' + rows.length, nowT = performance.now();
    if (R.goalSig !== undefined && sig !== R.goalSig) R.goalPopT = nowT + 3000; R.goalSig = sig;
    const open = !SAVE.goalsMin || nowT < (R.goalPopT || 0), nd = sts.filter(st => st.done).length;
    if (!el.dataset.gb) { el.dataset.gb = 1; el.addEventListener('click', e => { if (!e.target.closest('[data-gb]')) return; SAVE.goalsMin = !SAVE.goalsMin; R.goalPopT = 0; persist(); S.renderHud(); }); }
    el.innerHTML = open ? `<div data-gb="1" class="pointer-events-auto rounded-xl bg-slate-950/80 border border-amber-500/60 px-2 py-1 text-left shadow-xl"><div class="flex justify-between text-[10px] font-black text-amber-300 uppercase tracking-wide"><span>${m.id} \u00B7 ${esc(m.name)}</span><span class="text-slate-400">${SAVE.goalsMin ? '\u25BE' : '\u25B4'}</span></div>${rows.map(r => `<div class="text-[11px] font-bold text-slate-100 leading-snug">${r}</div>`).join('')}</div>`
      : `<div data-gb="1" class="pointer-events-auto inline-block rounded-b-lg bg-slate-950/85 border border-amber-500/60 px-2 py-0.5 text-[10px] font-black text-amber-300 shadow-xl">\u{1F3AF} Goals ${nd}/${sts.length} \u25BE</div>`;
  };
  const fmt = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  // ================================================================== v35.9 ACT 1 STAGED TUTORIAL ENGINE
  // Data-driven: TUT[missionId] = { steps: [...] }. Schema + rules: TUTORIAL_SCHEMA.md. Text lives in TUT_LINES
  // keyed by lineId; every entry below is a PLACEHOLDER until Cut hands over locked lines (S.setTutLines({...})).
  // v35.9: Cut's act1_tutorial_lines.json (69 lines). Missing ids show as [PLACEHOLDER id].
  const TUT_LINES = {
   "tut_p0_goal": "Here's the whole job, lad. Our soldiers march on their own. Get them to that far nexus and break it.",
   "tut_p0_bar": "This rail is the tug-of-war. Blue means we're pushing, red means they are. Keep it blue.",
   "tut_p0_symbols": "Each little mark on the rail is a unit, a miner or a turret. One look tells you who's winning where.",
   "tut_p0_speed": "Too slow? Tap 1x for 2x. Tap it again to come back when it gets busy.",
   "tut_p0_menu": "The ☰ button pauses everything. Restart, the Field Guide and your mission orders all live in there.",
   "tut_p0_sound": "Sound, voices and music switch on and off in that same ☰ menu.",
   "tut_p0_buy": "Pawns come free every wave. Tap ARCHER and archers join the march behind them.",
   "tut_p0_batch": "Tap the card again to batch. Every extra tap adds one more to each wave that card joins.",
   "tut_p0_camera": "Far, Mid and Home jump the view along the lane. Or just drag to look around.",
   "tut_p0_miners": "Workers dig gold. More gold buys more soldiers, so never run short of workers.",
   "tut_p0_zones": "Pick where they dig. SAFE pays little, MID pays better, FAR pays most but sits right under the enemy.",
   "tut_p0_turret": "A turret holds a pad on our side and draws enemies onto itself. It never marches.",
   "tut_p0_stats": "When it's over, the stats screen shows what earned and what cost you. Now go light those lanterns!",
   "tut_p0_fieldguide": "Forget what something does? Open ☰, then the Field Guide. Every unit, combo and symbol you've met is in there.",
   "tut_p0_guide": "Your orders for each fight are in ☰ under Mission Guide: the goal, plus a few hints. Check it any time.",
   "tut_p0_lantern": "That's one lantern lit! March past all three and the crowd gets its show.",
   "tut_m01_roster": "Miners and archers today. Bank the gold, and knock out one of Felix's miners.",
   "tut_m01_archers": "Tap ARCHER. Archers march behind the free pawns and shoot from range.",
   "tut_m01_push": "See his miner digging up the lane? Get archers up there and drop him.",
   "tut_m01_econ": "Miner down! No miner, no gold, no new soldiers. Hit his miners and his army starves.",
   "tut_m02_timing": "One archer at a time just feeds them in. Save up and batch, so a whole group arrives together.",
   "tut_m02_counter_pack": "Big pack coming! Wizards splash crowds. Put fire on it.",
   "tut_m02_counter_brute": "Brute incoming. Magic barely scratches him. Archers wear him down from range.",
   "tut_m02_counter_ranged": "Their archers are fragile. Lead with a brute and run them over.",
   "tut_m02_roster": "Full company today: pawns, archers, wizards and brutes. Learn how they fit together.",
   "tut_m03_roster": "Wizards and archers this time. Let the fire do the work.",
   "tut_m04_roster": "Brutes, archers, wizards, and my Outrider. We'll need every one.",
   "tut_m05_roster": "Hold that beacon. Use your turrets and everything you've learned.",
   "tut_m06_roster": "Every unit we've got. Garrow's in that cage.",
   "tut_m07_roster": "This is it. Felix is waiting. Bring everything.",
   "tut_m01_miners": "Watch your miners, Majesty. They're your income, and Felix knows it.",
   "tut_m01_attack": "A miner's hit! When a miner gets struck, he drops his load and runs home.",
   "tut_m01_why": "Every dropped load is gold you'll never spend. Guard the lane, or dig somewhere safer.",
   "tut_m01_advance": "The lane's ours for now. Send the miners FAR while it lasts; that's where the big loads are.",
   "tut_m01_retreat": "They're pushing back! Pull the miners to MID or SAFE until the line holds again.",
   "tut_m01_killed": "We lost a miner. Buy another, move the rest closer to home, or push the enemy off them. Pick one, fast.",
   "tut_m02_pawns": "Pawns march every wave for free. Put them between the farmers and the fire.",
   "tut_m02_archers": "Tap ARCHER. Archers shoot over the pawns and pick off whatever chases the farmers.",
   "tut_m02_batch": "Tap ARCHER again to double up. Two archers per wave covers twice the road.",
   "tut_m02_combo": "See that? Pawns mark a foe, and archers hit marked foes harder. That's your first combo.",
   "tut_m02_fieldguide": "That combo's in the Field Guide now. ☰, then Field Guide, whenever you need a reminder.",
   "tut_m03_wizard": "Wizards, Majesty. Their fireballs splash, so one shot hurts a whole cluster.",
   "tut_m03_wagon": "Here comes a wagon. Fire-oil burns fast; let the wizards light it up.",
   "tut_m03_crowd": "They're bunching up. That's exactly what a wizard wants.",
   "tut_m03_cover": "Wizards break easily. Keep pawns in front and archers beside them.",
   "tut_m04_brute": "Brutes are slow and tough, and magic barely scratches them. Send them where it's thickest.",
   "tut_m04_combo": "Wizard fire scorches, and brutes hit scorched foes harder. Burn first, then smash.",
   "tut_m04_hero": "My best rider's yours today. A hero comes once per fight and charges straight through the line.",
   "tut_m04_fireline": "Fire-line coming! Pull out of the glowing strip or lose the whole wave.",
   "tut_m04_hold": "You've got the whole company now. Pawns hold, archers mark, wizards burn, brutes break. Take the farm.",
   "tut_m05_pads": "Those glowing pads take turrets. The mill needs every one we can build.",
   "tut_m05_turret": "A turret pulls enemies onto itself and buys the army time.",
   "tut_m05_limits": "A turret alone won't hold, Majesty. It can't march and it can't win. Soldiers do that.",
   "tut_m06_guide": "Lost track of the goal? ☰, then Mission Guide. Garrow's cage is the target.",
   "tut_m06_cagehint": "Garrow's locked in that wagon. Get troops on it and keep it clear for three seconds. That breaks the lock.",
   "tut_m06_freed": "Garrow's free! His Cavalier fights under his own name now.",
   "tut_m06_counter": "They're beating us the same way every time. Mix in something they can't handle.",
   "tut_m07_shield": "His nexus is shielded while Felix stands. Break Felix first, then the walls.",
   "tut_m07_phase2": "He's falling back to the second line. He's hurt, but he'll hit harder now.",
   "tut_m07_phase3": "Last stand, Majesty. One more break and he's done.",
   "tut_m07_splash": "Careful near their nexus. When it's hit, the blast catches anything close.",
   "tip_pawn": "Pawns: free every wave, they hold the front. Weak alone.",
   "tip_archer": "Archers: hit hard from range. Fragile, so keep pawns in front.",
   "tip_wizard": "Wizards: fireballs splash crowds. Fragile, and slow to fire.",
   "tip_brute": "Brutes: slow and tough, they shrug off magic. Archers wear them down.",
   "tip_worker": "Workers: mine gold, and run home when hit. Farther mines pay more.",
   "tip_cavalier": "The Cavalier: one per fight. He charges straight through the line.",
   "tip_turret": "Turrets: hold a pad and taunt nearby foes. They never march.",
   "fg_pawn": "Pawn. Free with every wave. Holds the front and marks foes for archers. Weak against wizard splash.",
   "fg_archer": "Archer. Ranged damage from behind the pawns, bonus damage to marked foes. Dies fast if reached.",
   "fg_wizard": "Wizard. Splash fireballs that scorch. Best against crowds, worst against brutes.",
   "fg_brute": "Brute. Slow, high health, resists magic. Hits scorched foes harder.",
   "fg_worker": "Worker. Mines gold at SAFE, MID or FAR. Drops its load and flees when hit.",
   "fg_hero": "Hero. One per match. The Cavalier charges through the enemy line.",
   "fg_combo_pawn_archer": "Pawn + Archer: pawns mark foes, and archers deal extra damage to marked foes.",
   "fg_combo_wizard_brute": "Wizard + Brute: wizards scorch foes, and brutes hit scorched foes harder.",
   "fg_turret": "Turret. Built on a pad near your side and taunts nearby enemies. Doesn't march, can't win alone.",
   "fg_bar": "Tug-of-war bar. Shows where the fighting is. More blue means you're pushing toward their nexus.",
   "fg_bar_symbols": "Bar symbols. Each mark is a unit, worker or turret at its spot in the lane.",
   "fg_ctl_speed": "Speed. Tap 1x / 2x to switch game speed.",
   "fg_ctl_menu": "Menu ☰. Pauses the game. Restart, sound, voices, music, the Field Guide and the Mission Guide.",
   "fg_ctl_camera": "Camera. Far, Mid and Home jump the view; drag to look around.",
   "fg_ctl_zones": "Mine zones. SAFE 10g, MID 50g, FAR 180g per trip. The farther the mine, the closer the enemy.",
   "fg_ctl_batch": "Batching. Tap a card again to add one more of that unit to every wave it joins."
  };
  const line = id => TUT_LINES[id] || ('[PLACEHOLDER ' + id + ']');
  S.TUT_LINES = TUT_LINES; S.setTutLines = o => Object.assign(TUT_LINES, o || {});
  // Steps run in order. trigger: {k:'time',t} mission secs | {k:'delay',t} secs after previous step | {k:'event',e} | {k:'cond',c,v}
  //  forceAfter + force: if the trigger hasn't happened that long after the previous step, do the force once.
  //  pause: true (freeze) | 'slow' | false. point: CSS selector | {unit:type, team} | {node:'FAR'}. Resume on tap.
  const TUT = {
    P0: { steps: [
      { id: 'goal', line: 'tut_p0_goal', speaker: 'Garrow', voiced: true, trigger: { k: 'time', t: 1.5 }, pause: true, point: '#hud-strip' },
      { id: 'bar', line: 'tut_p0_bar', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 2 }, pause: true, point: '#tension-rail' },
      { id: 'symbols', line: 'tut_p0_symbols', speaker: 'Garrow', trigger: { k: 'delay', t: 0.5 }, pause: true, point: '#rail-glyph-layer' },
      { id: 'speed', line: 'tut_p0_speed', speaker: 'Garrow', trigger: { k: 'delay', t: 2 }, pause: true, point: '#btn-speed' },
      { id: 'menu', line: 'tut_p0_menu', speaker: 'Garrow', trigger: { k: 'delay', t: 0.5 }, pause: true, point: '#btn-pause' },
      { id: 'fieldguide', line: 'tut_p0_fieldguide', speaker: 'Garrow', trigger: { k: 'delay', t: 0.5 }, pause: true, point: '#btn-pause' },   // Cut: #btn-fieldguide -> lives in the ☰ menu (#pm-guide)
      { id: 'guide', line: 'tut_p0_guide', speaker: 'Garrow', trigger: { k: 'delay', t: 0.5 }, pause: true, point: '#btn-pause' },             // Cut: #btn-guide -> ☰ menu (#pm-mission)
      { id: 'sound', line: 'tut_p0_sound', speaker: 'Garrow', trigger: { k: 'delay', t: 0.5 }, pause: true, point: '#btn-pause' },
      { id: 'buy', line: 'tut_p0_buy', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 2 }, pause: true, point: '#btn-buy-archer' },
      { id: 'batch', line: 'tut_p0_batch', speaker: 'Garrow', trigger: { k: 'event', e: 'unitBought' }, forceAfter: 25, pause: true, point: '#btn-buy-archer' },
      { id: 'camera', line: 'tut_p0_camera', speaker: 'Garrow', trigger: { k: 'delay', t: 3 }, pause: true, point: '#snap-far' },
      { id: 'miners', line: 'tut_p0_miners', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 3 }, pause: true, point: '#btn-buy-worker' },
      { id: 'zones', line: 'tut_p0_zones', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 1 }, pause: true, point: '#node-mid' },
      { id: 'turret', line: 'tut_p0_turret', speaker: 'Garrow', trigger: { k: 'delay', t: 4 }, pause: true, point: '#btn-buy-turret' },
      { id: 'lantern', line: 'tut_p0_lantern', speaker: 'Garrow', voiced: true, trigger: { k: 'event', e: 'lanternLit' }, forceAfter: 60, pause: 'slow' },
      { id: 'stats', line: 'tut_p0_stats', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 4 }, pause: 'slow' }
    ] },
    M01: { steps: [   // v38.3 Ian: archer training (gold + 1 enemy miner)
      { id: 'roster', line: 'tut_m01_roster', speaker: 'Garrow', roster: true, trigger: { k: 'time', t: 1 }, pause: true },
      { id: 'miners', line: 'tut_m01_miners', speaker: 'Garrow', voiced: true, trigger: { k: 'time', t: 4 }, pause: true, point: { unit: 'worker', team: 'blue' } },
      { id: 'archers', line: 'tut_m01_archers', speaker: 'Garrow', trigger: { k: 'delay', t: 2 }, pause: true, point: '#btn-buy-archer' },
      { id: 'attack', line: 'tut_m01_attack', speaker: 'Garrow', voiced: true, trigger: { k: 'event', e: 'workerHit' }, forceAfter: 25, force: { k: 'attackMiner' }, pause: 'slow', point: { unit: 'worker', team: 'blue', hit: true } },
      { id: 'why', line: 'tut_m01_why', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 0.3 }, pause: true, point: '#node-safe' },
      { id: 'push', line: 'tut_m01_push', speaker: 'Garrow', trigger: { k: 'delay', t: 6 }, force: { k: 'redMiner' }, forceAfter: 0.1, pause: true, point: { unit: 'worker', team: 'red' } },
      { id: 'econ', line: 'tut_m01_econ', speaker: 'Garrow', trigger: { k: 'event', e: 'redMinerKilled' }, pause: 'slow' }
    ] },
    M02: { steps: [   // v38.3 Ian: main tutorial: batching/timing, combos, counters
      { id: 'roster', line: 'tut_m02_roster', speaker: 'Garrow', roster: true, trigger: { k: 'time', t: 1 }, pause: true },
      { id: 'pawns', line: 'tut_m02_pawns', speaker: 'Garrow', voiced: true, trigger: { k: 'time', t: 4 }, pause: true, point: { unit: 'pawn', team: 'blue' } },
      { id: 'archers', line: 'tut_m02_archers', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 1 }, pause: true, point: '#btn-buy-archer' },
      { id: 'timing', line: 'tut_m02_timing', speaker: 'Garrow', trigger: { k: 'delay', t: 4 }, pause: true, point: '#btn-buy-archer' },
      { id: 'batch', line: 'tut_m02_batch', speaker: 'Garrow', trigger: { k: 'event', e: 'batched' }, forceAfter: 12, pause: 'slow', point: '#btn-buy-archer' },
      { id: 'combo', line: 'tut_m02_combo', speaker: 'Garrow', voiced: true, trigger: { k: 'event', e: 'comboHit' }, forceAfter: 12, pause: 'slow' },
      { id: 'wizard', line: 'tut_m03_wizard', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 3 }, pause: true, point: '#btn-buy-wizard' },
      { id: 'pack', line: 'tut_m02_counter_pack', speaker: 'Garrow', trigger: { k: 'event', e: 'redPack' }, forceAfter: 15, force: { k: 'enemyPush', n: 5 }, pause: 'slow', point: '#btn-buy-wizard' },
      { id: 'brute', line: 'tut_m04_brute', speaker: 'Garrow', voiced: true, trigger: { k: 'delay', t: 3 }, pause: true, point: '#btn-buy-brute' },
      { id: 'wbcombo', line: 'tut_m04_combo', speaker: 'Garrow', voiced: true, trigger: { k: 'event', e: 'scorchHit' }, forceAfter: 12, pause: 'slow' },
      { id: 'cbrute', line: 'tut_m02_counter_brute', speaker: 'Garrow', trigger: { k: 'event', e: 'redBrute' }, forceAfter: 10, force: { k: 'enemyUnit', t: 'brute' }, pause: 'slow', point: '#btn-buy-archer' },
      { id: 'cranged', line: 'tut_m02_counter_ranged', speaker: 'Garrow', trigger: { k: 'event', e: 'redRanged' }, forceAfter: 8, pause: 'slow', point: '#btn-buy-brute' },
      { id: 'fieldguide', line: 'tut_m02_fieldguide', speaker: 'Garrow', trigger: { k: 'delay', t: 3 }, pause: false, point: '#btn-pause' }
    ] },
    M03: { steps: [   // v38.3 minimal: roster + one hint
      { id: 'roster', line: 'tut_m03_roster', speaker: 'Garrow', voiced: true, roster: true, trigger: { k: 'time', t: 1 }, pause: true },   // v36.4 roster briefing,
      { id: 'wagon', line: 'tut_m03_wagon', speaker: 'Garrow', voiced: true, trigger: { k: 'cond', c: 'time', v: 20 }, pause: 'slow' }
    ] },
    M04: { steps: [   // v38.3 minimal: roster + one hint
      { id: 'roster', line: 'tut_m04_roster', speaker: 'Garrow', voiced: true, roster: true, trigger: { k: 'time', t: 1 }, pause: true },   // v36.4 roster briefing,
      { id: 'fireline', line: 'tut_m04_fireline', speaker: 'Rufus', voiced: true, trigger: { k: 'event', e: 'firelineWarn' }, forceAfter: 30, pause: 'slow' }
    ] },
    M05: { steps: [   // v38.3 minimal: roster + one hint
      { id: 'roster', line: 'tut_m05_roster', speaker: 'Vesper', voiced: true, roster: true, trigger: { k: 'time', t: 1 }, pause: true },   // v36.4 roster briefing,
      { id: 'pads', line: 'tut_m05_pads', speaker: 'Rufus', voiced: true, trigger: { k: 'time', t: 3 }, pause: true, point: { pad: 'blue' } }
    ] },
    M06: { steps: [   // v38.3 minimal: roster + one hint
      { id: 'roster', line: 'tut_m06_roster', speaker: 'Rufus', voiced: true, roster: true, trigger: { k: 'time', t: 1 }, pause: true },   // v36.4 roster briefing,
      { id: 'freed', line: 'tut_m06_freed', speaker: 'Rufus', voiced: true, trigger: { k: 'event', e: 'cageFreed' }, forceAfter: 150, force: { k: 'freeCage' }, pause: true },   // v36.0.1: hint at 150s, staged rescue 15s later
    ] },
    M07: { steps: [   // v38.3 minimal: roster + one hint
      { id: 'roster', line: 'tut_m07_roster', speaker: 'Garrow', voiced: true, roster: true, trigger: { k: 'time', t: 1 }, pause: true },   // v36.4 roster briefing,
      { id: 'shield', line: 'tut_m07_shield', speaker: 'Garrow', voiced: true, trigger: { k: 'time', t: 3 }, pause: true }
    ] }
  };
  S.heroLabel = k => (S.m && S.m.playerNecro) ? (HEROX[k] ? HEROX[k].name : 'Acolyte') :   // v39.20 no more Death Rider
    k === 'cavalier' ? (S.m && (S.m.heroTrial || S.m.id === 'M04')) ? 'Garrow\u2019s Outrider' : (won('M06') || (S.m && S.m.id === 'M06' && S.R && Object.values(S.R.obj).some(st => st.cages && st.cages.every(c => c.freed))) ? 'General Garrow' : 'Garrow\u2019s Outrider') : null;
  S.TUT = TUT; const TUT_VO = S.TUT_VO = { tut_m05_roster: true, tut_m05_limits: true };
  for (const k in CH23) { const r = CH23[k].roster; if (!r || TUT[k]) continue; TUT_LINES[r[1]] = r[2]; if (r[3]) TUT_VO[r[1]] = true;   // v38.1 roster briefings
    TUT[k] = { steps: [{ id: 'roster', line: r[1], speaker: r[0] === 'Emberquill' ? 'Ember Quill' : r[0], voiced: r[3], roster: true, trigger: { k: 'time', t: 1 }, pause: true }] }; }   // v36.6 Cut's Vesper VO -> assets/vo/<lineId>.m4a
  const blueWorkers = () => state.units.filter(u => !u.dead && u.team === 'blue' && u.type === 'worker');
  const lineFrac = () => { const y = calculateBattlelineY(), b = state.cores.blue.y, r = state.cores.red.y; return (b - y) / (b - r); };   // 0 = at our nexus, 1 = at theirs
  const EV = {   // polled each frame; the first true starts the step
    workerHit: () => S.T.workerHit,
    redMinerKilled: () => Object.values(S.R.obj).some(st => st.o.k === 'minerKill' && st.n > 0),   // v38.3
    redPack: () => state.units.filter(u => !u.dead && u.team === 'red' && u.type !== 'worker' && !u.story && u.y > state.cores.red.y + 200).length >= 5,
    redBrute: () => state.units.some(u => !u.dead && u.team === 'red' && u.type === 'brute'),
    redRanged: () => state.units.some(u => !u.dead && u.team === 'red' && (u.type === 'archer' || u.type === 'wizard')),
    unitBought: () => (state.blueCadence.archers + state.blueCadence.wizards + state.blueCadence.brutes) > 0,
    batched: () => Math.max(state.blueCadence.archers, state.blueCadence.wizards, state.blueCadence.brutes) >= 2,
    turretBuilt: () => state.turretPads.some(p => p.team === 'blue' && p.turret && !p.turret.dead),
    workerKilled: () => S.T.workerKilled,
    comboHit: () => !!(S.R && S.R.tComboHit), scorchHit: () => !!(S.R && S.R.tScorchHit),
    lanternLit: () => Object.values(S.R.obj).some(st => st.lit && st.lit.some(Boolean)),
    cageFreed: () => Object.values(S.R.obj).some(st => st.cages && st.cages.some(c => c.freed)),
    bossPhase2: () => Math.max(S.R.phase || 0, S.R.bossFlee || 0) >= 2, bossPhase3: () => Math.max(S.R.phase || 0, S.R.bossFlee || 0) >= 3,   // v36.0: fire as he flees, not only on rally
    turretDown: () => S.R.turretsLost > 0,
    heroDeployed: () => state.units.some(u => !u.dead && u.team === 'blue' && u.type === 'cavalier'),
    firelineWarn: () => (S.R.hazards || []).some(h => h && h.lines.some(l => l.warn > 0)),
    farZone: () => { const b = $('node-far'); return !!b && b.getAttribute('aria-pressed') === 'true'; }
  };
  const COND = {   // {k:'cond', c, v}
    gold: v => state.blueGold >= v, workers: v => blueWorkers().length >= v, time: v => S.R.t >= v,
    pushing: v => lineFrac() > 0.55 && S.R.t >= (v || 0), pushedBack: v => lineFrac() < 0.42 && S.R.t >= (v || 0),
    event: v => !!(EV[v] && EV[v]())
  };
  const FORCE = {
    attackMiner() {   // spawn one enemy pawn right next to the miner that is farthest up the lane
      const ws = blueWorkers().sort((a, b) => a.y - b.y); let w = ws[0];
      if (!w) { spawnWorker('blue', 'MID'); return; }
      const u = spawnUnit('pawn', 'red', 'C', 0); u.x = w.x + 18; u.y = w.y - 50; u.tutForced = true;
    },
    enemyPush(f) { for (let i = 0; i < (f.n || 3); i++) { const u = spawnUnit('pawn', 'red', 'C', 0); u.y += i * 12; u.tutForced = true; } },
    killMiner() {   // a forced miner death: one enemy pawn finishes the farthest miner
      const w = blueWorkers().sort((a, b) => a.y - b.y)[0]; if (!w) return;
      const u = spawnUnit('pawn', 'red', 'C', 0); u.x = w.x + 18; u.y = w.y - 30; u.tutForced = true; dealDamage(w, w.hp + 1, u, 'physical');
    },
    spawnWorker() { spawnWorker('blue', 'MID'); },
    redMiner() { if (!state.units.some(u => !u.dead && u.team === 'red' && u.type === 'worker')) spawnWorker('red', 'MID'); },   // v38.3 M01: make sure a reachable miner exists
    enemyUnit(f) { const u = spawnUnit(f.t || 'pawn', 'red', 'C', 0); u.tutForced = true; },
    freeCage() {   // v36.0.1: point at Garrow's wagon with how-to; if still caged 15s later, stage the rescue (clear the guards, free him)
      const st = Object.values(S.R.obj).find(s => s.cages); if (!st) return; const cg = st.cages.find(c => !c.freed); if (!cg) return;
      const T = S.T; T.box = true; const ps = state.paused; state.paused = true;
      tipBox('Rufus', line('tut_m06_cagehint'), unitPoint({ at: cg.u }), 'cagehint', () => { state.paused = ps; T.box = false; T.log.push('cagehint'); });
      T.stageAt = T.since + 15; T.stageCage = cg;
    },
    camera(f) { const b = $('snap-' + (f.v || 'mid')); if (b) b.click(); }
  };
  S.tutForce = FORCE; S.tutEvents = EV; S.tutConds = COND;
  // On unless the player switched it off; a replay of a mission already won always runs with tutorials OFF.
  const tipsOn = () => !(typeof SETTINGS !== 'undefined' && SETTINGS.tutTips === false);
  S.tipsOn = tipsOn;
  S.setTips = on => { SETTINGS.tutTips = !!on; try { localStorage.setItem('rb-settings', JSON.stringify(SETTINGS)); } catch (e) {} };
  function tutStart(m) {
    const replay = won(m.id), data = m.tutorial === false ? null : (m.tutorial || TUT[m.id]);
    const full = tipsOn() && !replay && !!data;
    // v36.4: the roster briefing (why cards are locked) shows even with Tutorial tips Off; skipped only on replays with tips Off
    const steps = data ? (full ? data.steps : (replay && !tipsOn()) ? [] : data.steps.filter(s => s.roster)) : [];
    S.T = { on: steps.length > 0, full, tipsOn: tipsOn(), replay, steps, i: 0, since: 0, forced: false, workerHit: false, box: false, log: [] };
  }
  function tutTick(dt) {
    const T = S.T; if (!T) return;
    const ws = blueWorkers();
    if (!T.workerHit && ws.some(w => w.workerState === 'FLEEING')) T.workerHit = true;
    if (T.wk && T.wk.some(w => w.dead || !state.units.includes(w))) T.workerKilled = true;
    T.wk = ws;
    if (T.tipsOn) firstTips();
    if (!T.on || T.box || T.i >= T.steps.length) return;
    const st = T.steps[T.i], tr = st.trigger || { k: 'delay', t: 0 }; T.since += dt;
    if (T.stageCage && T.since >= T.stageAt) { const cg = T.stageCage; T.stageCage = null;
      if (!cg.freed) { state.units.forEach(u => { if (u.team === 'red' && !u.dead && !u.story && Math.hypot(u.x - cg.u.x, u.y - cg.u.y) < 90) u.y = Math.max(0, u.y - 160); }); cg.prog = 3.5; cg.staged = true; T.log.push('stage:freed'); } }
    let go = tr.k === 'time' ? S.R.t >= tr.t : tr.k === 'delay' ? T.since >= tr.t : tr.k === 'event' ? !!(EV[tr.e] && EV[tr.e]()) : tr.k === 'cond' ? !!(COND[tr.c] && COND[tr.c](tr.v)) : true;
    if (!go && st.forceAfter != null && T.since >= st.forceAfter && !T.forced) { T.forced = true; if (st.force && FORCE[st.force.k]) FORCE[st.force.k](st.force); else go = !st.force; T.log.push('force:' + st.id); }
    if (!go && T.since >= (st.forceAfter != null ? st.forceAfter + 20 : 1e9)) go = true;   // safety: never stall the script
    if (go) showStep(st);
  }
  function unitPoint(p) {
    const list = p.at ? [p.at] : state.units.filter(u => !u.dead && u.type === p.unit && (!p.team || u.team === p.team) && (!p.hit || u.workerState === 'FLEEING'));
    const u = list.sort((a, b) => a.y - b.y)[0] || state.units.find(u => !u.dead && u.type === p.unit); if (!u) return null;
    const c = document.getElementById('gameCanvas'), rc = c.getBoundingClientRect(), s = rc.width / WORLD_W;
    const vh = rc.height / s; state.targetCameraY = state.cameraY = Math.max(0, Math.min(WORLD_H - vh, (isFlipped() ? WORLD_H - u.y : u.y) - vh / 2)); try { render(); } catch (e) {}
    const wx = isFlipped() ? WORLD_W - u.x : u.x, wy = isFlipped() ? WORLD_H - u.y : u.y;
    const x = rc.left + wx * s, y = rc.top + (wy - state.cameraY) * s; return { left: x - 28, top: y - 28, width: 56, height: 56 };
  }
  function showStep(st) {
    const T = S.T; T.box = true;
    const prevSpeed = state.timeSpeed;
    if (st.pause === 'slow') state.timeSpeed = 0.25; else if (st.pause !== false) state.paused = true;
    T.log.push(st.id);
    let r = null;
    if (typeof st.point === 'string') { const e = document.querySelector(st.point); if (e) r = e.getBoundingClientRect(); }
    else if (st.point && st.point.unit) r = unitPoint(st.point);
    else if (st.point && st.point.pad) { const pd = state.turretPads.find(p => p.team === st.point.pad); if (pd) r = unitPoint({ at: pd }); }
    else if (st.point && st.point.node) { const e = $('node-' + st.point.node.toLowerCase()); if (e) r = e.getBoundingClientRect(); }
    let vo = null;   // v37.3: through VO queue (story prio) — voice hook: Cut's <lineId>.m4a in assets/vo/, enabled per id via Story.TUT_VO[lineId] = true (or 'file.m4a')
    if (st.voiced && TUT_VO[st.line] && !S.voMuted()) vo = voSay(typeof TUT_VO[st.line] === 'string' ? TUT_VO[st.line] : st.line + '.m4a', 3);
    tipBox(st.speaker || 'Garrow', line(st.line), r, st.id, () => { if (vo && !vo.fin) voEnd(vo, 'stopped');
      if (st.pause === 'slow') state.timeSpeed = prevSpeed; else if (st.pause !== false) state.paused = false;
      T.box = false; T.i++; T.since = 0; T.forced = false;
    });
  }
  // dialogue/tip box under the safe area; ring + dim around the pointed element; tap anywhere to resume
  function tipBox(who, text, r, id, done) {
    let el = $('rb-tut'); if (!el) { el = document.createElement('div'); el.id = 'rb-tut'; el.className = 'fixed inset-0 z-[75]'; document.body.appendChild(el); }
    const ring = r ? `<div id="rb-tut-ring" class="absolute rounded-xl border-4 border-amber-300 pointer-events-none" style="left:${r.left - 6}px;top:${r.top - 6}px;width:${r.width + 12}px;height:${r.height + 12}px;box-shadow:0 0 0 9999px rgba(0,0,0,.5);animation:rbtut 1s ease-in-out infinite"></div>
      <div class="absolute pointer-events-none text-3xl" style="left:${r.left + r.width / 2 - 12}px;top:${r.top + r.height + 6}px;animation:rbtut 1s infinite">\u261D\uFE0F</div>` : '<div class="absolute inset-0 bg-black/45"></div>';
    const low = r && r.top < window.innerHeight * 0.45;
    el.innerHTML = ring + `<div data-tut="${esc(id)}" class="absolute left-1/2 -translate-x-1/2 w-[92%] max-w-sm flex gap-2 items-start bg-white text-slate-900 rounded-2xl border-[3px] border-slate-900 shadow-2xl p-2" style="${low ? 'bottom:calc(var(--sab, 0px) + 150px)' : 'top:calc(var(--sat, 0px) + 64px)'}">
      <div class="shrink-0 flex flex-col items-center">${portraitHtml(who, 52)}<div class="mt-0.5 px-1.5 rounded bg-amber-400 text-[9px] font-black uppercase">${esc(who)}</div></div>
      <div class="flex-1 text-[13px] font-bold leading-snug">${esc(text)}<div class="text-right text-[10px] text-slate-500 font-black mt-1">tap to continue \u25B6</div></div></div>
      <style>@keyframes rbtut{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}</style>`;
    el.classList.remove('hidden');
    setTimeout(() => { el.onclick = e => { e.stopPropagation(); el.onclick = null; el.classList.add('hidden'); el.innerHTML = ''; done(); }; }, 250);
  }
  // first-time tips: one line the first time each unit type shows up on the field; stored in SAVE.seen ('tip:type')
  const TIP_TYPES = ['pawn', 'archer', 'wizard', 'brute', 'worker', 'cavalier'];
  function firstTips() {
    const T = S.T; if ((T.tipT = (T.tipT || 0) - 1) > 0) return; T.tipT = 20;
    let k = null;
    for (const t of TIP_TYPES) if (!SAVE.seen.includes('tip:' + t) && state.units.some(u => !u.dead && u.type === t && !u.story)) { k = t; break; }
    if (!k && !SAVE.seen.includes('tip:turret') && state.turretPads.some(p => p.turret && !p.turret.dead)) k = 'turret';
    if (!k) return;
    SAVE.seen.push('tip:' + k); persist(); (T.tips = T.tips || []).push(k);
    let el = $('rb-tip'); if (!el) { el = document.createElement('div'); el.id = 'rb-tip'; el.className = 'fixed left-1/2 -translate-x-1/2 z-[61] pointer-events-none w-[86%] max-w-sm'; el.style.top = 'calc(var(--sat, 0px) + 168px)'; document.body.appendChild(el); }
    el.innerHTML = `<div class="rounded-xl bg-slate-900/90 border border-amber-400 text-amber-100 text-[12px] font-bold px-3 py-1.5 text-center shadow-xl">\u{1F4A1} ${esc(line('tip_' + k))}</div>`;
    el.classList.remove('hidden'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.add('hidden'), 4500);
  }
  S.tutStart = tutStart; S.tutTick = tutTick;
  S.tutStop = () => { const T = S.T; if (T && T.box) { state.paused = false; } ['rb-tut', 'rb-tip'].forEach(i => { const e = $(i); if (e) { e.classList.add('hidden'); e.innerHTML = ''; } }); S.lastT = T; S.T = null; };

  // ---- Field Guide + Mission guide (Options and the in-match menu)
  const GUIDE = [
    ['Units', [['\u{1F5E1}', 'Pawn', 'fg_pawn'], ['\u{1F3F9}', 'Archer', 'fg_archer'], ['\u{1F52E}', 'Wizard', 'fg_wizard'], ['\u{1F4AA}', 'Brute', 'fg_brute'], ['\u26CF', 'Worker', 'fg_worker'], ['\u{1F40E}', 'Hero', 'fg_hero']]],
    ['Combo pairs', [['\u{1F5E1}+\u{1F3F9}', 'Pawn + Archer', 'fg_combo_pawn_archer'], ['\u{1F52E}+\u{1F4AA}', 'Wizard + Brute', 'fg_combo_wizard_brute']]],
    ['Turrets', [['\u{1F3F0}', 'Turret', 'fg_turret']]],
    ['Tug-of-war bar', [['\u2195', 'The bar', 'fg_bar'], ['\u2022', 'Bar symbols', 'fg_bar_symbols']]],
    ['Controls', [['2x', 'Game speed', 'fg_ctl_speed'], ['\u2630', 'Menu / pause', 'fg_ctl_menu'], ['\u{1F3A5}', 'Camera Far / Mid / Home', 'fg_ctl_camera'], ['\u26CF', 'Mine zones', 'fg_ctl_zones'], ['\u00D7N', 'Batching', 'fg_ctl_batch']]]
  ];
  S.GUIDE = GUIDE;
  function overlay(id, title, html) {
    let el = $(id); if (!el) { el = document.createElement('div'); el.id = id; el.className = 'fixed inset-0 z-[90] bg-black/90 flex flex-col items-center p-4 overflow-y-auto'; document.body.appendChild(el); }
    el.style.paddingTop = 'calc(var(--sat, 0px) + 16px)'; el.style.paddingBottom = 'calc(var(--sab, 0px) + 16px)';
    el.innerHTML = `<div class="w-full max-w-sm"><h2 class="text-xl font-black text-amber-300 uppercase tracking-wider text-center mb-2">${title}</h2>${html}
      <button data-close class="w-full mt-3 py-3 rounded-xl bg-amber-500 text-slate-950 font-black text-sm uppercase">Close</button></div>`;
    el.classList.remove('hidden'); el.querySelector('[data-close]').onclick = () => el.classList.add('hidden');
    return el;
  }
  S.openGuide = () => overlay('rb-guide', '\u{1F4D6} Field Guide', GUIDE.map(([h, rows]) => `<div class="text-[11px] font-black text-slate-300 uppercase mt-2 mb-1">${h}</div>` + rows.map(([ic, nm, lid]) =>
    `<div data-line="${lid}" class="flex gap-2 items-start rounded-lg bg-slate-800/90 border border-slate-700 p-2 mb-1"><div class="w-9 shrink-0 text-center text-lg">${ic}</div><div class="text-[12px] text-slate-100 leading-snug"><b class="text-amber-200">${nm}</b><br>${esc(line(lid))}</div></div>`).join('')).join(''));
  S.openMissionGuide = () => {
    const m = S.m; if (!m) return;
    const g = m.guide || {}, goal = g.goal ? line(g.goal) : m.brief, hints = g.hints ? g.hints.map(line) : (m.tips || []);
    overlay('rb-mguide', '\u{1F3AF} Mission guide', `<div class="rounded-xl bg-slate-800/90 border border-slate-700 p-3 text-left"><div class="text-amber-200 font-black text-sm">${esc(m.name)}</div>
      <div class="text-[12px] text-slate-100 mt-1">${esc(goal)}</div>${hints.length ? '<ul class="mt-2 text-[11px] text-slate-300 list-disc pl-4">' + hints.map(h => `<li>${esc(h)}</li>`).join('') + '</ul>' : ''}
      <div class="text-[10px] text-slate-400 mt-2">Stars: ${m.stars.map(esc).join(' \u00B7 ')}</div></div>`);
  };
  S.menuExtras = () => `<div class="grid grid-cols-2 gap-2"><button id="pm-guide" class="w-full py-3 rounded-xl font-black text-xs uppercase bg-slate-800 text-slate-100 active:scale-95">\u{1F4D6} Field Guide</button>` +
    (S.active && S.m ? `<button id="pm-mission" class="w-full py-3 rounded-xl font-black text-xs uppercase bg-slate-800 text-slate-100 active:scale-95">\u{1F3AF} Mission guide</button>` : '') + '</div>';
  S.bindMenu = () => { const a = $('pm-guide'), b = $('pm-mission'); if (a) a.onclick = S.openGuide; if (b) b.onclick = S.openMissionGuide; };
  // v39.25 tester tools (Options). Gated by window.DEV_TOOLS — one flag, next to APP_VERSION in index.html.
  const DEV = () => !!(typeof window !== 'undefined' && window.DEV_TOOLS);
  const WIPE_KEYS = ['rb-settings', 'rb.voMute', 'rb.resume', 'evermarch.rcdev', 'rb-answer'];
  function allUnlockKeys() {
    const keys = new Set(['pawn:sword', 'pawn:mace', 'pawn:hammer', 'pawn:shield', 'archer:short', 'archer:long', 'archer:flame', 'archer:hunting', 'brute:base', 'brute:light', 'brute:heavy', 'brute:spiked', 'wizard:battle', 'wizard:priest', 'wizard:banner', 'worker', 'turret', 'hero:cavalier', 'hero:wren', 'hero:torvald', 'hero:quill', 'army:green', 'army:yellow', 'army:silver', 'map:farmland', 'map:swamp', 'map:pass', 'map:library', 'region:eastmarch', 'region:westreach', 'region:northcrag', 'region:southmire', 'power:fallback', 'power:rush', 'power:shieldwall']);
    for (const id of Object.keys(M)) (M[id].unlock || []).forEach(u => keys.add(u));
    (typeof ARMORY !== 'undefined' ? ARMORY : []).forEach(a => keys.add(a.k));
    return [...keys];
  }
  S.devUnlockAll = function () {   // reversible via Start fresh
    if (!DEV()) return false;
    const missions = {};
    Object.keys(M).forEach(id => { missions[id] = { wins: 1, stars: 3, plays: 1, best: 0, starSet: [true, true, true] }; });
    const up = {};
    Object.keys(REGIONS).forEach(rk => { up[rk] = { mines: 3, walls: 3, barracks: 3, hall: 3 }; });
    SAVE = migrate(Object.assign({}, SAVE, { missions, unlocks: allUnlockKeys(), gold: Math.max(SAVE.gold || 0, 9999), xp: Math.max(SAVE.xp || 0, 5000), replayStory: true, cineAll: true, vh: [1, 2, 3, 4, 5], up, a3v: 5 }));
    persist();
    return true;
  };
  S.devStartFresh = function (opts) {   // brand-new player: wipe story save + settings
    if (!DEV()) return false;
    SAVE = freshSave(); persist();
    WIPE_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    try { localStorage.removeItem('rb.resume'); } catch (e) {}
    if (!(opts && opts.reload === false)) {
      try { location.reload(); } catch (e) {}
    }
    return true;
  };
  S.missionOpen = missionOpen;
  function injectTutOptions() {
    const done = $('settings-done'); if (!done || $('set-tut-row')) return;
    const row = document.createElement('div'); row.id = 'set-tut-row'; row.className = 'w-full max-w-xs mt-3 grid grid-cols-2 gap-2 shrink-0';
    row.innerHTML = `<button id="set-tut" class="py-3 rounded-xl border-2 border-slate-600 font-black text-[11px] uppercase text-slate-100"></button><button id="set-guide" class="py-3 rounded-xl bg-slate-700 font-black text-[11px] uppercase text-slate-100">\u{1F4D6} Field Guide</button>
      <p class="col-span-2 text-[10px] text-slate-400 leading-snug">Tutorial tips: staged lessons in Act 1 and first-time unit tips. Replays of missions you already won always skip the lessons.</p>`;
    done.before(row);
    const paint = () => { const b = $('set-tut'), on = tipsOn(); b.textContent = 'Tutorial tips: ' + (on ? 'On' : 'Off'); b.classList.toggle('bg-amber-500', on); b.classList.toggle('text-slate-950', on); b.classList.toggle('bg-slate-900', !on); };
    $('set-tut').onclick = () => { S.setTips(!tipsOn()); paint(); }; $('set-guide').onclick = S.openGuide; paint();
    injectTesterOptions(done);
  }
  function injectTesterOptions(done) {
    if ($('set-ver')) return;
    const modal = $('modal-settings'), h2 = modal && modal.querySelector('h2');
    const ver = document.createElement('button');
    ver.id = 'set-ver'; ver.type = 'button';
    ver.className = 'w-full max-w-xs mb-3 py-2 text-[11px] font-black tracking-wide text-amber-300/90 uppercase';
    ver.textContent = 'BETA ' + (window.APP_VERSION || '');
    if (h2) h2.after(ver); else done.before(ver);
    if (!DEV()) { ver.style.pointerEvents = 'none'; return; }
    ver.title = 'Tap 5 times to show tester tools';
    const box = document.createElement('div');
    box.id = 'set-tester'; box.className = 'hidden w-full max-w-xs mt-3 shrink-0 text-left';
    box.innerHTML = `<div class="rounded-xl border-2 border-amber-400 bg-slate-900/95 p-3">
        <div class="text-[11px] font-black uppercase text-amber-300 tracking-wider mb-1">Tester</div>
        <p class="text-[10px] text-slate-300 leading-snug mb-2">For tests and demos. Unlock all opens every mission, act, hero, unit, and skirmish option. Start fresh wipes everything back to a new game.</p>
        <button id="set-unlock" class="w-full py-3 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs uppercase mb-2">Unlock all</button>
        <button id="set-fresh" class="w-full py-3 rounded-xl bg-rose-600 text-white font-black text-xs uppercase">Start fresh</button>
        <div id="set-fresh-confirm" class="hidden mt-2 rounded-lg border border-rose-400 bg-rose-950/80 p-2">
          <p class="text-[11px] text-rose-100 font-bold leading-snug mb-2">Wipe all progress and settings? This returns you to a brand-new game and cannot be undone.</p>
          <div class="grid grid-cols-2 gap-2">
            <button id="set-fresh-no" class="py-2 rounded-lg bg-slate-700 text-slate-100 font-black text-[11px] uppercase">Cancel</button>
            <button id="set-fresh-yes" class="py-2 rounded-lg bg-rose-500 text-white font-black text-[11px] uppercase">Yes, start fresh</button>
          </div>
        </div>
        <p id="set-tester-msg" class="hidden mt-2 text-[10px] font-bold text-emerald-300"></p>
      </div>`;
    ver.after(box);
    let taps = 0, tapT = 0;
    const reveal = () => { box.classList.remove('hidden'); ver.textContent = 'BETA ' + (window.APP_VERSION || '') + ' \u00B7 Tester'; box.scrollIntoView({ block: 'nearest' }); };
    ver.onclick = () => {
      if (!box.classList.contains('hidden')) return;
      const now = Date.now(); if (now - tapT > 3000) taps = 0; tapT = now; taps++;
      if (taps >= 5) reveal();
    };
    S.devRevealTester = reveal;
    $('set-unlock').onclick = () => {
      S.devUnlockAll();
      const msg = $('set-tester-msg'); msg.textContent = 'Everything is unlocked. Open Story to jump to any mission \u2014 including M25.'; msg.classList.remove('hidden');
      if (!$('modal-story').classList.contains('hidden')) S.openMap();
    };
    const conf = () => $('set-fresh-confirm');
    $('set-fresh').onclick = () => conf().classList.remove('hidden');
    $('set-fresh-no').onclick = () => conf().classList.add('hidden');
    $('set-fresh-yes').onclick = () => S.devStartFresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(injectTutOptions, 50)); else setTimeout(injectTutOptions, 50);
  S.save = () => SAVE; S.persist = persist; S.setDiff = d => { SAVE.diff = d; persist(); }; S.missions = M; S.regions = REGIONS; S.regionColor = regionColor; S.exportSave = exportSave; S.importSave = importSave;
  S.reset = () => { SAVE = freshSave(); persist(); };
  S.setSave = o => { SAVE = migrate(o); persist(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectUI); else injectUI();
})();
