// Level data. Coordinates are tiles, (0,0) is the top-left corner of the lot.
// depth: starting snow on every lot tile.  drifts: rectangles with deeper snow.
// clear: rectangles that start with no snow (where the truck is parked).
// zones: drop zones; capacity is a share of all the snow on the lot
//        (all zones together must hold at least 130%).
// obstacles: { type: 'pole', x, y }, { type: 'car', x, y, w, h, color } (parked, solid),
//   island / lawn / building blocks (solid) that shape the lot
//            or { type: 'island', x, y, w, h }.
// keepClear: red spots that must end with no snow for the third star:
//            { type: 'door' | 'hydrant' | 'accessible', x, y, w, h }.
// keepEntrance: the two rows of lot just inside the driveway are a keep-clear spot too.
// powerUps: buried in the snow at a tile: { x, y, type } (types are in config.js powerUps).
// truck: start position (tile units) and angle (0 = facing right).
// entrance: the driveway gap in the bottom sidewalk (x, w).
// shed: the salt shed above the lot's top edge (x, w); the truck refills just below it.
// open: seconds until the store opens (the sunrise bar).
// wet: rectangles of wet (heavy) snow; snow: 'wet' makes the whole lot wet.
// snowfall: { rate, seconds } snow keeps falling at this depth per tile per second for that long.
// pay: $120 plus $35 for each level after the first.
(() => {
  const AREAS = ['Corner stores', 'Main Street', 'Shopping center', 'Big jobs'];
  // Every lot starts the truck parked by the salt shed in the top-left corner.
  const job = (id, d) => withCarLane({
    id,
    area: AREAS[Math.floor((id - 1) / 5)],
    depth: 1,
    drifts: [],
    clear: [{ x: 0, y: 2, w: 5, h: 4 }],
    obstacles: [],
    keepClear: [],
    keepEntrance: false,
    powerUps: [],
    truck: { x: 2.5, y: 4, angle: 0 },
    shed: { x: 0.3, w: 3.2 },
    pay: 120 + 35 * (id - 1),
    ...d,
  });
  // When cars are parked along the store front, start the truck in the middle of the aisle
  // below them, so the first straight push doesn't bump a car.
  function withCarLane(L) {
    if (!L.obstacles.some((o) => o.type === 'car' && o.y < 4)) return L;
    const below = [...L.obstacles, ...L.zones].filter((o) => o.y >= 4 && o.x < L.w / 2).map((o) => o.y);
    const gapBottom = Math.min(13, ...below);
    const y = Math.min(8.2, (4 + gapBottom) / 2);
    L.truck = { x: 2.5, y, angle: 0 };
    L.clear = [{ x: 0, y: 2, w: 5, h: Math.ceil(y + 2.5) - 2 }];
    return L;
  }
  const car = (x, y, color) => ({ type: 'car', x, y, w: 2, h: 3, color });
  const isl = (x, y, w, h) => ({ type: 'island', x, y, w, h }); // raised curb island with grass and trees
  const lawn = (x, y, w, h) => ({ type: 'lawn', x, y, w, h }); // snowy park with trees; gives the lot its shape
  const building = (x, y, w, h, color) => ({ type: 'building', x, y, w, h, color }); // flat roof seen from above
  // Big jobs: snow keeps falling for the first part of the job (depth per tile per second).
  const SNOWFALL = window.CONFIG.snowfall;

  window.LEVELS = [
    // ----- Corner stores: driving, drop zones, salting, then keep-clear spots -----
    job(1, {
      name: 'Corner Store', w: 24, h: 16, snow: 'powder',
      drifts: [{ x: 9, y: 0, w: 5, h: 1, depth: 2 }, { x: 0, y: 12, w: 2, h: 4, depth: 2 }],
      zones: [{ x: 20, y: 1, w: 4, h: 6, capacity: 0.75 }, { x: 20, y: 9, w: 4, h: 6, capacity: 0.75 }],
      powerUps: [{ x: 12, y: 8, type: 'hotCocoa' }, { x: 7, y: 12, type: 'turboPush' }],
      entrance: { x: 10, w: 5 }, open: 180, tip: 'zones',
    }),
    job(2, {
      name: 'Corner Store Drift', w: 28, h: 18, snow: 'regular',
      drifts: [{ x: 9, y: 0, w: 7, h: 18, depth: 2 }],
      zones: [{ x: 24, y: 1, w: 4, h: 7, capacity: 0.75 }, { x: 24, y: 10, w: 4, h: 7, capacity: 0.75 }],
      obstacles: [{ type: 'pole', x: 5, y: 13 }],
      powerUps: [{ x: 19, y: 4, type: 'plowWings' }, { x: 6, y: 9, type: 'slowSunrise' }],
      entrance: { x: 12, w: 5 }, open: 240, tip: 'load',
    }),
    job(3, {
      name: 'Bakery', w: 28, h: 18, snow: 'powder',
      drifts: [{ x: 6, y: 14, w: 8, h: 4, depth: 2 }],
      zones: [{ x: 24, y: 6, w: 4, h: 6, capacity: 0.8 }, { x: 0, y: 11, w: 4, h: 7, capacity: 0.7 }],
      obstacles: [{ type: 'pole', x: 12, y: 6 }, { type: 'pole', x: 18, y: 12 }],
      powerUps: [{ x: 20, y: 3, type: 'turboPush' }, { x: 9, y: 9, type: 'hotCocoa' }, { x: 16, y: 15, type: 'neighbor' }],
      entrance: { x: 12, w: 5 }, open: 210,
    }),
    job(4, {
      name: 'Pharmacy', w: 30, h: 18, snow: 'regular',
      drifts: [{ x: 14, y: 0, w: 3, h: 18, depth: 2 }, { x: 26, y: 14, w: 4, h: 4, depth: 2 }],
      zones: [{ x: 26, y: 1, w: 4, h: 6, capacity: 0.7 }, { x: 20, y: 14, w: 5, h: 4, capacity: 0.7 }],
      obstacles: [{ type: 'pole', x: 8, y: 9 }, { type: 'pole', x: 21, y: 9 }],
      powerUps: [{ x: 15, y: 9, type: 'snowMelter' }, { x: 5, y: 13, type: 'plowWings' }, { x: 24, y: 8, type: 'slowSunrise' }],
      entrance: { x: 8, w: 5 }, open: 240,
    }),
    job(5, {
      name: 'Hardware Store', w: 32, h: 20, snow: 'regular',
      drifts: [{ x: 10, y: 8, w: 12, h: 2, depth: 2 }],
      zones: [{ x: 28, y: 1, w: 4, h: 7, capacity: 0.75 }, { x: 28, y: 12, w: 4, h: 7, capacity: 0.75 }],
      obstacles: [{ type: 'pole', x: 8, y: 15 }],
      keepClear: [
        { type: 'door', x: 15, y: 0, w: 2, h: 2 },
        { type: 'hydrant', x: 0, y: 14, w: 2, h: 2 },
        { type: 'accessible', x: 21, y: 1, w: 3, h: 4 },
      ],
      keepEntrance: true,
      powerUps: [{ x: 6, y: 10, type: 'turboPush' }, { x: 24, y: 15, type: 'hotCocoa' }, { x: 12, y: 16, type: 'saltBlast' }],
      entrance: { x: 14, w: 5 }, open: 270, tip: 'keepClear',
    }),

    // ----- Main Street: parked cars, zones that fill up, longer sidewalks -----
    job(6, {
      name: 'Diner', w: 36, h: 24, snow: 'regular',
      drifts: [{ x: 0, y: 20, w: 32, h: 1, depth: 2 }],
      zones: [{ x: 32, y: 1, w: 4, h: 8, capacity: 0.7 }, { x: 32, y: 14, w: 4, h: 8, capacity: 0.7 }],
      obstacles: [car(9, 1, '#e2453c'), car(25, 1, '#2f6db5'), car(13, 10, '#2fa84f'), car(21, 10, '#8e44ad')],
      keepClear: [{ type: 'door', x: 17, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }],
      keepEntrance: true,
      powerUps: [{ x: 12, y: 6, type: 'plowWings' }, { x: 28, y: 18, type: 'hotCocoa' }, { x: 6, y: 18, type: 'snowMelter' }],
      entrance: { x: 16, w: 5 }, open: 300, tip: 'cars',
    }),
    job(7, {
      name: 'Bookshop', w: 38, h: 24, snow: 'regular',
      drifts: [{ x: 18, y: 12, w: 6, h: 6, depth: 2 }],
      zones: [
        { x: 34, y: 1, w: 4, h: 6, capacity: 0.35 },
        { x: 34, y: 9, w: 4, h: 6, capacity: 0.45 },
        { x: 0, y: 17, w: 4, h: 7, capacity: 0.6 },
      ],
      obstacles: [car(9, 1, '#e2453c'), car(13, 1, '#f1c40f'), car(25, 1, '#2f6db5'), car(29, 1, '#16a085'), car(9, 10, '#8e44ad'), car(29, 10, '#2fa84f')],
      keepClear: [{ type: 'door', x: 18, y: 0, w: 2, h: 2 }, { type: 'hydrant', x: 36, y: 16, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 20, y: 6, type: 'turboPush' }, { x: 6, y: 13, type: 'neighbor' }, { x: 30, y: 20, type: 'slowSunrise' }, { x: 14, y: 20, type: 'hotCocoa' }],
      entrance: { x: 17, w: 5 }, open: 330, tip: 'zoneFull',
    }),
    // L-shaped: a snowy park fills the bottom-right corner
    job(8, {
      name: 'Toy Shop', w: 40, h: 26, snow: 'regular', depth: 1,
      drifts: [{ x: 6, y: 12, w: 30, h: 2, depth: 2 }],
      zones: [
        { x: 36, y: 1, w: 4, h: 9, capacity: 0.5 },
        { x: 20, y: 20, w: 4, h: 6, capacity: 0.5 },
        { x: 0, y: 20, w: 4, h: 6, capacity: 0.45 },
      ],
      obstacles: [
        lawn(24, 14, 16, 12),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(25, 1, '#2fa84f'), car(29, 1, '#f1c40f'),
        car(11, 16, '#8e44ad'), car(15, 16, '#16a085'),
      ],
      keepClear: [{ type: 'door', x: 19, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 14, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 16, y: 8, type: 'hotCocoa' }, { x: 30, y: 10, type: 'plowWings' }, { x: 7, y: 22, type: 'snowMelter' }, { x: 17, y: 22, type: 'saltBlast' }],
      entrance: { x: 8, w: 5 }, open: 360,
    }),
    job(9, {
      name: 'Post Office', w: 42, h: 26, snow: 'regular',
      drifts: [{ x: 20, y: 0, w: 4, h: 26, depth: 2 }, { x: 30, y: 18, w: 8, h: 5, depth: 2 }],
      zones: [
        { x: 38, y: 1, w: 4, h: 7, capacity: 0.4 },
        { x: 38, y: 10, w: 4, h: 7, capacity: 0.4 },
        { x: 38, y: 19, w: 4, h: 7, capacity: 0.6 },
      ],
      obstacles: [
        car(9, 1, '#2f6db5'), car(13, 1, '#e2453c'), car(25, 1, '#2fa84f'), car(29, 1, '#f1c40f'),
        car(9, 13, '#16a085'), car(13, 13, '#8e44ad'), car(29, 13, '#e8941a'),
      ],
      keepClear: [
        { type: 'door', x: 20, y: 0, w: 2, h: 2 },
        { type: 'accessible', x: 5, y: 1, w: 3, h: 4 },
        { type: 'hydrant', x: 0, y: 22, w: 2, h: 2 },
      ],
      keepEntrance: true,
      powerUps: [{ x: 16, y: 8, type: 'turboPush' }, { x: 26, y: 20, type: 'neighbor' }, { x: 6, y: 16, type: 'slowSunrise' }, { x: 34, y: 5, type: 'hotCocoa' }],
      entrance: { x: 12, w: 5 }, open: 390,
    }),
    // U-shaped: the lot wraps around the town hall's own building
    job(10, {
      name: 'Town Hall', w: 44, h: 28, snow: 'regular', depth: 2,
      drifts: [{ x: 16, y: 10, w: 20, h: 3, depth: 3 }],
      zones: [
        { x: 40, y: 1, w: 4, h: 10, capacity: 0.45 },
        { x: 40, y: 18, w: 4, h: 10, capacity: 0.5 },
        { x: 0, y: 20, w: 4, h: 8, capacity: 0.45 },
      ],
      obstacles: [
        building(14, 15, 16, 13, '#8e5a3c'),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(29, 1, '#2fa84f'), car(33, 1, '#f1c40f'),
        car(9, 16, '#8e44ad'), car(33, 16, '#16a085'),
      ],
      keepClear: [{ type: 'door', x: 21, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 42, y: 14, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 35, y: 24, type: 'snowMelter' }, { x: 20, y: 6, type: 'turboPush' }, { x: 6, y: 18, type: 'plowWings' }, { x: 34, y: 8, type: 'hotCocoa' }],
      entrance: { x: 6, w: 5 }, open: 420,
    }),

    // ----- Shopping center: wet snow, lot islands, several zones -----
    job(11, {
      name: 'Shoe Store', w: 48, h: 32, snow: 'regular', depth: 2,
      wet: [{ x: 20, y: 20, w: 12, h: 8 }],
      zones: [{ x: 44, y: 1, w: 4, h: 9, capacity: 0.45 }, { x: 44, y: 13, w: 4, h: 9, capacity: 0.45 }, { x: 0, y: 24, w: 4, h: 8, capacity: 0.5 }],
      obstacles: [
        isl(12, 15, 24, 2),
        car(9, 1, '#e2453c'), car(17, 1, '#2f6db5'), car(29, 1, '#2fa84f'), car(37, 1, '#f1c40f'),
        car(13, 12, '#8e44ad'), car(21, 12, '#16a085'), car(29, 12, '#e8941a'), car(17, 17, '#2f6db5'), car(25, 17, '#e2453c'),
      ],
      keepClear: [{ type: 'door', x: 23, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 18, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 30, y: 6, type: 'turboPush' }, { x: 6, y: 20, type: 'hotCocoa' }, { x: 40, y: 26, type: 'plowWings' }, { x: 14, y: 8, type: 'neighbor' }],
      entrance: { x: 22, w: 5 }, open: 420, tip: 'wet',
    }),
    job(12, {
      name: 'Sports Shop', w: 52, h: 33, snow: 'regular', depth: 2,
      wet: [{ x: 12, y: 16, w: 10, h: 8 }, { x: 34, y: 4, w: 10, h: 6 }],
      zones: [
        { x: 48, y: 1, w: 4, h: 9, capacity: 0.4 }, { x: 48, y: 12, w: 4, h: 9, capacity: 0.4 },
        { x: 48, y: 24, w: 4, h: 9, capacity: 0.3 }, { x: 0, y: 25, w: 4, h: 8, capacity: 0.3 },
      ],
      obstacles: [
        isl(10, 11, 14, 2), isl(28, 21, 14, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(33, 1, '#2fa84f'), car(37, 1, '#f1c40f'), car(41, 1, '#8e44ad'),
        car(13, 13, '#16a085'), car(17, 13, '#e8941a'), car(29, 18, '#2f6db5'), car(33, 18, '#e2453c'), car(37, 18, '#2fa84f'),
      ],
      keepClear: [{ type: 'door', x: 25, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 15, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 20, y: 26, type: 'snowMelter' }, { x: 40, y: 15, type: 'turboPush' }, { x: 6, y: 10, type: 'hotCocoa' }, { x: 28, y: 6, type: 'saltBlast' }],
      entrance: { x: 30, w: 5 }, open: 450,
    }),
    // T-shaped: park lawns on both bottom corners, one wide lane down the middle
    job(13, {
      name: 'Pet Store', w: 54, h: 34, snow: 'regular', depth: 2,
      wet: [{ x: 22, y: 18, w: 10, h: 8 }, { x: 8, y: 9, w: 8, h: 5 }],
      zones: [
        { x: 50, y: 1, w: 4, h: 11, capacity: 0.4 },
        { x: 18, y: 28, w: 4, h: 6, capacity: 0.35 },
        { x: 32, y: 28, w: 4, h: 6, capacity: 0.35 },
        { x: 44, y: 12, w: 6, h: 4, capacity: 0.3 },
      ],
      obstacles: [
        lawn(0, 16, 18, 18), lawn(36, 16, 18, 18),
        isl(16, 9, 22, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'),
        car(37, 1, '#f1c40f'), car(41, 1, '#8e44ad'), car(45, 1, '#16a085'),
      ],
      keepClear: [{ type: 'door', x: 26, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 13, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 26, y: 6, type: 'plowWings' }, { x: 44, y: 8, type: 'neighbor' }, { x: 27, y: 24, type: 'slowSunrise' }, { x: 10, y: 13, type: 'hotCocoa' }],
      entrance: { x: 25, w: 5 }, open: 480,
    }),
    job(14, {
      name: 'Grocery', w: 56, h: 36, snow: 'regular', depth: 2,
      wet: [{ x: 16, y: 26, w: 20, h: 10 }],
      zones: [
        { x: 52, y: 1, w: 4, h: 9, capacity: 0.35 }, { x: 52, y: 13, w: 4, h: 9, capacity: 0.35 },
        { x: 52, y: 26, w: 4, h: 10, capacity: 0.35 }, { x: 0, y: 28, w: 4, h: 8, capacity: 0.35 },
      ],
      obstacles: [
        isl(12, 12, 12, 2), isl(30, 12, 14, 2), isl(12, 24, 32, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(33, 1, '#f1c40f'), car(37, 1, '#8e44ad'), car(41, 1, '#16a085'), car(45, 1, '#e8941a'),
        car(13, 14, '#2f6db5'), car(17, 14, '#e2453c'), car(33, 14, '#2fa84f'), car(37, 14, '#f1c40f'), car(21, 21, '#8e44ad'), car(29, 21, '#16a085'),
      ],
      keepClear: [{ type: 'door', x: 27, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 20, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 26, y: 30, type: 'snowMelter' }, { x: 48, y: 18, type: 'turboPush' }, { x: 6, y: 14, type: 'hotCocoa' }, { x: 40, y: 6, type: 'neighbor' }],
      entrance: { x: 30, w: 5 }, open: 510,
    }),
    // Two lots joined by one lane through the middle of the store's back buildings
    job(15, {
      name: 'Department Store', w: 60, h: 38, snow: 'regular', depth: 2,
      wet: [{ x: 8, y: 26, w: 14, h: 8 }, { x: 40, y: 28, w: 12, h: 8 }],
      zones: [
        { x: 56, y: 1, w: 4, h: 10, capacity: 0.35 },
        { x: 56, y: 26, w: 4, h: 12, capacity: 0.35 },
        { x: 0, y: 30, w: 4, h: 8, capacity: 0.35 },
        { x: 40, y: 11, w: 8, h: 4, capacity: 0.35 },
      ],
      obstacles: [
        building(0, 15, 26, 8, '#5d6d7e'), lawn(36, 15, 24, 8),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'),
        car(37, 1, '#8e44ad'), car(41, 1, '#16a085'), car(45, 1, '#e8941a'), car(49, 1, '#2f6db5'),
        car(44, 24, '#e2453c'), car(48, 24, '#2fa84f'),
      ],
      keepClear: [{ type: 'door', x: 29, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 24, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 30, y: 7, type: 'plowWings' }, { x: 30, y: 19, type: 'snowMelter' }, { x: 8, y: 35, type: 'slowSunrise' }, { x: 50, y: 32, type: 'hotCocoa' }],
      entrance: { x: 14, w: 5 }, open: 540,
    }),

    // ----- Big jobs: deep wet snow that is still falling -----
    job(16, {
      name: 'School', w: 64, h: 40, snow: 'wet', depth: 2, snowfall: SNOWFALL,
      drifts: [{ x: 4, y: 36, w: 40, h: 4, depth: 3 }],
      zones: [
        { x: 60, y: 1, w: 4, h: 10, capacity: 0.35 }, { x: 60, y: 14, w: 4, h: 10, capacity: 0.35 },
        { x: 60, y: 28, w: 4, h: 12, capacity: 0.35 }, { x: 0, y: 30, w: 4, h: 10, capacity: 0.35 },
      ],
      obstacles: [
        isl(12, 13, 40, 2), isl(12, 26, 40, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'),
        car(37, 1, '#8e44ad'), car(41, 1, '#16a085'), car(45, 1, '#e8941a'), car(49, 1, '#2f6db5'), car(53, 1, '#e2453c'),
        car(17, 15, '#2fa84f'), car(25, 15, '#f1c40f'), car(41, 15, '#8e44ad'),
        car(21, 23, '#16a085'), car(33, 23, '#e8941a'), car(45, 23, '#2f6db5'),
      ],
      keepClear: [{ type: 'door', x: 31, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 20, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 30, y: 8, type: 'turboPush' }, { x: 50, y: 20, type: 'neighbor' }, { x: 20, y: 33, type: 'snowMelter' }, { x: 8, y: 22, type: 'hotCocoa' }],
      entrance: { x: 44, w: 5 }, open: 600, tip: 'snowfall',
    }),
    // L-shaped: the hospital's new wing takes the bottom-right corner
    job(17, {
      name: 'Hospital', w: 68, h: 42, snow: 'wet', depth: 2, snowfall: SNOWFALL,
      drifts: [{ x: 6, y: 36, w: 24, h: 4, depth: 3 }],
      zones: [
        { x: 64, y: 1, w: 4, h: 12, capacity: 0.35 },
        { x: 36, y: 30, w: 4, h: 12, capacity: 0.35 },
        { x: 0, y: 30, w: 4, h: 12, capacity: 0.35 },
        { x: 52, y: 18, w: 10, h: 4, capacity: 0.35 },
      ],
      obstacles: [
        building(40, 22, 28, 20, '#c0392b'),
        isl(10, 12, 26, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'), car(25, 1, '#8e44ad'),
        car(45, 1, '#16a085'), car(49, 1, '#e8941a'), car(53, 1, '#2f6db5'), car(57, 1, '#e2453c'),
        car(14, 14, '#2fa84f'), car(22, 14, '#f1c40f'), car(30, 14, '#8e44ad'),
        car(14, 26, '#16a085'), car(26, 26, '#e8941a'),
      ],
      keepClear: [
        { type: 'door', x: 33, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 },
        { type: 'accessible', x: 37, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 22, w: 2, h: 2 },
      ],
      keepEntrance: true,
      powerUps: [{ x: 36, y: 8, type: 'plowWings' }, { x: 60, y: 12, type: 'slowSunrise' }, { x: 8, y: 22, type: 'hotCocoa' }, { x: 30, y: 34, type: 'saltBlast' }],
      entrance: { x: 16, w: 5 }, open: 630,
    }),
    job(18, {
      name: 'Ice Rink', w: 72, h: 45, snow: 'wet', depth: 2, snowfall: SNOWFALL,
      drifts: [{ x: 44, y: 33, w: 20, h: 6, depth: 3 }],
      zones: [
        { x: 68, y: 1, w: 4, h: 12, capacity: 0.3 }, { x: 68, y: 16, w: 4, h: 12, capacity: 0.3 },
        { x: 68, y: 31, w: 4, h: 14, capacity: 0.3 }, { x: 0, y: 33, w: 4, h: 12, capacity: 0.3 },
        { x: 30, y: 41, w: 12, h: 4, capacity: 0.2 },
      ],
      obstacles: [
        isl(10, 15, 48, 2), isl(10, 30, 48, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'), car(25, 1, '#8e44ad'), car(29, 1, '#16a085'),
        car(41, 1, '#e8941a'), car(45, 1, '#2f6db5'), car(49, 1, '#e2453c'), car(53, 1, '#2fa84f'), car(57, 1, '#f1c40f'), car(61, 1, '#8e44ad'),
        car(13, 17, '#16a085'), car(21, 17, '#e8941a'), car(29, 17, '#2f6db5'), car(37, 17, '#e2453c'), car(45, 17, '#2fa84f'), car(53, 17, '#f1c40f'),
        car(17, 27, '#8e44ad'), car(25, 27, '#16a085'), car(41, 27, '#e8941a'), car(49, 27, '#2f6db5'),
      ],
      keepClear: [{ type: 'door', x: 35, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 24, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 34, y: 8, type: 'turboPush' }, { x: 60, y: 23, type: 'snowMelter' }, { x: 20, y: 38, type: 'neighbor' }, { x: 6, y: 10, type: 'hotCocoa' }],
      entrance: { x: 48, w: 5 }, open: 660,
    }),
    // Three long lanes joined end to end, like a snake, between platform lawns
    job(19, {
      name: 'Train Station', w: 76, h: 48, snow: 'wet', depth: 2, snowfall: SNOWFALL,
      drifts: [{ x: 24, y: 40, w: 12, h: 6, depth: 3 }],
      zones: [
        { x: 72, y: 1, w: 4, h: 12, capacity: 0.3 },
        { x: 72, y: 20, w: 4, h: 12, capacity: 0.3 },
        { x: 0, y: 20, w: 4, h: 12, capacity: 0.3 },
        { x: 0, y: 38, w: 4, h: 10, capacity: 0.25 },
        { x: 72, y: 38, w: 4, h: 10, capacity: 0.25 },
      ],
      obstacles: [
        lawn(0, 16, 56, 4), lawn(20, 32, 56, 4),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'), car(25, 1, '#8e44ad'), car(29, 1, '#16a085'),
        car(45, 1, '#e8941a'), car(49, 1, '#2f6db5'), car(53, 1, '#e2453c'), car(57, 1, '#2fa84f'), car(61, 1, '#f1c40f'), car(65, 1, '#8e44ad'),
        car(12, 20, '#16a085'), car(16, 20, '#e8941a'), car(28, 20, '#2f6db5'), car(32, 20, '#e2453c'), car(44, 20, '#2fa84f'),
        car(52, 36, '#f1c40f'), car(56, 36, '#8e44ad'),
      ],
      keepClear: [{ type: 'door', x: 37, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 13, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 40, y: 9, type: 'plowWings' }, { x: 64, y: 26, type: 'slowSunrise' }, { x: 8, y: 42, type: 'hotCocoa' }, { x: 64, y: 42, type: 'snowMelter' }],
      entrance: { x: 40, w: 5 }, open: 690,
    }),
    // A ring road all the way around the terminal building
    job(20, {
      name: 'Airport Parking', w: 80, h: 50, snow: 'wet', depth: 2, snowfall: SNOWFALL,
      drifts: [{ x: 40, y: 45, w: 12, h: 3, depth: 3 }],
      zones: [
        { x: 76, y: 1, w: 4, h: 14, capacity: 0.3 },
        { x: 76, y: 18, w: 4, h: 14, capacity: 0.3 },
        { x: 76, y: 35, w: 4, h: 15, capacity: 0.3 },
        { x: 0, y: 38, w: 4, h: 12, capacity: 0.25 },
        { x: 0, y: 20, w: 4, h: 10, capacity: 0.25 },
      ],
      obstacles: [
        building(22, 17, 36, 17, '#34495e'),
        isl(12, 10, 56, 2), isl(12, 40, 56, 2),
        car(9, 1, '#e2453c'), car(13, 1, '#2f6db5'), car(17, 1, '#2fa84f'), car(21, 1, '#f1c40f'), car(25, 1, '#8e44ad'), car(29, 1, '#16a085'), car(33, 1, '#e8941a'),
        car(45, 1, '#2f6db5'), car(49, 1, '#e2453c'), car(53, 1, '#2fa84f'), car(57, 1, '#f1c40f'), car(61, 1, '#8e44ad'), car(65, 1, '#16a085'), car(69, 1, '#e8941a'),
        car(17, 12, '#2f6db5'), car(61, 12, '#f1c40f'),
        car(21, 42, '#8e44ad'), car(33, 42, '#16a085'), car(45, 42, '#e8941a'),
      ],
      keepClear: [{ type: 'door', x: 39, y: 0, w: 2, h: 2 }, { type: 'accessible', x: 5, y: 1, w: 3, h: 4 }, { type: 'hydrant', x: 0, y: 34, w: 2, h: 2 }],
      keepEntrance: true,
      powerUps: [{ x: 36, y: 6, type: 'turboPush' }, { x: 68, y: 26, type: 'neighbor' }, { x: 26, y: 37, type: 'snowMelter' }, { x: 12, y: 26, type: 'hotCocoa' }],
      entrance: { x: 56, w: 5 }, open: 720,
    }),
  ];
})();
