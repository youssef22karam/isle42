// Marine life: the fishes project's procedural fishes, living in the island's water.
//
// A fish here is the fishes project's own build (engine/build.ts: body loft, fins, eyes, gills, mouth, painted
// skin — or a generated species from gen/) placed in the world at its real size, lit by the sea (FishMaterial.js)
// and swum by this file:
//
//   gaits     every species swims as its kind does — a tuna never stops, a wrasse rows and hovers, a ray glides,
//             a frogfish sits, a seahorse drifts upright. The tail-beat clock runs at the rate the swimming speed
//             needs (stride length), so a fish never skates: slow fish beat slowly, a dart beats fast.
//   the body  the Viewer's animation loop of the fishes project, per fish: two-phase respiration (buccal pump,
//             opercular pump), feeding strikes, saccadic eyes with fixational drift, fins on their own clock.
//   the water each frame the surface over a fish is read from the same waves the sea draws (WaterSheets.surfaceAt,
//             at the snout, the middle and the tail). The fish heaves with the swell, less the deeper it is, and
//             is never left above a trough: no part of it is higher than the lowest water over it. The bed (the
//             terrain, or the kelp world's rock) is its floor, and it turns away from water too shallow for it.
//   frozen    a fish can be held where it is (it swims on the spot, as in the fishes project's viewer) and looked
//             at closely with an orbiting camera at that viewer's field of view.
//   solids    nothing is swum through: the bed, the kelp world's rock (its distance field), its boulders, corals
//             and sponges (FishLife.solid). Whiskers a body and a half ahead turn a fish round what is coming, or
//             over it; the snout, the middle and the tail are each kept clear of the solid every frame; near the
//             bed the body lies along the slope. Kelp is soft: a fish weaves between the stalks, banking.
//   detail    three sets of every fish (FishLod.js): the full build near, a sixth of its triangles without the
//             relief in the middle distance, the silhouette alone far off — the same vertices, the same
//             vertex-shader wave, the same painted skin, so the set in use is not a thing the eye can tell. Chosen
//             by the fish's size on screen with hysteresis, crossed over with a screen-door fade (uLod), and
//             frustum-culled and murk-capped as a whole fish.
import { Group, Vector3, Quaternion, Box3, Frustum, Matrix4, Sphere } from '../engine/index.js';
import { G } from '../engine/render/Frame.js';
import { MURK_END, CHUNK_W } from '../marine/SeakelpMath.js';
import { Mesh } from './three.js';
import { sharedBuffersOf } from './FishLod.js';
import { buildFamilyLods, decodeFishRecord } from './FishBakeFormat.js';
import { fishBakeStore } from './FishBakeStore.js';
import { buildFish } from './engine/build';
import { SPECIES } from './data/species';
import { discover } from './gen/discover';
import { HABITATS } from './gen/habitats';
import { finalizeFish, flushFishTextures, cloneFishMaterial, cloneFishUniforms, materialsOf, makeLodMaterial } from './FishMaterial.js';
import { ROCK_KEYS, STONE_KEYS } from '../freshwater/BedScatter.js';
const FRESH_SOLID_KEYS = [ ...ROCK_KEYS, ...STONE_KEYS, 'log' ];
const FRESH_CELL = 8;
const clamp = ( x, a = 0, b = 1 ) => Math.min( b, Math.max( a, x ) );
const lerp = ( a, b, t ) => a + ( b - a ) * t;
const sm = ( x ) => x * x * ( 3 - 2 * x );
const damp = ( k, dt ) => 1 - Math.exp( - k * dt );
const TAU = Math.PI * 2;
const wrapPi = ( a ) => a - TAU * Math.round( a / TAU );
const rnd = ( a, b ) => a + Math.random() * ( b - a );
const X = new Vector3( 1, 0, 0 ), Y = new Vector3( 0, 1, 0 ), Z = new Vector3( 0, 0, 1 );
const _v = new Vector3(), _d = new Vector3(), _g = new Vector3(), _qa = new Quaternion(), _qb = new Quaternion(), _S = {};
const _frustum = new Frustum(), _vp = new Matrix4(), _sphere = new Sphere(), _K = { nx: 0, nz: 0, d: 0, side: 0 };
const _probe = { clear: 1, hitDist: 0, minD: 99 };
// 14-direction shell used when recovering a fish deep inside a saturated SDF rock
const ESC_DIRS = [
	[ 1, 0, 0 ], [ - 1, 0, 0 ], [ 0, 1, 0 ], [ 0, - 1, 0 ], [ 0, 0, 1 ], [ 0, 0, - 1 ],
	[ 0.7, 0.5, 0.5 ], [ - 0.7, 0.5, 0.5 ], [ 0.7, 0.5, - 0.5 ], [ - 0.7, 0.5, - 0.5 ],
	[ 0.7, - 0.3, 0.6 ], [ - 0.7, - 0.3, 0.6 ], [ 0.7, - 0.3, - 0.6 ], [ - 0.7, - 0.3, - 0.6 ],
];
// Forward and wide context-steering azimuth offsets (radians)
const FAN_NEAR = [ 0, 0.38, - 0.38, 0.82, - 0.82 ];
const FAN_WIDE = [ 1.32, - 1.32, 1.95, - 1.95, 2.65, - 2.65 ];
const RAY_FRACS = [ 0.18, 0.36, 0.56, 0.78, 1.0 ];
// The detail sets. Where each takes over, as the fish's length in shares of the view's height (in, and back out:
// hysteresis), how long a cross-fade lasts, how long after its birth every set of a fish is drawn (at no coverage)
// so their pipelines are compiled before the first change of set.
const LOD_NEAR = [ 0.26, 0.21 ], LOD_FAR = [ 0.055, 0.072 ], LOD_FADE = 0.45, LOD_WARM = 2.5;
// where a camera looks (the engine's cameras look down their -z)
const lookDir = ( camera, out ) => out.set( 0, 0, - 1 ).applyQuaternion( camera.quaternion );
export const MAX_FISH = 32;
const FISH_DRAW_FAR = 420; // m: beyond this a fish is not drawn (well past MURK_END, so no visible pop-out)
const SURGE_DECAY = 6; // m: how fast the swell's heave dies out with depth
const FOLLOW_AT = 15; // m: farther from the diver than this, a fish's home water comes along
const VIEW_FOV = 32; // degrees: the fishes project's viewer
// How each swimming mode lives (engine/types.ts SwimSpec.mode).
//   cruise, burst  body lengths per second of a 30 cm fish (larger fish swim fewer lengths, smaller more)
//   stride         body lengths travelled per tail beat: sets the tail-beat clock from the speed
//   turn           rad/s at cruising speed;  pivot: share of that it can turn without way on (paired-fin swimmers 1)
//   keep           share of cruising speed it never drops below (ram ventilators cannot stop)
//   flex, arch     lateral C-bend & vertical arch flexibility when carving turns / climbing over rocks
//   harm, pulse    2nd-harmonic muscular wave strength & natural burst-and-coast rhythm depth
//   school         how strongly same-species individuals align and cruise together
//   w              what it does next: cruise, hover, dart, glide (coast with a still body), rest
const GAITS = {
	carangiform:    { cruise: 0.95, burst: 3.2, stride: 0.62, turn: 1.85, pivot: 0.42, keep: 0.10, pitch: 0.52, bank: 0.36, flex: 0.24, arch: 0.14, harm: 0.08, pulse: 0.16, recoil: 0.018, school: 0.55, w: [ 5, 2, 1, 1, 0 ] },
	subcarangiform: { cruise: 0.78, burst: 2.6, stride: 0.58, turn: 2.05, pivot: 0.55, keep: 0.00, pitch: 0.52, bank: 0.30, flex: 0.28, arch: 0.16, harm: 0.09, pulse: 0.18, recoil: 0.016, school: 0.45, w: [ 4, 3, 1, 1, 0 ] },
	thunniform:     { cruise: 1.42, burst: 4.1, stride: 0.78, turn: 1.25, pivot: 0.18, keep: 0.55, pitch: 0.38, bank: 0.54, flex: 0.14, arch: 0.09, harm: 0.06, pulse: 0.10, recoil: 0.022, school: 0.65, w: [ 6, 0, 1.2, 2, 0 ] },
	anguilliform:   { cruise: 0.54, burst: 1.55, stride: 0.42, turn: 2.35, pivot: 0.65, keep: 0.00, pitch: 0.62, bank: 0.10, flex: 0.38, arch: 0.24, harm: 0.12, pulse: 0.12, recoil: 0.010, school: 0.15, w: [ 4, 2, 0.6, 0, 1 ] },
	ostraciiform:   { cruise: 0.44, burst: 1.3, stride: 0.34, turn: 2.55, pivot: 1.00, keep: 0.00, pitch: 0.34, bank: 0.06, flex: 0.03, arch: 0.02, harm: 0.04, pulse: 0.14, recoil: 0.008, school: 0.20, w: [ 3, 4, 0.5, 0, 0 ] },
	labriform:      { cruise: 0.64, burst: 2.05, stride: 0.50, turn: 2.75, pivot: 1.00, keep: 0.00, pitch: 0.52, bank: 0.22, flex: 0.22, arch: 0.14, harm: 0.07, pulse: 0.22, recoil: 0.012, school: 0.40, w: [ 3.5, 3.5, 1, 0.5, 0 ] },
	rajiform:       { cruise: 0.62, burst: 1.5, stride: 0.70, turn: 1.15, pivot: 0.24, keep: 0.28, pitch: 0.34, bank: 0.58, flex: 0.16, arch: 0.18, harm: 0.05, pulse: 0.14, recoil: 0.014, school: 0.30, w: [ 5, 0.6, 0.4, 3, 0.6 ] },
	syngnathiform:  { cruise: 0.16, burst: 0.34, stride: 0.20, turn: 1.25, pivot: 1.00, keep: 0.00, pitch: 0.12, bank: 0.04, flex: 0.08, arch: 0.06, harm: 0.02, pulse: 0.10, recoil: 0.004, school: 0.10, w: [ 2, 6, 0, 0, 1 ] },
	selachian:      { cruise: 0.66, burst: 2.6, stride: 0.66, turn: 1.15, pivot: 0.20, keep: 0.46, pitch: 0.34, bank: 0.46, flex: 0.30, arch: 0.15, harm: 0.10, pulse: 0.12, recoil: 0.026, school: 0.30, w: [ 6, 0, 0.8, 2.2, 0 ] },
	still:          { cruise: 0.25, burst: 1.6, stride: 0.40, turn: 1.65, pivot: 0.85, keep: 0.00, pitch: 0.28, bank: 0.06, flex: 0.16, arch: 0.10, harm: 0.06, pulse: 0.12, recoil: 0.006, school: 0.05, w: [ 1, 3, 0.3, 0, 6 ] },
	ornate:         { cruise: 0.36, burst: 1.05, stride: 0.42, turn: 1.75, pivot: 0.92, keep: 0.00, pitch: 0.34, bank: 0.14, flex: 0.26, arch: 0.14, harm: 0.09, pulse: 0.20, recoil: 0.012, school: 0.35, w: [ 3, 5, 0.3, 0.6, 0 ] },
};
const MODES = [ 'cruise', 'hover', 'dart', 'glide', 'rest' ];
const LASTS = { cruise: [ 4, 10 ], hover: [ 2.5, 7 ], dart: [ 0.6, 1.4 ], glide: [ 1.5, 4 ], rest: [ 6, 18 ] };
const MODE_LABEL = { cruise: 'cruising', hover: 'hovering', dart: 'darting', glide: 'gliding', rest: 'resting', held: 'held' };
// The fishes project's view directions (Viewer.tsx frame()), in the fish's own frame: +x the snout, +y up.
//   [ direction, distance as a share of the whole-fish fit, where along the body it looks (-1 tail .. 1 snout) ]
const VIEWS = {
	side: [ [ 0, 0.028, 1 ], 1, 0 ],
	three: [ [ 0.48, 0.21, 0.95 ], 1, 0 ],
	front: [ [ 0.91, 0.08, 0.47 ], 0.62, 0.55 ],
	portrait: [ [ 0.52, 0.16, 0.92 ], 0.45, 0.62 ],
	gills: [ [ 0.18, 0.06, 1 ], 0.42, 0.45 ],
	tail: [ [ - 0.12, 0.08, 1 ], 0.5, - 0.7 ],
	top: [ [ 0.001, 1, 0.02 ], 1, 0 ],
	below: [ [ 0.2, - 0.94, 0.32 ], 1, 0 ],
};
let UID = 0;
class Fish {
	constructor( life, family, build, o ) {
		this.uid = ++ UID;
		this.life = life;
		this.family = family;
		this.build = build;
		const sp = this.sp = build.model.sp;
		this.name = o.name || sp.name;
		this.sci = o.sci || sp.sci || '';
		this.horse = !! sp.horse;
		this.gait = GAITS[ sp.swim && sp.swim.mode ] || GAITS.carangiform;
		this.lenM = Math.max( 0.012, ( sp.lenM || 0.3 ) * o.size );
		this.scale = this.lenM / 2; // the model is two units from snout to tail base
		const box = family.box;
		this.half = { x: ( box.max.x - box.min.x ) * 0.5 * this.scale, y: ( box.max.y - box.min.y ) * 0.5 * this.scale, z: ( box.max.z - box.min.z ) * 0.5 * this.scale };
		this.bodyLen = Math.max( this.half.x * 2, this.lenM * 0.5 );
		this.radius = build.radius * this.scale;
		// larger fish swim fewer body lengths a second and turn more slowly
		this.sizeK = clamp( Math.pow( this.bodyLen / 0.3, - 0.35 ), 0.22, 1.7 );
		this.turnK = clamp( this.sizeK * 1.4, 0.3, 1.2 );
		// lies on the bed when it rests: flatfishes, sit-and-wait fishes, the rays that are not soarers
		this.benthic = sp.plan === 'flatR' || sp.plan === 'flatL' || ( sp.swim && sp.swim.mode === 'still' ) || ( sp.plan === 'ray' && build.wing < 0.2 );
		// tail beats (or wing beats) per second when the animation clock runs at 1
		this.beat0 = Math.max( 0.05, ( sp.plan === 'ray' ? build.uniforms.uWingF.value : build.swim.freq ) / TAU );
		this.holder = new Group();
		this.holder.name = 'fish:' + this.name;
		this.holder.add( build.group );
		this.holder.scale.setScalar( this.scale );
		this.late = [];
		this.lod = { sets: [ [], [], [] ], level: 0, from: 0, t: 1, warm: LOD_WARM, first: true, mats: [], cov: build.uniforms.uLod.value };
		this._dress();
		this.pos = new Vector3();
		this.home = new Vector3();
		this.goal = new Vector3();
		this.safe = new Vector3();
		this.progressPos = new Vector3();
		this.progressT = 0;
		this.stuckT = 0;
		this.blockedT = 0;
		this.escapeT = 0;
		this.avoidSign = Math.random() < 0.5 ? 1 : - 1;
		this.avoidLock = 0;
		this.hitRecent = 0;
		this.yaw = 0; this.pitch = 0; this.roll = 0; this.yawRate = 0; this.pitchRate = 0; this.speed = 0; this.prevSpeed = 0;
		this.hoverYaw = 0;
		this.lookYaw = 0; this.lookPitch = 0;
		this.bend = 0; this.arch = 0; this.effort = 0;
		this.cadencePh = rnd( 0, TAU );
		this.mode = 'cruise';
		this.timer = 0;
		this.frozen = false;
		this.surge = 0;
		this.rate = 1; this.ampK = 1; this.wingK = 1;
		this.fastReveal = !! build.baked;
		// the Viewer's state, per fish (out of step with its neighbours)
		this.anim = { swim: true, fins: true, eyes: true, breathe: true };
		this.t = rnd( 0, 30 ); this.ft = rnd( 0, 30 ); this.clock = rnd( 0, 60 ); this.bt = rnd( 0, 10 );
		this.feedT = rnd( 10, 45 ); this.strikeT = Infinity; this.jaw = 0; this.flare = 0;
		this.sac = 0; this.gz = [ 0.15, 0, 0.15, 0 ]; this.tg = [ 0.15, 0, 0.15, 0 ];
		this.revealT = 0;
		this.lamp = false;
		build.uniforms.uCaustic.value = 0; // the sea's own caustics fall on the fish (isle's lighting)
		build.uniforms.uReveal.value = 0;
		build.uniforms.uRevealR.value = build.radius * 1.08;
	}
	get cruise() { return this.gait.cruise * this.sizeK * this.bodyLen; }
	get burst() { return this.gait.burst * this.sizeK * this.bodyLen; }
	// how much room the fish needs above and below its middle, as it is pitched and banked now
	get reach() { return this.half.y * Math.abs( Math.cos( this.pitch ) ) + this.half.x * Math.abs( Math.sin( this.pitch ) ) + this.half.z * Math.abs( Math.sin( this.roll ) ); }
	// The detail sets: the build's meshes are the near set; the family's decimated geometries, worn in this
	// individual's own materials (the same uniform handles: the same beat, the same breath), are the mid and far
	// sets. An eye in the far set keeps its optics (it is a few pixels: the cost is nothing, the dark dot matters).
	_dress() {
		const L = this.lod, g0 = this.build.group, fam = this.family;
		for ( const ch of g0.children ) if ( ch.isMesh && materialsOf( ch ).every( ( m ) => m.fishKind === 'fish' ) ) L.sets[ 0 ].push( ch );
		if ( ! fam.lodGeo || ! L.sets[ 0 ].length ) { L.sets[ 0 ].length = 0; this._lateList(); return; }
		const far = new Group();
		far.name = 'lod'; far.quaternion.copy( g0.quaternion );
		for ( let level = 1; level <= 2; level ++ ) {
			const made = new Map();
			for ( const ch of g0.children ) {
				if ( ! ch.isMesh ) continue;
				const geo = fam.lodGeo[ level ].get( ch.geometry );
				if ( ! geo ) continue;
				const lv = level === 2 && materialsOf( ch ).some( ( m ) => m.fishFu && m.fishFu.fIsEye && m.fishFu.fIsEye.value > 0.5 ) ? 1 : level;
				const wear = ( m ) => { let c = made.get( m ); if ( ! c ) { c = makeLodMaterial( m, lv ); if ( c !== m ) L.mats.push( c ); made.set( m, c ); } return c; };
				const mesh = new Mesh( geo, Array.isArray( ch.material ) ? ch.material.map( wear ) : wear( ch.material ) );
				mesh.name = ch.name + ':lod' + level; mesh.renderOrder = ch.renderOrder; mesh.frustumCulled = false; mesh.castShadow = false;
				mesh.position.copy( ch.position ); mesh.quaternion.copy( ch.quaternion ); mesh.scale.copy( ch.scale );
				mesh.layers.mask = ch.layers.mask;
				mesh.visible = false;
				far.add( mesh );
				L.sets[ level ].push( mesh );
			}
		}
		this.holder.add( far );
		this._lateList();
	}
	_lateList() {
		this.late.length = 0;
		this.holder.traverse( ( m ) => { if ( m.isMesh && materialsOf( m ).some( ( x ) => x.transparent ) ) this.late.push( [ m, m.renderOrder || 0 ] ); } );
	}
	// Which set is drawn, from the fish's length on screen (vh: shares of the view's height), with hysteresis; the
	// change is a screen-door cross-fade over LOD_FADE seconds in which the set coming in takes exactly the pixels
	// the set going out gives up (FishWGSL.js). The fish under the inspection camera is always the near set.
	lodStep( dt, vh ) {
		const L = this.lod;
		if ( ! L.sets[ 1 ].length ) return;
		let want;
		if ( this.life.focus === this || vh > ( L.level === 0 ? LOD_NEAR[ 1 ] : LOD_NEAR[ 0 ] ) ) want = 0;
		else if ( vh < ( L.level === 2 ? LOD_FAR[ 1 ] : LOD_FAR[ 0 ] ) ) want = 2;
		else want = 1;
		if ( L.first ) { L.level = L.from = want; L.t = 1; L.first = false; }
		else if ( want !== L.level && L.t >= 1 ) { L.from = L.level; L.level = want; L.t = 0; }
		if ( L.t < 1 ) L.t = Math.min( 1, L.t + dt / LOD_FADE );
		L.warm -= dt;
		const k = L.t < 1 ? sm( L.t ) : 1, cov = L.cov;
		cov.set( 0, 0, 0, L.level );
		cov.setComponent( L.level, k );
		if ( L.t < 1 ) cov.setComponent( L.from, 1 - k );
		for ( let i = 0; i < 3; i ++ ) {
			const on = i === L.level || ( L.t < 1 && i === L.from ) || L.warm > 0;
			for ( const m of L.sets[ i ] ) m.visible = on;
		}
	}
	place( p, yaw ) {
		this.pos.copy( p ); this.home.copy( p ); this.goal.copy( p ); this.safe.copy( p ); this.progressPos.copy( p );
		this.progressT = 0; this.stuckT = 0; this.blockedT = 0; this.escapeT = 0; this.hitRecent = 0; this.avoidLock = 0;
		this.yaw = this.hoverYaw = yaw;
		this.pitch = 0; this.roll = 0; this.yawRate = 0; this.pitchRate = 0;
		this.bend = 0; this.arch = 0; this.effort = 0;
		this.speed = this.prevSpeed = this.cruise * 0.5;
		this.mode = 'cruise';
		this.timer = 0;
	}
	// what to do next, as the species would
	choose() {
		const g = this.gait, w = g.w.slice(), env = this.life.column( this.pos.x, this.pos.z, this.pos.y, this );
		if ( this.mode === 'dart' ) w[ 2 ] = 0;
		if ( this.mode === 'rest' ) w[ 4 ] *= 0.25;
		// a benthic fish only settles where the bed is near
		if ( this.benthic && this.pos.y - env.lo > 12 ) w[ 4 ] = 0;
		// if tight against obstacles, avoid picking a blind dart
		const pad = Math.min( this.reach, 0.55 ) + 0.25;
		if ( this.life.solid( this.pos.x, this.pos.y, this.pos.z ) < pad * 1.4 ) w[ 2 ] *= 0.2;
		let sum = 0;
		for ( const x of w ) sum += x;
		let r = Math.random() * sum, k = 0;
		while ( k < 4 && ( r -= w[ k ] ) > 0 ) k ++;
		this.mode = MODES[ k ];
		this.timer = rnd( LASTS[ this.mode ][ 0 ], LASTS[ this.mode ][ 1 ] );
		this.hoverYaw = this.yaw + rnd( - 0.55, 0.55 );
		if ( this.mode === 'cruise' || this.mode === 'dart' || this.mode === 'glide' ) this.pickGoal();
		else this.goal.copy( this.pos );
	}
	// Scan 3D corridors to pick the widest open-water escape goal when boxed in or stuck.
	pickEscapeGoal() {
		const life = this.life;
		const dist = clamp( this.bodyLen * 2.8 + 1.8, 1.8, 11 );
		const rad = Math.min( Math.max( this.half.y, this.half.z * 0.7 ) + 0.14, 0.72 );
		const minDepth = this.reach * 2.1 + 0.35;
		let bestScore = - 1e9, bestYaw = this.yaw + Math.PI * this.avoidSign, bestPitch = 0.1, bestD = dist * 0.6;
		const pitches = [ 0, 0.34, - 0.28 ];
		for ( let i = 0; i < 12; i ++ ) {
			const a = this.yaw + ( i / 12 ) * TAU;
			const ca = Math.cos( a ), sa = Math.sin( a );
			for ( let j = 0; j < pitches.length; j ++ ) {
				const p = pitches[ j ], cp = Math.cos( p );
				const pr = life.probeRay( this.pos.x, this.pos.y, this.pos.z, ca * cp, Math.sin( p ), - sa * cp, dist, rad, minDepth );
				// Slightly favour deeper water & directions that aren't straight back into the same wall
				const ex = this.pos.x + ca * cp * pr.hitDist * 0.85;
				const ey = this.pos.y + Math.sin( p ) * pr.hitDist * 0.85;
				const ez = this.pos.z - sa * cp * pr.hitDist * 0.85;
				const col = life.column( ex, ez, ey, this );
				const colSpan = clamp( ( col.hi - col.lo ) / 4, - 1, 1.5 );
				const awayFromDiver = Math.hypot( ex - life.eye.x, ez - life.eye.z ) > this.radius + 0.8 ? 0.15 : - 0.35;
				const score = pr.clear * 3.0 + clamp( pr.minD, - 1, 1.5 ) * 0.6 + colSpan * 0.4 + awayFromDiver;
				if ( score > bestScore ) {
					bestScore = score;
					bestYaw = a;
					bestPitch = p;
					bestD = Math.max( this.bodyLen * 1.1 + 0.5, pr.hitDist * 0.82 );
				}
			}
		}
		const cp = Math.cos( bestPitch );
		_v.set(
			this.pos.x + Math.cos( bestYaw ) * cp * bestD,
			this.pos.y + Math.sin( bestPitch ) * bestD,
			this.pos.z - Math.sin( bestYaw ) * cp * bestD,
		);
		const col = life.column( _v.x, _v.z, _v.y, this );
		if ( col.hi > col.lo ) _v.y = clamp( _v.y, col.lo + 0.08, col.hi - 0.08 );
		this.goal.copy( _v );
		this.avoidSign = wrapPi( bestYaw - this.yaw ) >= 0 ? 1 : - 1;
		this.avoidLock = 1.1;
		return bestYaw;
	}
	pickGoal() {
		const life = this.life, R = life.homeRadius( this ), V = clamp( 1.2 * this.bodyLen + 0.9, 0.7, 6.5 );
		const dart = this.mode === 'dart';
		const rad = Math.min( Math.max( this.half.y, this.half.z * 0.65 ) + 0.16, 0.74 );
		const minDepth = this.reach * 2.1 + 0.32;
		for ( let i = 0; i < 14; i ++ ) {
			const spread = i < 6 ? ( dart ? 0.65 : 1.35 + i * 0.22 ) : Math.PI;
			const a = this.yaw + rnd( - 1, 1 ) * spread;
			const d = rnd( 0.35, 1 ) * R * ( dart ? 0.65 : 1 );
			_v.set( this.pos.x + Math.cos( a ) * d, this.home.y + rnd( - V, V ), this.pos.z - Math.sin( a ) * d );
			const hx = _v.x - this.home.x, hz = _v.z - this.home.z, hd = Math.hypot( hx, hz );
			if ( hd > R ) { const k = R / hd * rnd( 0.3, 0.95 ); _v.x = this.home.x + hx * k; _v.z = this.home.z + hz * k; }
			if ( Math.hypot( _v.x - life.eye.x, _v.y - life.eye.y, _v.z - life.eye.z ) < this.radius * 1.3 + 1.0 ) continue;
			const c = life.column( _v.x, _v.z, _v.y, this );
			if ( c.hi - c.lo < 0.25 ) continue; // too shallow there for this fish
			const targetY = this.benthic && Math.random() < 0.55 ? c.lo + rnd( 0.12, 0.75 ) * this.bodyLen : _v.y;
			_v.y = clamp( targetY, c.lo + 0.06, c.hi - 0.06 );
			if ( life.solid( _v.x, _v.y, _v.z ) < rad + 0.15 ) continue;
			// Verify unobstructed line-of-sight so we never steer straight into a cliff or rock wall
			if ( i < 10 && ! life.hasClearPath( this.pos, _v, rad * 0.92, minDepth ) ) continue;
			this.goal.copy( _v );
			return;
		}
		// Fallback: find widest open 3D corridor from where we are
		this.pickEscapeGoal();
	}
	// one step of smart 3D swimming + dynamic body kinematics
	swim( dt ) {
		const g = this.gait, life = this.life, cruise = this.cruise;
		if ( this.frozen ) {
			// held: way off, level, and the body swims on the spot as in the fishes project's viewer
			this.speed += ( 0 - this.speed ) * damp( 5, dt );
			this.prevSpeed = this.speed;
			this.yawRate += ( 0 - this.yawRate ) * damp( 6, dt );
			this.pitchRate += ( 0 - this.pitchRate ) * damp( 6, dt );
			this.pitch += ( 0 - this.pitch ) * damp( 3, dt );
			this.roll += ( 0 - this.roll ) * damp( 3, dt );
			this.bend += ( 0 - this.bend ) * damp( 5, dt );
			this.arch += ( 0 - this.arch ) * damp( 5, dt );
			this.effort += ( 0 - this.effort ) * damp( 5, dt );
			this.rate += ( 1 - this.rate ) * damp( 3, dt );
			this.ampK += ( 1 - this.ampK ) * damp( 3, dt );
			this.wingK += ( 1 - this.wingK ) * damp( 3, dt );
			this.lookYaw = 0; this.lookPitch = 0;
			return;
		}

		this.timer -= dt;
		if ( this.avoidLock > 0 ) this.avoidLock = Math.max( 0, this.avoidLock - dt );
		if ( this.escapeT > 0 ) this.escapeT = Math.max( 0, this.escapeT - dt );
		this.hitRecent = Math.max( 0, this.hitRecent - dt * 1.4 );

		let moving = this.mode === 'cruise' || this.mode === 'dart' || this.mode === 'glide';
		_d.subVectors( this.goal, this.pos );
		const far = _d.length();
		if ( this.escapeT <= 0 && ( this.timer <= 0 || ( moving && far < Math.max( 0.65 * this.bodyLen, 0.28 ) ) ) ) {
			this.choose();
			moving = this.mode === 'cruise' || this.mode === 'dart' || this.mode === 'glide';
			_d.subVectors( this.goal, this.pos );
		}

		// ---- diver awareness: smoothly veer away when the diver swims right into the fish
		const ex = this.pos.x - life.eye.x, ey = this.pos.y - life.eye.y, ez = this.pos.z - life.eye.z;
		const eyeDist = Math.hypot( ex, ey, ez ), eyeClear = this.radius * 1.18 + 0.72;
		if ( eyeDist < eyeClear && eyeDist > 1e-3 && life.focus !== this ) {
			const k = eyeClear * 2.2 / eyeDist;
			this.goal.set( this.pos.x + ex * k, this.pos.y + ey * k * 0.35, this.pos.z + ez * k );
			const gc = life.column( this.goal.x, this.goal.z, this.goal.y, this );
			if ( gc.hi > gc.lo ) this.goal.y = clamp( this.goal.y, gc.lo + 0.08, gc.hi - 0.08 );
			if ( this.mode === 'hover' || this.mode === 'rest' || this.timer < 1.5 ) { this.mode = 'cruise'; this.timer = 2.5; moving = true; }
			_d.subVectors( this.goal, this.pos );
		}

		// ---- gentle fish-to-fish separation + same-species schooling (prevents fish clipping into each other)
		let sepX = 0, sepY = 0, sepZ = 0, aliX = 0, aliZ = 0, cohX = 0, cohY = 0, cohZ = 0, schoolN = 0;
		const fishes = life.fishes;
		const schoolRange = clamp( this.bodyLen * 4.2 + 2.2, 1.8, 9.5 );
		for ( let i = 0; i < fishes.length; i ++ ) {
			const o = fishes[ i ];
			if ( o === this ) continue;
			const dx = this.pos.x - o.pos.x, dy = this.pos.y - o.pos.y, dz = this.pos.z - o.pos.z;
			const d2 = dx * dx + dy * dy + dz * dz;
			const minGap = ( this.radius + o.radius ) * 0.95 + 0.22;
			if ( d2 < minGap * minGap && d2 > 1e-6 ) {
				const d = Math.sqrt( d2 );
				const w = ( minGap - d ) / minGap;
				sepX += ( dx / d ) * w;
				sepY += ( dy / d ) * w * 0.65;
				sepZ += ( dz / d ) * w;
			}
			if ( ! o.frozen && moving && g.school > 0.12 && this.escapeT <= 0 && o.sp.id === this.sp.id && d2 < schoolRange * schoolRange && d2 > minGap * minGap * 0.8 ) {
				aliX += Math.cos( o.yaw );
				aliZ -= Math.sin( o.yaw );
				cohX += o.pos.x; cohY += o.pos.y; cohZ += o.pos.z;
				schoolN ++;
			}
		}

		// ---- natural burst-and-coast cruising cadence
		this.cadencePh += dt * ( 0.85 + 0.35 * this.sizeK );
		const cadence = this.mode === 'cruise'
			? 1 + g.pulse * ( 0.65 * Math.sin( this.cadencePh ) + 0.35 * Math.sin( this.cadencePh * 2.13 + 0.9 ) )
			: 1;

		let want = cruise * g.keep, accel = 1.6, amp = - 1;
		if ( this.mode === 'cruise' ) { want = cruise * cadence; accel = 1.4; }
		else if ( this.mode === 'dart' ) { want = this.burst; accel = 3.4; }
		else if ( this.mode === 'glide' ) { want = cruise * Math.max( g.keep, 0.55 ); accel = 0.4; amp = 0.2; }
		if ( this.escapeT > 0 ) { want = Math.max( want, cruise * 1.15 ); accel = 2.6; moving = true; }

		// Desired direction combining goal + schooling + separation
		let desX = Math.cos( this.hoverYaw ), desY = 0, desZ = - Math.sin( this.hoverYaw );
		const dLen = _d.length();
		if ( dLen > 1e-4 && ( moving || g.keep > 0 ) ) {
			desX = _d.x / dLen; desY = _d.y / dLen; desZ = _d.z / dLen;
		}
		if ( schoolN > 0 ) {
			const sk = g.school * 0.34;
			const inv = 1 / schoolN;
			const cx = cohX * inv - this.pos.x, cy_ = cohY * inv - this.pos.y, cz = cohZ * inv - this.pos.z;
			const cl = Math.hypot( cx, cy_, cz ) || 1;
			const al = Math.hypot( aliX, aliZ ) || 1;
			desX += ( aliX / al ) * sk + ( cx / cl ) * ( sk * 0.55 );
			desY += ( cy_ / cl ) * ( sk * 0.35 );
			desZ += ( aliZ / al ) * sk + ( cz / cl ) * ( sk * 0.55 );
		}
		const sepL = Math.hypot( sepX, sepY, sepZ );
		if ( sepL > 1e-4 ) {
			const sw = Math.min( 1.35, sepL * 1.45 );
			desX += ( sepX / sepL ) * sw;
			desY += ( sepY / sepL ) * sw * 0.6;
			desZ += ( sepZ / sepL ) * sw;
			// Soft physical separation nudge when two fish get very close
			const push = Math.min( 0.55 * cruise + 0.15, sepL * 1.2 ) * dt;
			this.pos.x += ( sepX / sepL ) * push;
			this.pos.z += ( sepZ / sepL ) * push;
		}
		const desL = Math.hypot( desX, desY, desZ ) || 1;
		desX /= desL; desY /= desL; desZ /= desL;

		let yawTo = Math.atan2( - desZ, desX );
		let pitchTo = ( moving || g.keep > 0 )
			? clamp( Math.asin( clamp( desY, - 1, 1 ) ), - g.pitch, g.pitch ) * clamp( Math.abs( this.speed ) / Math.max( cruise * 0.85, 1e-4 ), 0.25, 1 )
			: 0;

		// ---- Smart 3D Context-Steering Sensor Fan (multi-step swept probes; never tunnels through boulders)
		const cy = Math.cos( this.yaw ), sy = Math.sin( this.yaw ), sp = Math.sin( this.pitch ), cpi = Math.cos( this.pitch );
		const ax0 = cy * cpi, ay0 = sp, az0 = - sy * cpi;
		const speedPos = Math.max( 0, this.speed );
		const look = clamp( this.half.x * 1.15 + this.bodyLen * 1.55 + speedPos * 1.15, 0.72, 11.5 );
		const probeRad = Math.min( Math.max( this.half.y, this.half.z * 0.65 ) + 0.14, 0.72 );
		const minDepth = this.reach * 2.05 + 0.28;

		// Check forward fan (5 directions)
