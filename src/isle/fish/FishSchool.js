// GPU-instanced living fish schools (10 to 200 fishes per school) using zero-attribute uSchoolTex instancing.
// Every individual has its own 3D position, orientation (yaw, pitch, banking roll), body size variation,
// speed-matched tail-beat phase, lateral C-bend, dorsal/ventral pitch arch, gill breathing, and fin flutter.
import { Group, Vector3, Quaternion, Sphere } from '../engine/index.js';
import { Mesh } from './three.js';
import {
	cloneFishUniforms, cloneSchoolMaterial, createSchoolInstanceTexture, materialsOf,
} from './FishMaterial.js';
import { seededRng } from './FishEcology.js';

const TAU = Math.PI * 2;
const clamp = ( x, a, b ) => ( x < a ? a : x > b ? b : x );
const lerp = ( a, b, t ) => a + ( b - a ) * t;
const damp = ( k, dt ) => 1 - Math.exp( - k * dt );
const wrapPi = ( a ) => a - TAU * Math.round( a / TAU );

const Y = new Vector3( 0, 1, 0 );
const Z = new Vector3( 0, 0, 1 );
const X = new Vector3( 1, 0, 0 );
const _q = new Quaternion(), _qa = new Quaternion(), _qb = new Quaternion();
const _grad = new Vector3();
const _sphere = new Sphere();
const _S = {};

const SCHOOL_DRAW_FAR = 380;
const SURGE_DECAY = 6.0;

let SCHOOL_UID = 100000;

export class FishSchool {
	constructor( life, family, opts = {} ) {
		this.id = ++ SCHOOL_UID;
		this.life = life;
		this.family = family;
		family.refs ++;

		const src = family.build;
		const sp = this.sp = src.model.sp;
		this.name = opts.name || sp.name;
		this.sci = opts.sci || sp.sci || '';
		this.zone = opts.zone || 'reef';
		this.siteId = opts.siteId || '';
		this.formation = opts.formation || 'ribbon'; // 'baitball' | 'ribbon' | 'cloud' | 'shoal' | 'pair'
		this.depthFrac = opts.depthFrac || [ 0.20, 0.72 ];
		this.gait = opts.gait;

		const rng = this.rng = seededRng( opts.seed || this.id );
		this.count = clamp( Math.round( opts.count || 32 ), 2, 200 );
		this.baseSizeMul = opts.size || 1.0;
		this.baseLenM = Math.max( 0.018, ( sp.lenM || 0.25 ) * this.baseSizeMul );
		this.baseScale = this.baseLenM / 2;

		const box = family.box;
		this.half = {
			x: ( box.max.x - box.min.x ) * 0.5 * this.baseScale,
			y: ( box.max.y - box.min.y ) * 0.5 * this.baseScale,
			z: ( box.max.z - box.min.z ) * 0.5 * this.baseScale,
		};
		this.bodyLen = Math.max( this.half.x * 2, this.baseLenM * 0.55 );
		this.radius = src.radius * this.baseScale;
		const sizeK = clamp( Math.pow( this.bodyLen / 0.3, - 0.35 ), 0.24, 1.75 );
		this.cruiseSpeed = Math.max( 0.14, this.gait.cruise * sizeK * this.bodyLen );
		this.burstSpeed = Math.max( 0.35, this.gait.burst * sizeK * this.bodyLen );
		this.turnMax = clamp( this.gait.turn * clamp( sizeK * 1.35, 0.35, 1.25 ), 0.55, 3.4 );
		this.beat0 = Math.max( 0.08, ( sp.plan === 'ray' ? src.uniforms.uWingF.value : src.swim.freq ) / TAU );
		this.stride = Math.max( 0.22, this.gait.stride || 0.58 );

		// GPU instance state texture: width = count, height = 4 rows of vec4f
		this.tex = createSchoolInstanceTexture( this.count );
		this.texData = new Float32Array( this.count * 4 * 4 );

		// Shared school uniforms (caustics & full reveal enabled!)
		this.uniforms = cloneFishUniforms( src.uniforms );
		if ( this.uniforms.uReveal ) this.uniforms.uReveal.value = 1.0;
		if ( this.uniforms.uCaustic ) this.uniforms.uCaustic.value = 0.74;
		if ( this.uniforms.uFinAct ) this.uniforms.uFinAct.value = 1.0;
		if ( this.uniforms.uLod ) this.uniforms.uLod.value.set( 1, 0, 0, 0 );

		// Build scene holder at world origin (each instance carries its own world pos + quat + scale in uSchoolTex,
		// while holder.quaternion carries the family's canonical model-space basis rotation!)
		this.holder = new Group();
		this.holder.name = `school:${ this.name }(${ this.count })`;
		this.holder.quaternion.copy( src.group.quaternion );
		this.lodSets = [ [], [], [] ];
		this.allMats = [];
		this.late = [];
		this.lodLevel = 1;
		this._buildMeshes();

		// School centroid & trajectory state
		this.home = new Vector3();
		this.center = new Vector3();
		this.goal = new Vector3();
		this.roamRadius = opts.roamRadius || clamp( 8 + this.bodyLen * 18 + Math.sqrt( this.count ) * 1.4, 6, 48 );
		this.schoolYaw = rng() * TAU;
		this.schoolPitch = 0;
		this.schoolSpeed = this.cruiseSpeed;
		this.goalTimer = 0;
		this.millMode = this.formation === 'baitball' && rng() < 0.42 ? 1 : 0; // 0 = streaming ribbon, 1 = swirling torus/mill
		this.millTimer = 6 + rng() * 14;
		this.millDir = rng() < 0.5 ? 1 : - 1;
		this.startle = 0;
		this.frozen = false;
		this.hiddenIndex = - 1; // hidden while inspected via Look closer!
		this.boundRadius = 4;

		// Per-individual typed arrays (zero per-frame allocations)
		const n = this.count;
		this.px = new Float32Array( n );
		this.py = new Float32Array( n );
		this.pz = new Float32Array( n );
		this.vx = new Float32Array( n );
		this.vy = new Float32Array( n );
		this.vz = new Float32Array( n );
		this.yaw = new Float32Array( n );
		this.pitch = new Float32Array( n );
		this.roll = new Float32Array( n );
		this.speed = new Float32Array( n );
		this.bend = new Float32Array( n );
		this.arch = new Float32Array( n );
		this.effort = new Float32Array( n );
		this.tSwim = new Float32Array( n );
		this.tFin = new Float32Array( n );
		this.tBreath = new Float32Array( n );
		this.sizeMul = new Float32Array( n );
		this.slotX = new Float32Array( n );
		this.slotY = new Float32Array( n );
		this.slotZ = new Float32Array( n );
		this.phaseSeed = new Float32Array( n );

		// Spread individuals organically in a 3D ellipsoid / ribbon formation
		const spacing = Math.max( this.bodyLen * ( this.formation === 'cloud' ? 2.35 : 1.65 ), 0.14 );
		const cbrtN = Math.cbrt( n );
		const spanAlong = spacing * cbrtN * ( this.formation === 'ribbon' ? 1.85 : this.formation === 'baitball' ? 1.15 : 1.25 );
		const spanSide = spacing * cbrtN * ( this.formation === 'ribbon' ? 0.85 : 1.15 );
		const spanVert = spacing * Math.max( 1, cbrtN * 0.55 ) * ( this.formation === 'cloud' ? 0.95 : 0.58 );

		for ( let i = 0; i < n; i ++ ) {
			// Golden-spiral 3D distribution inside formation volume
			const u = ( i + 0.5 ) / n;
			const r = Math.cbrt( u );
			const th = i * 2.39996323;
			const zCos = 1 - 2 * ( ( i * 0.6180339887 ) % 1 );
			const xySin = Math.sqrt( Math.max( 0, 1 - zCos * zCos ) );
			this.slotX[ i ] = r * xySin * Math.cos( th ) * spanAlong;
			this.slotZ[ i ] = r * xySin * Math.sin( th ) * spanSide;
			this.slotY[ i ] = r * zCos * spanVert;
			// Natural size variation within a school (juveniles & large adults swimming together!)
			this.sizeMul[ i ] = lerp( 0.76, 1.22, Math.pow( rng(), 0.95 ) );
			this.tSwim[ i ] = rng() * 40;
			this.tFin[ i ] = rng() * 40;
			this.tBreath[ i ] = rng() * TAU;
			this.phaseSeed[ i ] = rng() * TAU;
		}
	}

	_buildMeshes() {
		const fam = this.family, g0 = fam.build.group;
		const levels = fam.lodGeo ? [ 0, 1, 2 ] : [ 0 ];
		for ( const lv of levels ) {
			const made = new Map();
			for ( const ch of g0.children ) {
				if ( ! ch.isMesh ) continue;
				const geo = lv === 0 ? ch.geometry : fam.lodGeo[ lv ].get( ch.geometry );
				if ( ! geo ) continue;
				const effLv = lv === 2 && materialsOf( ch ).some( ( m ) => m.fishFu && m.fishFu.fIsEye && m.fishFu.fIsEye.value > 0.5 ) ? 1 : lv;
				const wrapMat = ( m ) => {
					let c = made.get( m );
					if ( ! c ) {
						c = cloneSchoolMaterial( m, this.uniforms, this.tex, effLv );
						this.allMats.push( c );
						made.set( m, c );
					}
					return c;
				};
				const mesh = new Mesh( geo, Array.isArray( ch.material ) ? ch.material.map( wrapMat ) : wrapMat( ch.material ) );
				mesh.name = `${ ch.name }:school:lod${ lv }`;
				mesh.renderOrder = ch.renderOrder;
				mesh.frustumCulled = false;
				mesh.castShadow = false;
				mesh.instanceCount = this.count;
				mesh.position.copy( ch.position );
				mesh.quaternion.copy( ch.quaternion );
				mesh.scale.copy( ch.scale );
				mesh.layers.mask = ch.layers.mask;
				mesh.visible = lv === ( fam.lodGeo ? 1 : 0 );
				this.holder.add( mesh );
				this.lodSets[ lv ].push( mesh );
				if ( materialsOf( mesh ).some( ( x ) => x.transparent ) ) {
					this.late.push( [ mesh, ch.renderOrder || 0 ] );
				}
			}
		}
	}

	setUnder( under ) {
		for ( const [ m, order ] of this.late ) m.renderOrder = order + ( under ? 2000 : - 2000 );
	}

	place( pos, yaw = this.schoolYaw ) {
		const life = this.life;
		this.home.copy( pos );
		this.center.copy( pos );
		this.goal.copy( pos );
		this.schoolYaw = yaw;
		const ca = Math.cos( yaw ), sa = - Math.sin( yaw );
		const rx = - sa, rz = ca;
		for ( let i = 0; i < this.count; i ++ ) {
			const sx = this.slotX[ i ], sy = this.slotY[ i ], sz = this.slotZ[ i ];
			let x = pos.x + ca * sx + rx * sz;
			let z = pos.z + sa * sx + rz * sz;
			let y = pos.y + sy;
			const s = life.water.surfaceAt( x, z, _S );
			const floor = life.floorAt( x, z, y );
			const reach = Math.max( this.half.y, 0.04 ) * this.sizeMul[ i ] + 0.08;
			const lo = floor + reach + 0.06;
			const hi = s.height - reach - 0.14;
			y = hi > lo ? clamp( y, lo, hi ) : Math.min( y, hi );
			this.px[ i ] = x; this.py[ i ] = y; this.pz[ i ] = z;
			this.yaw[ i ] = yaw + ( this.rng() - 0.5 ) * 0.24;
			this.pitch[ i ] = 0; this.roll[ i ] = 0;
			this.speed[ i ] = this.cruiseSpeed;
			this.vx[ i ] = Math.cos( this.yaw[ i ] ) * this.cruiseSpeed;
			this.vy[ i ] = 0;
			this.vz[ i ] = - Math.sin( this.yaw[ i ] ) * this.cruiseSpeed;
		}
		this._pickGoal();
		this._uploadInstances( 0.016 );
	}

	shift( dx, dz ) {
		this.home.x -= dx; this.home.z -= dz;
		this.center.x -= dx; this.center.z -= dz;
		this.goal.x -= dx; this.goal.z -= dz;
		for ( let i = 0; i < this.count; i ++ ) {
			this.px[ i ] -= dx;
			this.pz[ i ] -= dz;
		}
	}

	_pickGoal() {
		const life = this.life, rng = this.rng;
		const minDepth = Math.max( 0.55, this.half.y * 3.2 + 0.38 );
		for ( let it = 0; it < 14; it ++ ) {
			const ang = it < 8 ? this.schoolYaw + ( rng() - 0.5 ) * 2.1 : rng() * TAU;
			const dist = ( 0.35 + 0.65 * rng() ) * this.roamRadius;
			const tx = this.home.x + Math.cos( ang ) * dist;
			const tz = this.home.z - Math.sin( ang ) * dist;
			const s = life.water.surfaceAt( tx, tz, _S );
			if ( s.depth < minDepth ) continue;
			const floor = life.floorAt( tx, tz, this.center.y );
			const colH = s.level - floor;
			if ( colH < minDepth ) continue;
			const df = lerp( this.depthFrac[ 0 ], this.depthFrac[ 1 ], rng() );
			const ty = clamp( s.level - colH * df, floor + this.half.y * 1.8 + 0.22, s.level - this.half.y * 1.8 - 0.28 );
			if ( life.solid( tx, ty, tz ) < this.radius * 0.8 + 0.35 ) continue;
			this.goal.set( tx, ty, tz );
			this.goalTimer = ( this.formation === 'cloud' ? 4 : 6 ) + rng() * 9;
			return;
		}
		this.goal.copy( this.home );
		this.goalTimer = 4;
	}

	_selectLod( vh ) {
		if ( ! this.lodSets[ 1 ].length ) return;
		const want = vh > 0.19 ? 0 : vh > 0.048 ? 1 : 2;
		if ( want === this.lodLevel ) return;
		this.lodLevel = want;
		if ( this.uniforms.uLod ) {
			const cov = this.uniforms.uLod.value;
			cov.set( want === 0 ? 1 : 0, want === 1 ? 1 : 0, want === 2 ? 1 : 0, want );
		}
		for ( let lv = 0; lv < 3; lv ++ ) {
			const on = lv === want;
			for ( const m of this.lodSets[ lv ] ) m.visible = on;
		}
	}

	update( dt, camera, frustum, viewH ) {
		const life = this.life;
		const n = this.count;
		const cam = camera.position;
		const distCam = Math.hypot( this.center.x - cam.x, this.center.y - cam.y, this.center.z - cam.z );

		// Frustum & horizon check on the school's bounding sphere
		_sphere.center.copy( this.center );
		_sphere.radius = this.boundRadius + this.radius * 2 + 2.5;
		const seen = distCam < SCHOOL_DRAW_FAR + _sphere.radius && frustum.intersectsSphere( _sphere );
		this.holder.visible = seen;

		// Even when off-screen, advance lightweight centroid drift so schools move naturally rather than freezing behind you
		if ( ! this.frozen ) {
			this._stepSimulation( dt, ! seen && distCam > 75 );
		} else {
			// Frozen: gentle in-place fin flutter & gill breathing, zero translation
			for ( let i = 0; i < n; i ++ ) {
				this.tFin[ i ] += dt * 0.85;
				this.tBreath[ i ] += dt * 3.1;
				this.bend[ i ] *= 1 - damp( 5, dt );
			}
		}

		if ( ! seen ) return;

		const vh = this.baseLenM / Math.max( distCam * viewH, 1e-3 );
		this._selectLod( vh );
		this._uploadInstances( dt );
	}

	_stepSimulation( dt, cheapFar = false ) {
		const life = this.life, n = this.count;

		// 1. Update school goal & milling/ribbon state
		this.goalTimer -= dt;
		this.millTimer -= dt;
		if ( this.millTimer <= 0 ) {
			this.millTimer = 7 + this.rng() * 14;
			if ( this.formation === 'baitball' ) {
				this.millMode = this.millMode ? ( this.rng() < 0.45 ? 1 : 0 ) : ( this.rng() < 0.38 ? 1 : 0 );
				if ( this.rng() < 0.5 ) this.millDir = - this.millDir;
			}
		}

		const gdx = this.goal.x - this.center.x;
		const gdy = this.goal.y - this.center.y;
		const gdz = this.goal.z - this.center.z;
		const gDist = Math.hypot( gdx, gdy, gdz );
		if ( this.goalTimer <= 0 || gDist < Math.max( 1.8, this.bodyLen * 3.5 ) ) {
			this._pickGoal();
		}

		// Steer school centroid smoothly, probing ahead for coral/rock/shore clearance
		const wantYaw = Math.atan2( - gdz, gdx );
		const wantPitch = clamp( Math.atan2( gdy, Math.max( Math.hypot( gdx, gdz ), 0.3 ) ), - 0.38, 0.38 );
		const probeD = clamp( this.bodyLen * 4.5 + 3.2, 2.5, 14 );
		const minD = Math.max( 0.5, this.half.y * 2.8 + 0.3 );
		let steerYaw = wantYaw;
		const pr = life.probeRay( this.center.x, this.center.y, this.center.z, Math.cos( this.schoolYaw ), 0, - Math.sin( this.schoolYaw ), probeD, Math.min( this.radius + 0.35, 1.2 ), minD );
		if ( pr.clear < 0.75 ) {
			const prL = life.probeRay( this.center.x, this.center.y, this.center.z, Math.cos( this.schoolYaw + 0.75 ), 0, - Math.sin( this.schoolYaw + 0.75 ), probeD, 0.6, minD ).clear;
			const prR = life.probeRay( this.center.x, this.center.y, this.center.z, Math.cos( this.schoolYaw - 0.75 ), 0, - Math.sin( this.schoolYaw - 0.75 ), probeD, 0.6, minD ).clear;
			steerYaw = this.schoolYaw + ( prL >= prR ? 1.15 : - 1.15 );
		}

		const dSchoolYaw = wrapPi( steerYaw - this.schoolYaw );
		this.schoolYaw = wrapPi( this.schoolYaw + clamp( dSchoolYaw, - this.turnMax * 0.75 * dt, this.turnMax * 0.75 * dt ) );
		this.schoolPitch += ( wantPitch - this.schoolPitch ) * damp( 2.2, dt );

		const targetLeadSpeed = this.formation === 'cloud'
			? this.cruiseSpeed * ( 0.42 + 0.25 * Math.sin( performance.now() * 0.0007 + this.id ) )
			: this.millMode ? this.cruiseSpeed * 0.32 : this.cruiseSpeed;
		this.schoolSpeed += ( targetLeadSpeed - this.schoolSpeed ) * damp( 2.5, dt );

		const lvx = Math.cos( this.schoolYaw ) * Math.cos( this.schoolPitch ) * this.schoolSpeed;
		const lvy = Math.sin( this.schoolPitch ) * this.schoolSpeed;
		const lvz = - Math.sin( this.schoolYaw ) * Math.cos( this.schoolPitch ) * this.schoolSpeed;

		this.center.x += lvx * dt;
		this.center.y += lvy * dt;
		this.center.z += lvz * dt;
		const cs = life.water.surfaceAt( this.center.x, this.center.z, _S );
		const cFloor = life.floorAt( this.center.x, this.center.z, this.center.y );
		const cLo = cFloor + this.half.y * 1.6 + 0.22;
		const cHi = cs.level - this.half.y * 1.6 - 0.28;
		if ( cHi > cLo ) this.center.y = clamp( this.center.y, cLo, cHi );

		if ( cheapFar ) {
			for ( let i = 0; i < n; i ++ ) {
				this.px[ i ] += lvx * dt;
				this.py[ i ] += lvy * dt;
				this.pz[ i ] += lvz * dt;
				this.tSwim[ i ] += dt * 4.0;
				this.tFin[ i ] += dt * 1.2;
				this.tBreath[ i ] += dt * 3.2;
			}
			return;
		}

		// 2. Gather nearby threats (diver/camera, boat hull, and large predatory fishes!) for dynamic split / flash-expansion!
		const eye = life.eye;
		const threatR = clamp( this.bodyLen * 7.5 + 3.2, 2.8, 12.0 );
		const threatR2 = threatR * threatR;
		let predX = 0, predY = 0, predZ = 0, hasPred = false;
		if ( life.predators && life.predators.length ) {
			let bestD2 = ( threatR * 1.6 ) ** 2;
			for ( let p = 0; p < life.predators.length; p ++ ) {
				const pf = life.predators[ p ];
				if ( pf.lenM < this.baseLenM * 1.9 ) continue;
				const dx = pf.pos.x - this.center.x, dy = pf.pos.y - this.center.y, dz = pf.pos.z - this.center.z;
				const d2 = dx * dx + dy * dy + dz * dz;
				if ( d2 < bestD2 ) { bestD2 = d2; predX = pf.pos.x; predY = pf.pos.y; predZ = pf.pos.z; hasPred = true; }
			}
		}

		// 3. Couzin 3-zone neighbor interaction + formation cohesion + threat fountain-evasion
		const repR = Math.max( this.bodyLen * 1.38, 0.11 );
		const repR2 = repR * repR;
		const aliR = Math.max( this.bodyLen * 4.6, 0.45 );
		const aliR2 = aliR * aliR;
		const ca = Math.cos( this.schoolYaw ), sa = - Math.sin( this.schoolYaw );
		const rx = - sa, rz = ca;

		// Strided neighbor sampling keeps 200-fish schools O(N * 12) = ~2,400 math ops (~0.04 ms on phone!)
		const strideStep = n <= 24 ? 1 : Math.max( 1, Math.floor( n / 14 ) );
		const frameOff = ( Math.floor( performance.now() * 0.06 ) % strideStep );

		let maxDist2 = 1;
		let sumCX = 0, sumCY = 0, sumCZ = 0;

		for ( let i = 0; i < n; i ++ ) {
			const xi = this.px[ i ], yi = this.py[ i ], zi = this.pz[ i ];
			let sx = 0, sy = 0, sz = 0;
			let ax = 0, ay = 0, az = 0, aCnt = 0;

			for ( let j = frameOff; j < n; j += strideStep ) {
				if ( j === i ) continue;
				const dx = xi - this.px[ j ], dy = yi - this.py[ j ], dz = zi - this.pz[ j ];
				const d2 = dx * dx + dy * dy + dz * dz;
				if ( d2 < repR2 && d2 > 1e-6 ) {
					const d = Math.sqrt( d2 );
					const push = ( repR - d ) / ( repR * d );
					sx += dx * push;
					sy += dy * push * 1.25;
					sz += dz * push;
				} else if ( d2 < aliR2 ) {
					ax += this.vx[ j ];
					ay += this.vy[ j ];
					az += this.vz[ j ];
					aCnt ++;
				}
			}

			// Desired formation slot or swirling torus mill
			let desVX, desVY, desVZ;
			if ( this.millMode ) {
				// Swirling baitball torus around school center!
				const rxC = xi - this.center.x, rzC = zi - this.center.z;
				const rHoriz = Math.hypot( rxC, rzC ) || 0.1;
				const torusR = clamp( Math.cbrt( n ) * this.bodyLen * 0.85, 0.8, 9.5 );
				const tx = - rzC / rHoriz * this.millDir;
				const tz = rxC / rHoriz * this.millDir;
				const radialPull = clamp( ( torusR - rHoriz ) * 0.65, - 1.2, 1.2 );
				desVX = ( tx + ( rxC / rHoriz ) * radialPull ) * this.cruiseSpeed * 1.08;
				desVZ = ( tz + ( rzC / rHoriz ) * radialPull ) * this.cruiseSpeed * 1.08;
				desVY = ( this.center.y + this.slotY[ i ] * 0.65 - yi ) * 1.1;
			} else {
				const slotWX = this.center.x + ca * this.slotX[ i ] + rx * this.slotZ[ i ];
				const slotWY = this.center.y + this.slotY[ i ];
				const slotWZ = this.center.z + sa * this.slotX[ i ] + rz * this.slotZ[ i ];
				const pullK = this.formation === 'cloud' ? 0.85 : 0.68;
				const wander = this.formation === 'cloud' ? 0.36 : 0.14;
				const ph = this.phaseSeed[ i ] + this.tFin[ i ] * 0.55;
				desVX = lvx + ( slotWX - xi ) * pullK + Math.cos( ph ) * this.cruiseSpeed * wander;
				desVY = lvy + ( slotWY - yi ) * ( pullK * 1.15 ) + Math.sin( ph * 1.3 ) * this.cruiseSpeed * wander * 0.4;
				desVZ = lvz + ( slotWZ - zi ) * pullK + Math.sin( ph ) * this.cruiseSpeed * wander;
			}

			if ( aCnt > 0 ) {
				const invA = 1 / aCnt;
				const aliW = this.formation === 'cloud' ? 0.28 : 0.52;
				desVX = lerp( desVX, ax * invA, aliW );
				desVY = lerp( desVY, ay * invA, aliW * 0.6 );
				desVZ = lerp( desVZ, az * invA, aliW );
			}

			// Add crisp neighbor repulsion
			const repGain = this.cruiseSpeed * 2.1;
			desVX += sx * repGain;
			desVY += sy * repGain;
			desVZ += sz * repGain;

			// Predator & diver flash-expansion / split evasion!
			let burstK = 0;
			const ex = xi - eye.x, ey = yi - eye.y, ez = zi - eye.z;
			const ed2 = ex * ex + ey * ey + ez * ez;
			if ( ed2 < threatR2 && ed2 > 1e-4 ) {
				const ed = Math.sqrt( ed2 );
				const f = Math.pow( 1 - ed / threatR, 1.6 );
				desVX += ( ex / ed ) * this.burstSpeed * f * 1.45;
				desVY += ( ey / ed ) * this.burstSpeed * f * 0.45;
				desVZ += ( ez / ed ) * this.burstSpeed * f * 1.45;
				burstK = Math.max( burstK, f );
			}
			if ( hasPred ) {
				const pdx = xi - predX, pdy = yi - predY, pdz = zi - predZ;
				const pd2 = pdx * pdx + pdy * pdy + pdz * pdz;
				const pLim = threatR * 1.45;
				if ( pd2 < pLim * pLim && pd2 > 1e-4 ) {
					const pd = Math.sqrt( pd2 );
					const f = Math.pow( 1 - pd / pLim, 1.4 );
					desVX += ( pdx / pd ) * this.burstSpeed * f * 1.8;
					desVY += ( pdy / pd ) * this.burstSpeed * f * 0.5;
					desVZ += ( pdz / pd ) * this.burstSpeed * f * 1.8;
					burstK = Math.max( burstK, f );
				}
			}

			// Smoothly steer individual heading, pitch, banking roll & speed
			const wantSpd = clamp(
				Math.hypot( desVX, desVY, desVZ ),
				this.cruiseSpeed * ( this.formation === 'cloud' ? 0.22 : 0.48 ),
				lerp( this.cruiseSpeed * 1.28, this.burstSpeed, burstK ),
			);
			const prevYaw = this.yaw[ i ];
			const targetYaw = Math.hypot( desVX, desVZ ) > 1e-4 ? Math.atan2( - desVZ, desVX ) : prevYaw;
			const turnLim = this.turnMax * ( 1 + burstK * 1.3 ) * dt;
			const dYaw = clamp( wrapPi( targetYaw - prevYaw ), - turnLim, turnLim );
			const newYaw = wrapPi( prevYaw + dYaw );
			const yawRate = dYaw / Math.max( dt, 1e-4 );

			const horizMag = Math.max( Math.hypot( desVX, desVZ ), 0.05 );
			const targetPitch = clamp( Math.atan2( desVY, horizMag ), - 0.52, 0.52 );
			const prevPitch = this.pitch[ i ];
			const newPitch = prevPitch + ( targetPitch - prevPitch ) * damp( 5.5, dt );
			const pitchRate = ( newPitch - prevPitch ) / Math.max( dt, 1e-4 );

			// Synchronized banking roll into turns -> catches sunlight for dramatic shiny school flashes!
			const bankGain = ( this.gait.bank || 0.36 ) * ( 1 + burstK * 0.65 );
			const targetRoll = clamp( - yawRate * bankGain * 0.55, - 0.68, 0.68 );
			this.roll[ i ] += ( targetRoll - this.roll[ i ] ) * damp( 6.5, dt );

			const spd = this.speed[ i ] + ( wantSpd - this.speed[ i ] ) * damp( 4.5 + burstK * 6, dt );
			this.speed[ i ] = spd;
			this.yaw[ i ] = newYaw;
			this.pitch[ i ] = newPitch;

			const cp = Math.cos( newPitch );
			const vx = Math.cos( newYaw ) * cp * spd;
			const vy = Math.sin( newPitch ) * spd;
			const vz = - Math.sin( newYaw ) * cp * spd;
			this.vx[ i ] = vx; this.vy[ i ] = vy; this.vz[ i ] = vz;

			let nx = xi + vx * dt;
			let ny = yi + vy * dt;
			let nz = zi + vz * dt;

			// Keep strictly under wave troughs and clear of seabed/corals/rocks
			const szSc = this.sizeMul[ i ];
			const reach = ( this.half.y * Math.abs( Math.cos( newPitch ) ) + this.half.x * Math.abs( Math.sin( newPitch ) ) ) * szSc;
			const s = life.water.surfaceAt( nx, nz, _S );
			const floor = life.floorAt( nx, nz, ny );
			const lid = s.height - reach * 1.12 - 0.10;
			const sill = floor + reach * 1.08 + 0.06;
			if ( sill < lid ) {
				if ( ny < sill ) { ny = sill; this.pitch[ i ] = Math.max( this.pitch[ i ], 0.08 ); }
				if ( ny > lid ) { ny = lid; this.pitch[ i ] = Math.min( this.pitch[ i ], - 0.08 ); }
			} else if ( ny > lid ) {
				ny = lid;
			}
			// Soft push out of 3D reef corals/rocks (sampled economically on rotating subset)
			if ( ( ( i + frameOff ) & 3 ) === 0 ) {
				const sd = life.solid( nx, ny, nz );
				const pad = Math.min( this.radius * szSc * 0.55 + 0.12, 0.65 );
				if ( sd < pad ) {
					const g = life.solidGrad( nx, ny, nz, 0.35, _grad );
					const push = pad - sd;
					nx += g.x * push;
					ny = Math.min( lid, ny + g.y * push );
					nz += g.z * push;
				}
			}

			this.px[ i ] = nx; this.py[ i ] = ny; this.pz[ i ] = nz;

			// Spine C-bend, pitch arch, effort & stride-matched tail clock (zero skating!)
			const wantBend = clamp( yawRate / Math.max( this.turnMax, 0.5 ) * ( this.gait.flex || 0.25 ) * 1.4, - 0.42, 0.42 );
			const wantArch = clamp( pitchRate * ( this.gait.arch || 0.14 ) * 0.6, - 0.25, 0.25 );
			this.bend[ i ] += ( wantBend - this.bend[ i ] ) * damp( 7, dt );
			this.arch[ i ] += ( wantArch - this.arch[ i ] ) * damp( 6, dt );
			this.effort[ i ] += ( clamp( ( spd / this.cruiseSpeed - 0.85 ) * 0.9 + burstK * 0.7, 0, 1 ) - this.effort[ i ] ) * damp( 5, dt );

			const bodyLenI = this.bodyLen * szSc;
			const beatsPerSec = Math.max( 0.32, spd / Math.max( bodyLenI * this.stride, 0.015 ) );
			const rate = clamp( beatsPerSec / this.beat0, 0.38, 3.6 );
			this.tSwim[ i ] += dt * rate;
			this.tFin[ i ] += dt * lerp( 1, rate, 0.55 );
			this.tBreath[ i ] += dt * ( 2.8 + this.effort[ i ] * 2.4 );

			sumCX += nx; sumCY += ny; sumCZ += nz;
			const cdx = nx - this.center.x, cdy = ny - this.center.y, cdz = nz - this.center.z;
			const cd2 = cdx * cdx + cdy * cdy + cdz * cdz;
			if ( cd2 > maxDist2 ) maxDist2 = cd2;
		}

		// Gently anchor center to actual school mean so bounding sphere stays tight
		const invN = 1 / n;
		this.center.set(
			lerp( this.center.x, sumCX * invN, 0.25 ),
			lerp( this.center.y, sumCY * invN, 0.25 ),
			lerp( this.center.z, sumCZ * invN, 0.25 ),
		);
		this.boundRadius = Math.sqrt( maxDist2 );
	}

	_uploadInstances( _dt ) {
		const life = this.life;
		const n = this.count;
		const d = this.texData;
		const r0 = 0, r1 = n * 4, r2 = n * 8, r3 = n * 12;

		for ( let i = 0; i < n; i ++ ) {
			const o0 = r0 + i * 4, o1 = r1 + i * 4, o2 = r2 + i * 4, o3 = r3 + i * 4;
			if ( i === this.hiddenIndex ) {
				d[ o0 ] = 0; d[ o0 + 1 ] = - 1e4; d[ o0 + 2 ] = 0; d[ o0 + 3 ] = 0;
				d[ o1 ] = 0; d[ o1 + 1 ] = 0; d[ o1 + 2 ] = 0; d[ o1 + 3 ] = 1;
				continue;
			}
			const x = this.px[ i ], z = this.pz[ i ];
			const s = life.water.surfaceAt( x, z, _S );
			const heave = ( s.height - s.level ) * Math.exp( - Math.max( 0, s.level - this.py[ i ] ) / SURGE_DECAY );
			const sc = this.baseScale * this.sizeMul[ i ];
			const reach = this.half.y * this.sizeMul[ i ];
			const y = Math.min( this.py[ i ] + heave, s.height - reach * 1.08 - 0.07 );

			_q.setFromAxisAngle( Y, this.yaw[ i ] )
				.multiply( _qa.setFromAxisAngle( Z, this.pitch[ i ] ) )
				.multiply( _qb.setFromAxisAngle( X, this.roll[ i ] ) );

			d[ o0 ] = x;
			d[ o0 + 1 ] = y;
			d[ o0 + 2 ] = z;
			d[ o0 + 3 ] = sc;

			d[ o1 ] = _q.x;
			d[ o1 + 1 ] = _q.y;
			d[ o1 + 2 ] = _q.z;
			d[ o1 + 3 ] = _q.w;

			const ampMul = clamp( 0.82 + 0.38 * ( this.speed[ i ] / this.cruiseSpeed ) + 0.25 * this.effort[ i ], 0.55, 1.55 );
			d[ o2 ] = this.tSwim[ i ];
			d[ o2 + 1 ] = this.tFin[ i ];
			d[ o2 + 2 ] = ampMul;
			d[ o2 + 3 ] = this.tBreath[ i ];

			d[ o3 ] = this.bend[ i ];
			d[ o3 + 1 ] = this.arch[ i ];
			d[ o3 + 2 ] = this.effort[ i ];
			d[ o3 + 3 ] = 0.04 * ( 0.5 + 0.5 * Math.sin( this.tBreath[ i ] ) );
		}

		this.tex.upload( d );
	}

	dispose( life ) {
		life.scene.remove( this.holder );
		for ( const m of this.allMats ) life._drop( m );
		this.allMats.length = 0;
		if ( this.tex ) { this.tex.destroy(); this.tex = null; }
		life._releaseFamily( this.family );
	}
}
