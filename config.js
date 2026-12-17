// Balance file: every tunable number in the game lives here.
// Units: distances are in tiles, times in seconds, snow in "depth units"
// (one tile 1 deep = 1 unit).
window.CONFIG = {
  tickRate: 60, // fixed logic steps per second

  snowTypes: { powder: 0.7, regular: 1, wet: 1.5 }, // pile weight multiplier
  maxDepth: 3,
  clearDepth: 0.1, // a tile with less snow than this counts as clear

  goals: {
    clearStage: 0.9, // lot fraction clear to finish the clear stage
    saltStage: 0.95,
    threeStarClear: 0.98,
  },

  truck: {
    length: 3.0,
    width: 2.2,
    bladeOffset: 1.75, // truck centre to blade line
    turnRate: 3.0, // radians per second at full speed
    reverseSpeed: 0.6, // fraction of top speed when backing up
    loadCurve: 0.8, // speed = top * (1 - loadCurve * load^2); stops at load 1
    biteFraction: 0.7, // a bite into a too-heavy pile is worth this much of the push limit
    spillReach: 0.75, // how far past the blade end spilled snow lands
  },

  // Index 0 is what the player starts with.
  upgrades: {
    engine: [
      { pushLimit: 120, cost: 0 },
      { pushLimit: 170, cost: 150 },
      { pushLimit: 230, cost: 350 },
      { pushLimit: 310, cost: 700 },
      { pushLimit: 420, cost: 1200 },
    ],
    plow: [
      { name: 'Straight blade', width: 5, spill: 0.15, cost: 0 },
      { name: 'Wide blade', width: 6, spill: 0.12, cost: 200 },
      { name: 'V-plow', width: 7, spill: 0.06, cost: 450 },
      { name: 'Box pusher', width: 8, spill: 0, cost: 900 },
    ],
    tires: [
      { speed: 6, cost: 0 },
      { speed: 7, cost: 120 },
      { speed: 8, cost: 300 },
      { speed: 9, cost: 600 },
    ],
    saltHopper: [
      { tiles: 300, cost: 0 },
      { tiles: 450, cost: 100 },
      { tiles: 650, cost: 250 },
      { tiles: 900, cost: 500 },
    ],
    saltSpreader: [
      { width: 5, cost: 0 },
      { width: 7, cost: 200 },
      { width: 9, cost: 500 },
    ],
    crewSize: [
      { helpers: 1, cost: 0 },
      { helpers: 2, cost: 250 },
      { helpers: 3, cost: 600 },
      { helpers: 4, cost: 1100 },
    ],
    snowTool: [
      { name: 'Shovel', rate: 1, cost: 0 },
      { name: 'Wide scoop', rate: 1.6, cost: 150 },
      { name: 'Small snowblower', rate: 3, cost: 500 },
      { name: 'Large snowblower', rate: 5, cost: 1000 },
    ],
    saltTool: [
      { name: 'Hand bucket', rate: 3, cost: 0 },
      { name: 'Push spreader', rate: 8, cost: 300 },
    ],
  },

  // stage: which stage a power-up can be used in ('clear', 'salt' or 'both').
  powerUps: {
    turboPush: { icon: '⚡', duration: 10, pushMultiplier: 2, stage: 'clear' },
    plowWings: { icon: '↔️', duration: 12, extraWidth: 4, stage: 'clear' },
    snowMelter: { icon: '🔥', radius: 6, stage: 'clear', maxPerLevel: 1 },
    hotCocoa: { icon: '☕', duration: 20, helperMultiplier: 2, stage: 'both' },
    neighbor: { icon: '🙋', duration: 30, stage: 'both' },
    saltBlast: { icon: '🧂', duration: 12, widthMultiplier: 2, stage: 'salt' },
    slowSunrise: { icon: '🐢', duration: 20, stage: 'both' },
  },
  powerUpRules: {
    holdMax: 2,
    pickupRadius: 2.2, // drive this close to a power-up on the ground to pick it up
    lateAt: 0.8, // one usable-while-salting power-up pops out when the lot is this clear
    lateTypes: ['hotCocoa', 'neighbor', 'saltBlast', 'slowSunrise'],
  },

  helperCatchUp: 3, // helpers speed up this much once the truck is done

  helpers: {
    walkSpeed: 3, // tiles per second along the sidewalk
    sectionLength: 6, // sidewalk tiles per section (helpers claim whole sections)
    names: ['Sam', 'Rosa', 'Max', 'Lin', 'Ava', 'Leo', 'Mia', 'Omar', 'Ivy', 'Theo', 'Nora', 'Jack'], // the player picks from these
    looks: [
      { hat: '#e2453c', coat: '#2f6db5', name: 'Sam' },
      { hat: '#2fa84f', coat: '#e8941a', name: 'Rosa' },
      { hat: '#8e44ad', coat: '#16a085', name: 'Max' },
      { hat: '#f1c40f', coat: '#c0392b', name: 'Lin' },
    ],
  },

  salt: {
    refillTime: 2, // seconds at the salt shed
    padRadius: 2.6, // truck centre must be this close to the refill spot
    iceGrip: 0.05, // how quickly the truck's motion follows the stick on unsalted ice (1 = instantly)
    saltGrip: 0.3,
  },

  opening: {
    cars: 4,
    carSpeed: 7,
    resultsDelay: 1.2, // seconds after the last car parks
  },

  // Big jobs (16-20): snow keeps falling for the first part of the job.
  // rate = depth added per tile per second, seconds = how long it falls.
  snowfall: { rate: 0.002, seconds: 90 },

  pay: {
    base: 120,
    perLevel: 35,
    starBonus: 0.2, // each of stars 2 and 3
    replayBase: 0.25,
  },

  difficulty: {
    easy: { icon: '😊', name: 'Easy', clock: false, timeMultiplier: 1, pushMultiplier: 1.5, autoReverse: true },
    normal: { icon: '🙂', name: 'Normal', clock: true, timeMultiplier: 1, pushMultiplier: 1, autoReverse: false },
    hard: { icon: '😤', name: 'Hard', clock: true, timeMultiplier: 0.75, pushMultiplier: 1, autoReverse: false },
  },
  autoReverseTime: 0.9, // Easy: seconds the truck backs up by itself when stuck

  view: {
    hudHeight: 76, // top bar plus the sunrise bar
    minTilePx: 18, // below this the camera follows the truck instead of showing the whole lot
    followTilePx: 24,
  },
};
