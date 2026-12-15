import type { Tech, TechEffects } from './types';

export const ERAS = ['Stone Age', 'Bronze Age', 'Iron Age', 'Classical Age', 'Medieval Age', 'Age of Enlightenment'];

export const TECHS: Tech[] = [
  { id: 'agriculture', name: 'Agriculture', cost: 540, req: [], era: 0, icon: '🌾', desc: 'Planned sowing of wild grains.', fx: { food: 0.25 } },
  { id: 'pottery', name: 'Pottery', cost: 495, req: [], era: 0, icon: '🏺', desc: 'Sealed jars keep food from spoiling.', fx: { spoil: -0.4 } },
  { id: 'husbandry', name: 'Animal Husbandry', cost: 675, req: [], era: 0, icon: '🐐', desc: 'Herds provide meat through winter.', fx: { food: 0.1, health: 0.05 } },
  { id: 'woodworking', name: 'Woodworking', cost: 540, req: [], era: 0, icon: '🪓', desc: 'Better axes and joinery.', fx: { wood: 0.3, craft: 0.1 } },
  { id: 'mining', name: 'Mining', cost: 765, req: [], era: 0, icon: '⛏️', desc: 'Digging for stone and metal.', fx: { stone: 0.3, ore: 0.4 } },
  { id: 'masonry', name: 'Masonry', cost: 1170, req: ['mining'], era: 1, icon: '🧱', desc: 'Stone walls and lasting homes.', fx: { defense: 0.4, stone: 0.15, stability: 0.05 } },
  { id: 'bronze', name: 'Bronze Working', cost: 1530, req: ['mining'], era: 1, icon: '🔔', desc: 'Alloyed tools and blades.', fx: { war: 0.3, craft: 0.2 } },
  { id: 'sailing', name: 'Sailing', cost: 1350, req: ['woodworking'], era: 1, icon: '⛵', desc: 'Boats cross lakes and seas.', fx: { sailing: 1, trade: 0.15, food: 0.05 } },
  { id: 'wheel', name: 'The Wheel', cost: 1350, req: ['woodworking'], era: 1, icon: '🛞', desc: 'Carts make journeys shorter.', fx: { travel: 0.35, trade: 0.15 } },
  { id: 'irrigation', name: 'Irrigation', cost: 1890, req: ['agriculture'], era: 1, icon: '💧', desc: 'Canals tame drought.', fx: { food: 0.25, fertRegen: 0.2 } },
  { id: 'writing', name: 'Writing', cost: 2160, req: ['pottery'], era: 1, icon: '📜', desc: 'Knowledge outlives its keeper.', fx: { research: 0.35, stability: 0.05 } },
  { id: 'currency', name: 'Currency', cost: 2340, req: ['bronze', 'writing'], era: 2, icon: '🪙', desc: 'Coins smooth every bargain.', fx: { trade: 0.3 } },
  { id: 'iron', name: 'Iron Working', cost: 3150, req: ['bronze'], era: 2, icon: '⚔️', desc: 'Iron arms the many.', fx: { war: 0.45, craft: 0.2, wood: 0.1 } },
  { id: 'law', name: 'Code of Laws', cost: 2925, req: ['writing'], era: 2, icon: '⚖️', desc: 'Written laws calm disputes.', fx: { stability: 0.2, happiness: 0.05 } },
  { id: 'mathematics', name: 'Mathematics', cost: 3375, req: ['writing', 'wheel'], era: 2, icon: '📐', desc: 'Measure, count, predict.', fx: { research: 0.25, defense: 0.1 } },
  { id: 'medicine', name: 'Herbal Medicine', cost: 2925, req: ['writing', 'husbandry'], era: 2, icon: '🌿', desc: 'Healers fight fever and rot.', fx: { health: 0.2, plague: -0.3 } },
  { id: 'philosophy', name: 'Philosophy', cost: 4500, req: ['law', 'mathematics'], era: 3, icon: '🏛️', desc: 'Questions about the good life.', fx: { research: 0.3, happiness: 0.08 } },
  { id: 'engineering', name: 'Engineering', cost: 4950, req: ['mathematics', 'masonry'], era: 3, icon: '🏗️', desc: 'Aqueducts, bridges, siegecraft.', fx: { defense: 0.3, war: 0.15, health: 0.1, stone: 0.2 } },
  { id: 'croprotation', name: 'Crop Rotation', cost: 4950, req: ['irrigation', 'mathematics'], era: 3, icon: '🔄', desc: 'Fields rest and recover.', fx: { food: 0.2, fertRegen: 0.6 } },
  { id: 'astronomy', name: 'Astronomy', cost: 5625, req: ['mathematics', 'sailing'], era: 3, icon: '🔭', desc: 'Stars guide sailors and calendars.', fx: { research: 0.15, trade: 0.15, travel: 0.15, food: 0.05 } },
  { id: 'banking', name: 'Banking', cost: 6750, req: ['currency', 'law'], era: 4, icon: '🏦', desc: 'Credit and interest.', fx: { trade: 0.35, stability: 0.05 } },
  { id: 'steel', name: 'Steel', cost: 7200, req: ['iron', 'engineering'], era: 4, icon: '🛡️', desc: 'Hard, flexible blades.', fx: { war: 0.4, craft: 0.25 } },
  { id: 'feudalism', name: 'Feudalism', cost: 6300, req: ['law', 'iron'], era: 4, icon: '🏰', desc: 'Oaths bind lords and vassals.', fx: { stability: 0.25, defense: 0.2 } },
  { id: 'sanitation', name: 'Sanitation', cost: 7650, req: ['medicine', 'engineering'], era: 4, icon: '🚰', desc: 'Clean water, fewer plagues.', fx: { plague: -0.5, health: 0.15 } },
  { id: 'printing', name: 'Printing', cost: 10800, req: ['philosophy', 'banking'], era: 5, icon: '📖', desc: 'Ideas spread like fire.', fx: { research: 0.5, happiness: 0.05, stability: 0.05 } },
  { id: 'navigation', name: 'Navigation', cost: 10800, req: ['astronomy', 'banking'], era: 5, icon: '🧭', desc: 'Ocean-going trade fleets.', fx: { trade: 0.3, travel: 0.25, food: 0.05 } },
  { id: 'gunpowder', name: 'Gunpowder', cost: 12600, req: ['steel', 'philosophy'], era: 5, icon: '💥', desc: 'Fire and thunder in war.', fx: { war: 0.6, defense: 0.2 } },
  { id: 'scientificmethod', name: 'Scientific Method', cost: 15300, req: ['printing'], era: 5, icon: '⚗️', desc: 'Doubt as a discipline.', fx: { research: 0.5, health: 0.2, food: 0.15 } },
];

// early discoveries come quicker; later ones demand real scholarship
for (const t of TECHS) t.cost = Math.round(t.cost * [0.5, 0.75, 1, 1, 1, 1][t.era]);

export const TECH_BY_ID: Record<string, Tech> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

export function emptyFx(): TechEffects {
  return { food: 1, wood: 1, stone: 1, ore: 1, craft: 1, war: 1, research: 1, trade: 1, health: 0, happiness: 0, defense: 1, spoil: 1, travel: 1, fertRegen: 1, plague: 1, stability: 0, sailing: 0 };
}

export function computeFx(techs: string[]): TechEffects {
  const fx = emptyFx();
  for (const id of techs) {
    const t = TECH_BY_ID[id];
    if (!t) continue;
    for (const k in t.fx) {
      const key = k as keyof TechEffects;
      const v = t.fx[key]!;
      if (key === 'health' || key === 'happiness' || key === 'stability' || key === 'sailing') fx[key] += v;
      else fx[key] *= 1 + v;
    }
  }
  return fx;
}

export function availableTechs(known: string[]): Tech[] {
  const set = new Set(known);
  return TECHS.filter((t) => !set.has(t.id) && t.req.every((r) => set.has(r)));
}

export function eraOf(known: string[]): number {
  let era = 0;
  for (const id of known) era = Math.max(era, TECH_BY_ID[id]?.era ?? 0);
  return era;
}
