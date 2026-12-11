// Ecological census, per-species habitat & depth rules, and schooling profiles for all 107 main species
// plus procedurally generated species across lakes, rivers, wetlands, lagoons, coral reefs, kelp forests,
// sandy shelves, open pelagic ocean, twilight canyons, seafloor holes, and abyssal trenches.
import { SPECIES } from './data/species';

const clamp = ( x, a, b ) => ( x < a ? a : x > b ? b : x );

export function hash32( a, b = 0, c = 0 ) {
	let h = ( Math.imul( a | 0, 374761393 ) ^ Math.imul( b | 0, 668265263 ) ^ Math.imul( c | 0, 1274126177 ) ^ 0x9e3779b9 ) >>> 0;
	h = Math.imul( h ^ ( h >>> 13 ), 1274126177 ) >>> 0;
	return ( h ^ ( h >>> 16 ) ) >>> 0;
}

export function seededRng( seed ) {
	let a = ( seed >>> 0 ) || 1;
	return () => {
		a = ( a + 0x6D2B79F5 ) | 0;
		let t = Math.imul( a ^ ( a >>> 15 ), 1 | a );
		t = ( t + Math.imul( t ^ ( t >>> 7 ), 61 | t ) ) ^ t;
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

// Water zones in Isle's world:
//   'lake'       inland freshwater lakes (deep & clear)
//   'river'      inland rivers, streams & tributary channels
//   'swamp'      freshwater wetlands, marshes, lily-pad backwaters
//   'estuary'    brackish river mouths & coastal mangrove flats
//   'lagoon'     sunlit shallow beaches, sandbars & seagrass meadows (0.7 - 12 m)
//   'reef'       coral reef crests, arches, caves & gardens (2.5 - 38 m)
//   'kelp'       kelp forest basins & rocky shelves (6 - 68 m)
//   'ocean'      open pelagic blue water & continental shelf (8 - 115 m)
//   'twilight'   deep twilight canyons, slopes & sinkhole shafts (55 - 145 m)
//   'abyss'      midnight abyssal trenches, deep holes & floor (110 - 250+ m)

// Vertical column preference:
//   depthFrac: [minFrac, maxFrac] where 0.0 = just beneath wave troughs, 1.0 = hugging seabed/bed
//   formation: 'solitary' | 'pair' | 'cloud' | 'ribbon' | 'baitball' | 'benthic'
const P = ( zones, school, formation, depthFrac, sizeRange = [ 0.82, 1.18 ], opts = {} ) => ( {
	zones,
	school,
	formation,
	depthFrac,
	sizeRange,
	minDepth: opts.minDepth ?? 0.6,
	maxDepth: opts.maxDepth ?? 400,
	benthic: opts.benthic ?? ( formation === 'benthic' ),
	midwaterStill: !! opts.midwaterStill,
} );

// Explicit biological profiles for all 107 main species
export const SPECIES_ECOLOGY = {
	// ---- Freshwater Lakes, Rivers & Wetlands ----
	'alligator-gar':                P( [ 'river', 'swamp', 'estuary' ], [ 1, 2 ], 'solitary', [ 0.12, 0.55 ], [ 0.72, 1.18 ], { minDepth: 1.1 } ),
	'american-paddlefish':          P( [ 'lake', 'river' ], [ 1, 3 ], 'solitary', [ 0.28, 0.72 ], [ 0.75, 1.15 ], { minDepth: 1.8 } ),
	'arapaima':                     P( [ 'river', 'swamp', 'lake' ], [ 1, 2 ], 'solitary', [ 0.15, 0.62 ], [ 0.70, 1.16 ], { minDepth: 1.4 } ),
	'atlantic-salmon':              P( [ 'river', 'lake', 'estuary', 'ocean' ], [ 12, 36 ], 'ribbon', [ 0.18, 0.58 ], [ 0.78, 1.22 ], { minDepth: 1.0 } ),
	'australian-lungfish':          P( [ 'river', 'swamp' ], [ 1, 2 ], 'benthic', [ 0.72, 0.96 ], [ 0.76, 1.14 ], { minDepth: 0.8, benthic: false } ),
	'beluga-sturgeon':              P( [ 'lake', 'river', 'estuary', 'ocean' ], [ 1, 1 ], 'solitary', [ 0.68, 0.94 ], [ 0.62, 1.12 ], { minDepth: 2.4 } ),
	'bluegill':                     P( [ 'lake', 'swamp', 'river' ], [ 16, 48 ], 'cloud', [ 0.25, 0.72 ], [ 0.75, 1.25 ], { minDepth: 0.65 } ),
	'bowfin':                       P( [ 'swamp', 'lake', 'river' ], [ 1, 2 ], 'solitary', [ 0.55, 0.88 ], [ 0.80, 1.20 ], { minDepth: 0.7 } ),
	'brown-trout':                  P( [ 'river', 'lake' ], [ 10, 26 ], 'ribbon', [ 0.22, 0.68 ], [ 0.75, 1.25 ], { minDepth: 0.75 } ),
	'channel-catfish':              P( [ 'river', 'lake', 'swamp' ], [ 1, 4 ], 'solitary', [ 0.74, 0.96 ], [ 0.75, 1.25 ], { minDepth: 0.9 } ),
	'common-carp':                  P( [ 'lake', 'river', 'swamp' ], [ 10, 28 ], 'shoal', [ 0.55, 0.90 ], [ 0.74, 1.26 ], { minDepth: 0.8 } ),
	'discus':                       P( [ 'river', 'swamp', 'lake' ], [ 14, 34 ], 'cloud', [ 0.32, 0.75 ], [ 0.82, 1.22 ], { minDepth: 0.7 } ),
	'electric-eel':                 P( [ 'swamp', 'river' ], [ 1, 1 ], 'solitary', [ 0.62, 0.92 ], [ 0.72, 1.15 ], { minDepth: 0.85 } ),
	'european-eel':                 P( [ 'river', 'swamp', 'estuary', 'kelp' ], [ 1, 3 ], 'solitary', [ 0.68, 0.95 ], [ 0.78, 1.22 ], { minDepth: 0.7 } ),
	'freshwater-angelfish':         P( [ 'river', 'swamp', 'lake' ], [ 12, 32 ], 'cloud', [ 0.28, 0.72 ], [ 0.82, 1.28 ], { minDepth: 0.65 } ),
	'goldfish':                     P( [ 'swamp', 'lake' ], [ 14, 42 ], 'cloud', [ 0.24, 0.72 ], [ 0.75, 1.35 ], { minDepth: 0.55 } ),
	'guppy':                        P( [ 'swamp', 'river', 'lake' ], [ 35, 110 ], 'cloud', [ 0.08, 0.42 ], [ 0.85, 1.45 ], { minDepth: 0.45 } ),
	'koi-carp':                     P( [ 'lake', 'swamp' ], [ 10, 26 ], 'ribbon', [ 0.16, 0.62 ], [ 0.78, 1.28 ], { minDepth: 0.7 } ),
	'largemouth-bass':              P( [ 'lake', 'river', 'swamp' ], [ 1, 4 ], 'solitary', [ 0.30, 0.74 ], [ 0.78, 1.28 ], { minDepth: 0.85 } ),
	'mexican-tetra-cave-form':      P( [ 'river', 'lake', 'twilight' ], [ 24, 70 ], 'cloud', [ 0.45, 0.85 ], [ 0.85, 1.25 ], { minDepth: 0.7 } ),
	'neon-tetra':                   P( [ 'river', 'swamp', 'lake' ], [ 70, 185 ], 'baitball', [ 0.25, 0.68 ], [ 0.88, 1.42 ], { minDepth: 0.5 } ),
	'nile-tilapia':                 P( [ 'lake', 'river', 'swamp', 'estuary' ], [ 16, 48 ], 'ribbon', [ 0.32, 0.78 ], [ 0.78, 1.22 ], { minDepth: 0.75 } ),
	'northern-pike':                P( [ 'lake', 'river', 'swamp' ], [ 1, 1 ], 'solitary', [ 0.28, 0.72 ], [ 0.78, 1.26 ], { minDepth: 0.9 } ),
	'oscar':                        P( [ 'river', 'lake', 'swamp' ], [ 2, 5 ], 'pair', [ 0.38, 0.78 ], [ 0.80, 1.24 ], { minDepth: 0.75 } ),
	'pearl-gourami':                P( [ 'swamp', 'lake' ], [ 12, 30 ], 'cloud', [ 0.14, 0.52 ], [ 0.85, 1.32 ], { minDepth: 0.5 } ),
	'rainbow-trout':                P( [ 'river', 'lake' ], [ 14, 42 ], 'ribbon', [ 0.18, 0.62 ], [ 0.76, 1.24 ], { minDepth: 0.75 } ),
	'red-bellied-piranha':          P( [ 'river', 'lake', 'swamp' ], [ 28, 85 ], 'baitball', [ 0.28, 0.72 ], [ 0.80, 1.22 ], { minDepth: 0.8 } ),
	'round-goby':                   P( [ 'lake', 'river', 'estuary' ], [ 10, 26 ], 'cloud', [ 0.76, 0.96 ], [ 0.80, 1.25 ], { minDepth: 0.55 } ),
	'sea-lamprey':                  P( [ 'river', 'lake', 'estuary', 'ocean' ], [ 1, 3 ], 'solitary', [ 0.55, 0.88 ], [ 0.78, 1.18 ], { minDepth: 0.9 } ),
	'siamese-fighting-fish':        P( [ 'swamp' ], [ 1, 3 ], 'solitary', [ 0.10, 0.45 ], [ 0.95, 1.48 ], { minDepth: 0.45 } ),
	'silver-arowana':               P( [ 'river', 'swamp', 'lake' ], [ 1, 3 ], 'solitary', [ 0.06, 0.28 ], [ 0.80, 1.22 ], { minDepth: 0.9 } ),
	'sockeye-salmon':               P( [ 'river', 'lake', 'estuary' ], [ 18, 56 ], 'ribbon', [ 0.22, 0.66 ], [ 0.80, 1.20 ], { minDepth: 0.8 } ),
	'walleye':                      P( [ 'lake', 'river' ], [ 10, 24 ], 'ribbon', [ 0.52, 0.86 ], [ 0.78, 1.22 ], { minDepth: 1.1 } ),
	'wels-catfish':                 P( [ 'lake', 'river' ], [ 1, 1 ], 'solitary', [ 0.74, 0.95 ], [ 0.68, 1.15 ], { minDepth: 1.8 } ),
	'yellow-perch':                 P( [ 'lake', 'river' ], [ 22, 68 ], 'ribbon', [ 0.38, 0.80 ], [ 0.78, 1.24 ], { minDepth: 0.75 } ),
	'zebrafish':                    P( [ 'river', 'swamp', 'lake' ], [ 50, 145 ], 'baitball', [ 0.10, 0.48 ], [ 0.90, 1.45 ], { minDepth: 0.45 } ),

	// ---- Estuaries, Shallow Lagoons, Seagrass & Sandy Shelves ----
	'atlantic-mudskipper':          P( [ 'estuary', 'swamp', 'lagoon' ], [ 10, 22 ], 'cloud', [ 0.68, 0.95 ], [ 0.82, 1.25 ], { minDepth: 0.45, maxDepth: 6 } ),
	'atlantic-tarpon':              P( [ 'estuary', 'lagoon', 'reef', 'ocean' ], [ 10, 26 ], 'ribbon', [ 0.14, 0.56 ], [ 0.72, 1.18 ], { minDepth: 1.6 } ),
	'bay-pipefish':                 P( [ 'lagoon', 'estuary', 'reef' ], [ 10, 24 ], 'cloud', [ 0.52, 0.88 ], [ 0.85, 1.28 ], { minDepth: 0.7, maxDepth: 18 } ),
	'bonefish':                     P( [ 'lagoon', 'reef', 'estuary' ], [ 28, 88 ], 'ribbon', [ 0.48, 0.86 ], [ 0.78, 1.22 ], { minDepth: 0.9, maxDepth: 26 } ),
	'european-plaice':              P( [ 'lagoon', 'kelp', 'ocean' ], [ 1, 3 ], 'benthic', [ 0.88, 0.98 ], [ 0.78, 1.24 ], { minDepth: 1.4, maxDepth: 75, benthic: true } ),
	'peacock-flounder':             P( [ 'lagoon', 'reef' ], [ 1, 2 ], 'benthic', [ 0.88, 0.98 ], [ 0.80, 1.25 ], { minDepth: 1.1, maxDepth: 42, benthic: true } ),
	'smalltooth-sawfish':           P( [ 'estuary', 'lagoon', 'reef' ], [ 1, 1 ], 'solitary', [ 0.68, 0.94 ], [ 0.62, 1.08 ], { minDepth: 2.2, maxDepth: 45 } ),
	'southern-stingray':            P( [ 'lagoon', 'reef', 'estuary' ], [ 1, 3 ], 'benthic', [ 0.76, 0.96 ], [ 0.74, 1.20 ], { minDepth: 1.2, maxDepth: 45, benthic: true } ),
	'thornback-skate':              P( [ 'kelp', 'ocean', 'twilight' ], [ 1, 2 ], 'benthic', [ 0.82, 0.97 ], [ 0.78, 1.22 ], { minDepth: 4.0, maxDepth: 120, benthic: true } ),

	// ---- Coral Reefs & Tropical Gardens (including the 4 canonical Syngnathids) ----
	'lined-seahorse':               P( [ 'reef', 'lagoon', 'estuary' ], [ 2, 5 ], 'pair', [ 0.48, 0.86 ], [ 0.85, 1.32 ], { minDepth: 1.0, maxDepth: 28 } ),
	'bargibants-pygmy-seahorse':    P( [ 'reef' ], [ 3, 6 ], 'pair', [ 0.45, 0.84 ], [ 1.15, 1.75 ], { minDepth: 2.0, maxDepth: 38 } ),
	'leafy-seadragon':              P( [ 'kelp', 'reef', 'lagoon' ], [ 1, 3 ], 'pair', [ 0.42, 0.82 ], [ 0.85, 1.28 ], { minDepth: 2.2, maxDepth: 42 } ),
	'weedy-seadragon':              P( [ 'kelp', 'reef', 'lagoon' ], [ 1, 3 ], 'pair', [ 0.44, 0.84 ], [ 0.85, 1.26 ], { minDepth: 2.2, maxDepth: 46 } ),
	'blue-tang':                    P( [ 'reef', 'lagoon' ], [ 24, 72 ], 'cloud', [ 0.28, 0.76 ], [ 0.78, 1.22 ], { minDepth: 1.2, maxDepth: 38 } ),
	'bluebarred-parrotfish':        P( [ 'reef', 'lagoon' ], [ 10, 22 ], 'shoal', [ 0.38, 0.82 ], [ 0.76, 1.20 ], { minDepth: 1.5, maxDepth: 36 } ),
	'bluestreak-cleaner-wrasse':    P( [ 'reef', 'lagoon' ], [ 14, 36 ], 'cloud', [ 0.35, 0.80 ], [ 0.85, 1.30 ], { minDepth: 1.2, maxDepth: 38 } ),
	'clown-triggerfish':            P( [ 'reef' ], [ 1, 2 ], 'solitary', [ 0.32, 0.78 ], [ 0.78, 1.20 ], { minDepth: 1.8, maxDepth: 45 } ),
	'copperband-butterflyfish':     P( [ 'reef', 'lagoon' ], [ 12, 28 ], 'cloud', [ 0.30, 0.78 ], [ 0.82, 1.24 ], { minDepth: 1.3, maxDepth: 36 } ),
	'emperor-angelfish':            P( [ 'reef' ], [ 1, 3 ], 'pair', [ 0.34, 0.80 ], [ 0.80, 1.24 ], { minDepth: 1.8, maxDepth: 45 } ),
	'giant-moray':                  P( [ 'reef', 'kelp' ], [ 1, 1 ], 'solitary', [ 0.68, 0.94 ], [ 0.70, 1.15 ], { minDepth: 2.2, maxDepth: 50 } ),
	'giant-trevally':               P( [ 'reef', 'lagoon', 'ocean' ], [ 12, 34 ], 'ribbon', [ 0.20, 0.68 ], [ 0.72, 1.18 ], { minDepth: 2.0, maxDepth: 75 } ),
	'great-barracuda':              P( [ 'reef', 'lagoon', 'ocean' ], [ 14, 42 ], 'ribbon', [ 0.14, 0.56 ], [ 0.74, 1.20 ], { minDepth: 1.8, maxDepth: 70 } ),
	'green-moray':                  P( [ 'reef', 'lagoon' ], [ 1, 1 ], 'solitary', [ 0.70, 0.95 ], [ 0.72, 1.16 ], { minDepth: 1.8, maxDepth: 42 } ),
	'humphead-wrasse':              P( [ 'reef' ], [ 1, 2 ], 'solitary', [ 0.32, 0.76 ], [ 0.68, 1.16 ], { minDepth: 2.8, maxDepth: 55 } ),
	'longhorn-cowfish':             P( [ 'reef', 'lagoon' ], [ 1, 3 ], 'pair', [ 0.42, 0.82 ], [ 0.78, 1.20 ], { minDepth: 1.4, maxDepth: 38 } ),
	'nassau-grouper':               P( [ 'reef', 'kelp' ], [ 1, 3 ], 'solitary', [ 0.52, 0.88 ], [ 0.76, 1.22 ], { minDepth: 2.4, maxDepth: 65 } ),
	'nurse-shark':                  P( [ 'reef', 'lagoon' ], [ 1, 2 ], 'solitary', [ 0.68, 0.93 ], [ 0.68, 1.12 ], { minDepth: 2.0, maxDepth: 55 } ),
	'ocellaris-clownfish':          P( [ 'reef', 'lagoon' ], [ 12, 28 ], 'cloud', [ 0.42, 0.84 ], [ 0.85, 1.32 ], { minDepth: 1.1, maxDepth: 32 } ),
	'porcupinefish':                P( [ 'reef', 'lagoon' ], [ 1, 3 ], 'solitary', [ 0.40, 0.82 ], [ 0.80, 1.25 ], { minDepth: 1.4, maxDepth: 42 } ),
	'red-lionfish':                 P( [ 'reef', 'kelp' ], [ 1, 4 ], 'pair', [ 0.44, 0.84 ], [ 0.80, 1.26 ], { minDepth: 1.8, maxDepth: 55 } ),
	'reef-manta-ray':               P( [ 'reef', 'ocean', 'lagoon' ], [ 1, 3 ], 'pair', [ 0.18, 0.58 ], [ 0.68, 1.14 ], { minDepth: 3.2, maxDepth: 95 } ),
	'reef-stonefish':               P( [ 'reef', 'lagoon' ], [ 1, 1 ], 'benthic', [ 0.86, 0.98 ], [ 0.82, 1.24 ], { minDepth: 1.5, maxDepth: 42, benthic: true } ),
	'sergeant-major':               P( [ 'reef', 'lagoon' ], [ 45, 140 ], 'cloud', [ 0.16, 0.66 ], [ 0.78, 1.24 ], { minDepth: 1.0, maxDepth: 34 } ),
	'warty-frogfish':               P( [ 'reef', 'lagoon' ], [ 1, 2 ], 'benthic', [ 0.82, 0.97 ], [ 0.85, 1.32 ], { minDepth: 1.6, maxDepth: 38, benthic: true } ),

	// ---- Kelp Forests, Rocky Coasts & Temperate Shelves ----
	'atlantic-cod':                 P( [ 'kelp', 'ocean', 'twilight' ], [ 20, 62 ], 'ribbon', [ 0.50, 0.86 ], [ 0.75, 1.22 ], { minDepth: 5.0, maxDepth: 140 } ),
	'atlantic-herring':             P( [ 'kelp', 'ocean', 'reef' ], [ 95, 200 ], 'baitball', [ 0.16, 0.64 ], [ 0.80, 1.20 ], { minDepth: 3.0, maxDepth: 110 } ),
	'atlantic-wolffish':            P( [ 'kelp', 'twilight' ], [ 1, 2 ], 'solitary', [ 0.72, 0.94 ], [ 0.76, 1.18 ], { minDepth: 5.0, maxDepth: 120 } ),
	'pacific-angelshark':           P( [ 'kelp', 'lagoon' ], [ 1, 2 ], 'benthic', [ 0.84, 0.97 ], [ 0.74, 1.16 ], { minDepth: 3.0, maxDepth: 75, benthic: true } ),
	'pacific-herring':              P( [ 'kelp', 'ocean', 'lagoon' ], [ 90, 195 ], 'baitball', [ 0.16, 0.62 ], [ 0.80, 1.20 ], { minDepth: 2.5, maxDepth: 100 } ),
	'pacific-sardine':              P( [ 'ocean', 'kelp', 'reef', 'lagoon' ], [ 115, 200 ], 'baitball', [ 0.12, 0.58 ], [ 0.82, 1.22 ], { minDepth: 2.2, maxDepth: 95 } ),
	'tompot-blenny':                P( [ 'kelp', 'reef' ], [ 2, 5 ], 'pair', [ 0.72, 0.95 ], [ 0.82, 1.26 ], { minDepth: 1.8, maxDepth: 38 } ),

	// ---- Open Pelagic Ocean, Speedsters & Giants ----
	'atlantic-bluefin-tuna':        P( [ 'ocean', 'twilight' ], [ 12, 32 ], 'ribbon', [ 0.16, 0.62 ], [ 0.68, 1.15 ], { minDepth: 6.0, maxDepth: 160 } ),
	'atlantic-mackerel':            P( [ 'ocean', 'kelp', 'reef' ], [ 70, 175 ], 'baitball', [ 0.14, 0.58 ], [ 0.80, 1.22 ], { minDepth: 3.0, maxDepth: 105 } ),
	'blue-marlin':                  P( [ 'ocean' ], [ 1, 2 ], 'solitary', [ 0.12, 0.52 ], [ 0.68, 1.14 ], { minDepth: 7.0, maxDepth: 130 } ),
	'blue-shark':                   P( [ 'ocean', 'twilight' ], [ 1, 3 ], 'solitary', [ 0.18, 0.66 ], [ 0.70, 1.14 ], { minDepth: 6.0, maxDepth: 150 } ),
	'great-white-shark':            P( [ 'ocean', 'kelp', 'reef' ], [ 1, 1 ], 'solitary', [ 0.22, 0.68 ], [ 0.64, 1.10 ], { minDepth: 6.0, maxDepth: 140 } ),
	'live-sharksucker':             P( [ 'ocean', 'reef' ], [ 2, 5 ], 'pair', [ 0.22, 0.65 ], [ 0.76, 1.18 ], { minDepth: 3.0, maxDepth: 95 } ),
	'mahi-mahi':                    P( [ 'ocean', 'reef' ], [ 12, 36 ], 'ribbon', [ 0.08, 0.42 ], [ 0.74, 1.18 ], { minDepth: 3.5, maxDepth: 85 } ),
	'ocean-sunfish':                P( [ 'ocean', 'twilight' ], [ 1, 2 ], 'solitary', [ 0.16, 0.62 ], [ 0.68, 1.15 ], { minDepth: 6.5, maxDepth: 160, benthic: false, midwaterStill: true } ),
	'sailfish':                     P( [ 'ocean', 'reef' ], [ 1, 3 ], 'solitary', [ 0.10, 0.46 ], [ 0.70, 1.14 ], { minDepth: 5.5, maxDepth: 110 } ),
	'scalloped-hammerhead':         P( [ 'ocean', 'reef', 'kelp', 'twilight' ], [ 10, 26 ], 'ribbon', [ 0.24, 0.70 ], [ 0.66, 1.08 ], { minDepth: 6.0, maxDepth: 145 } ),
	'shortfin-mako':                P( [ 'ocean', 'twilight' ], [ 1, 1 ], 'solitary', [ 0.16, 0.60 ], [ 0.68, 1.12 ], { minDepth: 6.5, maxDepth: 150 } ),
	'skipjack-tuna':                P( [ 'ocean', 'reef', 'kelp' ], [ 32, 95 ], 'ribbon', [ 0.14, 0.58 ], [ 0.76, 1.20 ], { minDepth: 4.0, maxDepth: 115 } ),
	'swordfish':                    P( [ 'ocean', 'twilight', 'abyss' ], [ 1, 1 ], 'solitary', [ 0.20, 0.74 ], [ 0.70, 1.14 ], { minDepth: 7.5, maxDepth: 210 } ),
	'tiger-shark':                  P( [ 'ocean', 'reef', 'lagoon' ], [ 1, 1 ], 'solitary', [ 0.26, 0.74 ], [ 0.64, 1.08 ], { minDepth: 4.5, maxDepth: 120 } ),
	'tropical-two-wing-flyingfish': P( [ 'ocean', 'reef', 'lagoon' ], [ 45, 130 ], 'ribbon', [ 0.05, 0.26 ], [ 0.80, 1.24 ], { minDepth: 2.0, maxDepth: 80 } ),
	'whale-shark':                  P( [ 'ocean', 'twilight' ], [ 1, 1 ], 'solitary', [ 0.14, 0.52 ], [ 0.52, 0.96 ], { minDepth: 11.0, maxDepth: 185 } ),
	'yellowfin-tuna':               P( [ 'ocean', 'twilight' ], [ 16, 48 ], 'ribbon', [ 0.16, 0.60 ], [ 0.70, 1.14 ], { minDepth: 5.5, maxDepth: 140 } ),

	// ---- Deep Ocean: Twilight Canyons, Seafloor Holes & Abyssal Trenches ----
	'atlantic-halibut':             P( [ 'twilight', 'abyss', 'kelp' ], [ 1, 2 ], 'benthic', [ 0.86, 0.97 ], [ 0.70, 1.18 ], { minDepth: 18.0, maxDepth: 260, benthic: true } ),
	'black-dragonfish':             P( [ 'twilight', 'abyss' ], [ 1, 3 ], 'solitary', [ 0.35, 0.80 ], [ 0.82, 1.32 ], { minDepth: 32.0, maxDepth: 300 } ),
	'blue-lanternfish':             P( [ 'twilight', 'abyss', 'ocean' ], [ 65, 180 ], 'baitball', [ 0.30, 0.78 ], [ 0.88, 1.38 ], { minDepth: 24.0, maxDepth: 280 } ),
	'giant-oarfish':                P( [ 'twilight', 'abyss' ], [ 1, 1 ], 'solitary', [ 0.25, 0.72 ], [ 0.56, 0.98 ], { minDepth: 28.0, maxDepth: 300 } ),
	'greenland-shark':              P( [ 'abyss', 'twilight' ], [ 1, 1 ], 'solitary', [ 0.55, 0.88 ], [ 0.62, 1.06 ], { minDepth: 35.0, maxDepth: 320 } ),
	'humpback-anglerfish':          P( [ 'abyss', 'twilight' ], [ 1, 2 ], 'solitary', [ 0.36, 0.76 ], [ 0.90, 1.48 ], { minDepth: 34.0, maxDepth: 320, benthic: false, midwaterStill: true } ),
	'mariana-snailfish':            P( [ 'abyss', 'twilight' ], [ 10, 24 ], 'cloud', [ 0.74, 0.95 ], [ 0.85, 1.35 ], { minDepth: 40.0, maxDepth: 350 } ),
	'pacific-hagfish':              P( [ 'abyss', 'twilight' ], [ 10, 22 ], 'shoal', [ 0.80, 0.96 ], [ 0.80, 1.25 ], { minDepth: 28.0, maxDepth: 320 } ),
	'pelican-eel':                  P( [ 'abyss', 'twilight' ], [ 1, 2 ], 'solitary', [ 0.38, 0.82 ], [ 0.80, 1.28 ], { minDepth: 36.0, maxDepth: 320 } ),
	'roundnose-grenadier':          P( [ 'twilight', 'abyss' ], [ 12, 32 ], 'ribbon', [ 0.62, 0.90 ], [ 0.78, 1.22 ], { minDepth: 28.0, maxDepth: 300 } ),
	'sloane-s-viperfish':           P( [ 'twilight', 'abyss' ], [ 1, 3 ], 'solitary', [ 0.34, 0.78 ], [ 0.85, 1.36 ], { minDepth: 30.0, maxDepth: 300 } ),
	'spotted-ratfish':              P( [ 'twilight', 'kelp', 'abyss' ], [ 2, 5 ], 'pair', [ 0.66, 0.92 ], [ 0.78, 1.22 ], { minDepth: 16.0, maxDepth: 260 } ),
	'west-indian-ocean-coelacanth': P( [ 'twilight', 'abyss' ], [ 1, 2 ], 'solitary', [ 0.58, 0.88 ], [ 0.74, 1.16 ], { minDepth: 26.0, maxDepth: 280 } ),
};

// Map generator HabitatIds ('reef', 'amazon', 'hadal', ...) -> Isle world zones
export const GEN_HABITAT_ZONES = {
	lake:       [ 'lake' ],
	stream:     [ 'river', 'lake' ],
	river:      [ 'river', 'estuary' ],
	amazon:     [ 'river', 'swamp' ],
	swamp:      [ 'swamp', 'river' ],
	cave:       [ 'river', 'lake', 'twilight' ],
	estuary:    [ 'estuary', 'lagoon', 'river' ],
	ornamental: [ 'reef', 'swamp', 'lagoon' ],
	reef:       [ 'reef', 'lagoon' ],
	seagrass:   [ 'lagoon', 'reef', 'estuary' ],
	sandflat:   [ 'lagoon', 'kelp', 'ocean' ],
	kelp:       [ 'kelp', 'reef' ],
	rocky:      [ 'kelp', 'reef', 'lagoon' ],
	pelagic:    [ 'ocean', 'kelp', 'twilight' ],
	polar:      [ 'kelp', 'twilight', 'abyss' ],
	twilight:   [ 'twilight', 'abyss', 'ocean' ],
	abyss:      [ 'abyss', 'twilight' ],
	hadal:      [ 'abyss' ],
};

// Infer an authentic ecological & schooling profile for any procedurally generated species
export function profileForSpecies( sp, meta = null ) {
	if ( sp && SPECIES_ECOLOGY[ sp.id ] ) return SPECIES_ECOLOGY[ sp.id ];
	const hid = ( meta && meta.habitat ) || 'reef';
	const zones = GEN_HABITAT_ZONES[ hid ] || [ 'reef', 'ocean' ];
	const lenM = ( sp && sp.lenM ) || ( meta && meta.lenM ) || 0.28;
	const mode = ( sp && sp.swim && sp.swim.mode ) || ( meta && meta.swim ) || 'subcarangiform';
	const isHorse = !! ( ( sp && sp.horse ) || ( meta && meta.kind === 'horse' ) );
	const isFlat = sp && ( sp.plan === 'flatR' || sp.plan === 'flatL' );
	const isRay = sp && sp.plan === 'ray';

	if ( isHorse ) {
		const colony = lenM < 0.14;
		return P( zones, colony ? [ 10, 18 ] : [ 1, 3 ], colony ? 'cloud' : 'pair', [ 0.44, 0.84 ], [ 0.82, 1.32 ], { minDepth: 0.8 } );
	}
	if ( isFlat || mode === 'still' ) {
		const midStill = hid === 'twilight' || hid === 'abyss' || hid === 'pelagic';
		return P( zones, [ 1, 2 ], midStill ? 'solitary' : 'benthic', midStill ? [ 0.35, 0.78 ] : [ 0.85, 0.97 ], [ 0.78, 1.28 ], { benthic: ! midStill, midwaterStill: midStill } );
	}
	if ( isRay ) {
		return P( zones, lenM > 1.8 ? [ 1, 3 ] : [ 1, 4 ], 'pair', [ 0.30, 0.86 ], [ 0.74, 1.20 ] );
	}
	if ( mode === 'anguilliform' || mode === 'selachian' || lenM >= 1.45 ) {
		return P( zones, [ 1, 2 ], 'solitary', mode === 'anguilliform' ? [ 0.62, 0.92 ] : [ 0.22, 0.70 ], [ 0.70, 1.22 ] );
	}
	// Generated schooling species! Small & agile generated species form realistic schools from 10 to 200 fishes
	if ( lenM <= 0.16 ) {
		const big = mode === 'carangiform' || mode === 'thunniform' || hid === 'pelagic' || hid === 'amazon' || hid === 'twilight';
		return P( zones, big ? [ 65, 195 ] : [ 28, 95 ], big ? 'baitball' : 'cloud', hid === 'swamp' ? [ 0.12, 0.55 ] : [ 0.20, 0.72 ], [ 0.82, 1.36 ] );
	}
	if ( lenM <= 0.48 ) {
		const fast = mode === 'thunniform' || mode === 'carangiform';
		return P( zones, fast ? [ 35, 145 ] : [ 12, 46 ], fast ? 'ribbon' : 'cloud', [ 0.18, 0.74 ], [ 0.78, 1.28 ] );
	}
	if ( mode === 'thunniform' || mode === 'carangiform' ) {
		return P( zones, [ 10, 34 ], 'ribbon', [ 0.16, 0.64 ], [ 0.74, 1.20 ] );
	}
	return P( zones, [ 1, 4 ], 'pair', [ 0.32, 0.80 ], [ 0.76, 1.24 ] );
}

// Classify a virtual world sample (from ArchipelagoData.worldSample) into an ecological zone
const _ws = { h: 0, wet: 0, swamp: 0, fresh: 0, body: 1, level: 0, seaDist: 0 };

export function sampleWaterZone( data, vx, vz, seaLevel = 0 ) {
	if ( ! data || ! data.worldSample ) return null;
	data.worldSample( vx, vz, _ws );
	const depth = seaLevel - _ws.h;
	if ( depth < 0.48 ) return null;
	const b = _ws.body;
	if ( b === 2 ) return { zone: 'lake', depth, floor: _ws.h, fresh: true };
	if ( b === 3 || b === 4 ) return { zone: 'river', depth, floor: _ws.h, fresh: true };
	if ( b === 5 || ( _ws.swamp > 0.38 && _ws.fresh > 0.2 ) ) return { zone: 'swamp', depth, floor: _ws.h, fresh: true };
	if ( b === 6 ) return { zone: 'estuary', depth, floor: _ws.h, fresh: false };
	// Saltwater sea & ocean zones stratified by bathymetric depth & coastal distance
	if ( depth >= 122 ) return { zone: 'abyss', depth, floor: _ws.h, fresh: false };
	if ( depth >= 66 ) return { zone: 'twilight', depth, floor: _ws.h, fresh: false };
	if ( depth < 11.5 ) return { zone: _ws.seaDist < 95 ? 'lagoon' : 'reef', depth, floor: _ws.h, fresh: false };
	if ( depth < 36 ) {
		// Alternate deterministically between sunlit coral reef gardens and kelp shelves
		const reefMix = Math.sin( vx * 0.0042 + Math.cos( vz * 0.0037 ) * 1.4 );
		return { zone: reefMix > - 0.28 ? 'reef' : 'kelp', depth, floor: _ws.h, fresh: false };
	}
	const kelpMix = Math.cos( vx * 0.0031 - vz * 0.0036 );
	return { zone: depth < 58 && kelpMix > 0.15 ? 'kelp' : 'ocean', depth, floor: _ws.h, fresh: false };
}

//Starter priority list covering EVERY habitat (lakes, rivers, wetlands, lagoons, coral reefs, kelp, ocean, twilight, abyss)
// across all sizes (2.7 cm pygmy seahorse & 3 cm neon tetra -> 2.5 m arapaima & manta -> 8 m oarfish & 12 m whale shark)
// so world load immediately brings every water body to life while background workers bake the rest!
export const STARTER_ATLAS_IDS = [
	// Lakes, Rivers & Wetlands (all sizes + shiny schools)
	'neon-tetra', 'zebrafish', 'guppy', 'rainbow-trout', 'koi-carp', 'bluegill', 'yellow-perch',
	'red-bellied-piranha', 'discus', 'freshwater-angelfish', 'pearl-gourami', 'siamese-fighting-fish',
	'silver-arowana', 'arapaima', 'alligator-gar', 'northern-pike', 'largemouth-bass', 'wels-catfish',
	// Shallow Lagoons, Estuaries & Coral Reefs
	'ocellaris-clownfish', 'blue-tang', 'sergeant-major', 'copperband-butterflyfish', 'emperor-angelfish',
	'clown-triggerfish', 'bluebarred-parrotfish', 'red-lionfish', 'reef-stonefish', 'warty-frogfish',
	'peacock-flounder', 'southern-stingray', 'reef-manta-ray', 'bonefish', 'atlantic-tarpon',
	'lined-seahorse', 'bargibants-pygmy-seahorse', 'giant-moray', 'nurse-shark',
	// Kelp Forests & Open Pelagic Ocean (shiny schools 50-200 + ocean giants)
	'pacific-sardine', 'atlantic-herring', 'atlantic-mackerel', 'skipjack-tuna', 'yellowfin-tuna',
	'atlantic-bluefin-tuna', 'mahi-mahi', 'giant-trevally', 'great-barracuda', 'tropical-two-wing-flyingfish',
	'leafy-seadragon', 'weedy-seadragon', 'scalloped-hammerhead', 'great-white-shark', 'blue-marlin',
	'sailfish', 'ocean-sunfish', 'whale-shark',
	// Deep Ocean, Twilight Canyons, Seafloor Holes & Abyssal Trenches
	'blue-lanternfish', 'humpback-anglerfish', 'black-dragonfish', 'sloane-s-viperfish',
	'pelican-eel', 'giant-oarfish', 'west-indian-ocean-coelacanth', 'mariana-snailfish',
	'roundnose-grenadier', 'greenland-shark', 'atlantic-halibut',
];

// Build species lookup pools per zone from whatever keys are currently ready in FishLife/FishBakeStore
export function buildZonePools( availableKeys, getMeta ) {
	const pools = {
		lake: [], river: [], swamp: [], estuary: [],
		lagoon: [], reef: [], kelp: [], ocean: [], twilight: [], abyss: [],
	};
	const spById = new Map( SPECIES.map( ( s ) => [ s.id, s ] ) );
	for ( const key of availableKeys ) {
		let sp = null, meta = null;
		if ( key.startsWith( 'atlas:' ) ) {
			sp = spById.get( key.slice( 6 ) ) || null;
			if ( ! sp ) continue;
		} else {
			meta = getMeta ? getMeta( key ) : null;
			if ( ! meta ) continue;
		}
		const prof = profileForSpecies( sp, meta );
		const entry = { key, sp, meta, prof };
		for ( const z of prof.zones ) {
			if ( pools[ z ] ) pools[ z ].push( entry );
		}
	}
	return pools;
}

// Scan an island's explicit hydrological features (lakes, rivers, wetlands/marshes) to create exact anchor sites
export function scanIslandHydroSites( data, desc, seaLevel = 0 ) {
	const sites = [];
	if ( ! data || ! desc ) return sites;
	const grid = data.gridFor( desc );
	if ( ! grid ) return sites;

	const tryAdd = ( vx, vz, fallbackZone, salt ) => {
		let bestVX = vx, bestVZ = vz, bestD = - 1;
		// Probe small cross around feature coordinate to sit cleanly in the deepest nearby channel/pool
		const probes = [ [ 0, 0 ], [ 7, 0 ], [ - 7, 0 ], [ 0, 7 ], [ 0, - 7 ], [ 14, 10 ], [ - 14, - 10 ], [ - 12, 12 ], [ 12, - 12 ] ];
		for ( let i = 0; i < probes.length; i ++ ) {
			const px = vx + probes[ i ][ 0 ], pz = vz + probes[ i ][ 1 ];
			data.worldSample( px, pz, _ws );
			const d = seaLevel - _ws.h;
			if ( d > bestD && ( _ws.body >= 2 || _ws.wet > 0 || _ws.swamp > 0.25 ) ) {
				bestD = d; bestVX = px; bestVZ = pz;
			}
		}
		if ( bestD < 0.52 ) return;
		const zInfo = sampleWaterZone( data, bestVX, bestVZ, seaLevel );
		const zone = zInfo ? zInfo.zone : fallbackZone;
		const id = `hydro:${ desc.key }:${ zone }:${ Math.round( bestVX ) }:${ Math.round( bestVZ ) }:${ salt }`;
		sites.push( { id, vx: bestVX, vz: bestVZ, zone, depth: bestD, seed: hash32( Math.round( bestVX ), Math.round( bestVZ ), salt ) } );
	};

	// 1. Every lake: center + rim bays for larger lakes
	for ( let i = 0; i < ( grid.lakes || [] ).length; i ++ ) {
		const lk = grid.lakes[ i ];
		const cx = desc.cx + lk.x, cz = desc.cz + lk.z;
		tryAdd( cx, cz, 'lake', 100 + i * 7 );
		const r = Math.max( 18, ( lk.r || 40 ) * 0.48 );
		const nSub = clamp( Math.floor( ( lk.r || 40 ) / 32 ), 1, 5 );
		for ( let k = 0; k < nSub; k ++ ) {
			const a = ( k / nSub ) * Math.PI * 2 + i * 0.7;
			tryAdd( cx + Math.cos( a ) * r, cz + Math.sin( a ) * r, 'lake', 200 + i * 13 + k );
		}
	}

	// 2. Every river: spaced pools from headwaters down to estuary mouth
	for ( let i = 0; i < ( grid.rivers || [] ).length; i ++ ) {
		const rv = grid.rivers[ i ];
		const pts = rv.pts || [];
		const stride = Math.max( 14, Math.floor( pts.length / 14 ) ) & ~1;
		for ( let p = 4; p < pts.length - 2; p += Math.max( 12, stride ) ) {
			tryAdd( desc.cx + pts[ p ], desc.cz + pts[ p + 1 ], p > pts.length * 0.82 ? 'estuary' : 'river', 400 + i * 31 + p );
		}
	}

	// 3. Every wetland / marsh: multiple reed-pool & lily-pad habitats
	for ( let i = 0; i < ( grid.marshes || [] ).length; i ++ ) {
		const m = grid.marshes[ i ];
		const cx = desc.cx + m.x, cz = desc.cz + m.z;
		tryAdd( cx, cz, 'swamp', 700 + i * 11 );
		const r = Math.max( 14, ( m.r || 36 ) * 0.45 );
		for ( let k = 0; k < 3; k ++ ) {
			const a = ( k / 3 ) * Math.PI * 2 + i * 1.1;
			tryAdd( cx + Math.cos( a ) * r, cz + Math.sin( a ) * r, 'swamp', 800 + i * 17 + k );
		}
	}

	return sites;
}
