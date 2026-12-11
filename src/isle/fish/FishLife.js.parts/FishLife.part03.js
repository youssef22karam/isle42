		// Already warm in VRAM: spawn immediately in < 1 ms
		const existing = this.families.get( key );
		if ( existing && ! existing.sole ) {
			this._placeBatch( existing, { name: info.name, sci: info.sci, count, size } );
			this.error = null;
			this._changed();
			return { ok: true, baked: true, name: info.name, sci: info.sci, tier: info.tier || '', habitat: info.habitat || '', seed: info.seed || 0 };
		}
		// Async non-blocking decode (textures decode on browser background thread; zero frame freeze)
		const epoch = this._epoch;
		this._pendingAsync += count;
		const meta = fishBakeStore.getMeta( key );
		const isHorse = meta && meta.kind === 'horse';
		( async () => {
			try {
				if ( isHorse ) {
					const buf = await fishBakeStore.getRecordBuffer( key );
					if ( this._epoch !== epoch ) return;
					for ( let i = 0; i < count; i ++ ) {
						const decoded = await decodeFishRecord( buf );
						if ( this._epoch !== epoch ) { decoded.build.dispose(); return; }
						finalizeFish( decoded.build.group );
						const fam = { key: key + '#' + ( UID + 1 ), build: decoded.build, box: decoded.box, lodGeo: null, refs: 0, owned: false, sole: true };
						this._placeOne( fam, { name: info.name || decoded.meta.name, sci: info.sci || decoded.meta.sci, size }, i, count );
					}
				} else {
					let fam = this.families.get( key );
					if ( ! fam ) {
						let p = this._loadingFam.get( key );
						if ( ! p ) {
							p = fishBakeStore.loadFamily( key ).then( ( decoded ) => {
								if ( this._epoch !== epoch ) {
									if ( decoded.lodGeo ) for ( const lv of [ 1, 2 ] ) for ( const g of decoded.lodGeo[ lv ].values() ) g.dispose();
									decoded.build.dispose();
									return null;
								}
								finalizeFish( decoded.build.group );
								const created = { key, build: decoded.build, box: decoded.box, lodGeo: decoded.lodGeo, refs: 0, owned: false, sole: false };
								this.families.set( key, created );
								return created;
							} ).finally( () => { this._loadingFam.delete( key ); } );
							this._loadingFam.set( key, p );
						}
						fam = await p;
					}
					if ( ! fam || this._epoch !== epoch ) return;
					this._placeBatch( fam, { name: info.name, sci: info.sci, count, size } );
				}
				this.error = null;
			} catch ( e ) {
				console.error( 'FishLife: failed to spawn baked fish', key, e );
				this.error = `Could not load ${ info.name }`;
			} finally {
				if ( this._epoch === epoch ) this._pendingAsync = Math.max( 0, this._pendingAsync - count );
				this._changed();
			}
		} )();
		return { ok: true, baked: true, name: info.name, sci: info.sci, tier: info.tier || '', habitat: info.habitat || '', seed: info.seed || 0 };
	}
	_enqueue( job ) {
		const why = this.canSpawn();
		if ( why ) return { ok: false, reason: why };
		job.count = clamp( Math.round( job.count ), 1, MAX_FISH - this._reserved() );
		job.size = clamp( job.size, 0.1, 40 );
		job.wait = 2; // frames: the page shows that it is growing before the build takes the thread
		this.queue.push( job );
		this.busy = job.name;
		this._changed();
		return { ok: true, baked: false, name: job.name, sci: job.sci, tier: job.tier || '', habitat: job.habitat || '', seed: job.genSeed || 0 };
	}
	// one waiting live build a frame
	_pump() {
		const job = this.queue[ 0 ];
		if ( ! job || -- job.wait > 0 ) return;
		this.queue.shift();
		try {
			this._grow( job );
			this.error = null;
		} catch ( e ) {
			console.error( 'FishLife: could not build', job.name, e );
			this.error = `Could not grow ${ job.name }`;
		}
		this.busy = this.queue.length ? this.queue[ 0 ].name : null;
		this._changed();
	}
	// the shared build of a species: geometry and textures are made once and worn by every individual
	_family( job ) {
		let fam = this.families.get( job.key );
		if ( fam ) return fam;
		const build = buildFish( job.sp, job.seed );
		const box = new Box3().setFromObject( build.group ); // before the buffers are packed
		finalizeFish( build.group );
		fam = { key: job.key, build, box, refs: 0, owned: false, sole: !! build.tick };
		fam.lodGeo = fam.sole ? null : buildFamilyLods( build ); // a seahorse is one articulated build: one set
		if ( ! fam.sole ) this.families.set( job.key, fam ); // a seahorse articulates itself: each is its own build
		return fam;
	}
	// another individual of a family: its own animation state and materials, the family's geometry and textures
	_individual( fam ) {
		if ( ! fam.owned ) { fam.owned = true; return fam.build; }
		const src = fam.build, u = cloneFishUniforms( src.uniforms ), made = new Map(), group = new Group();
		const copy = ( m ) => { if ( ! m.fishFu ) return m; let c = made.get( m ); if ( ! c ) made.set( m, c = cloneFishMaterial( m, u ) ); return c; };
		group.quaternion.copy( src.group.quaternion );
		for ( const ch of src.group.children ) {
			if ( ! ch.isMesh ) continue;
			const mesh = new Mesh( ch.geometry, Array.isArray( ch.material ) ? ch.material.map( copy ) : copy( ch.material ) );
			mesh.name = ch.name; mesh.renderOrder = ch.renderOrder; mesh.frustumCulled = false; mesh.castShadow = false;
			mesh.position.copy( ch.position ); mesh.quaternion.copy( ch.quaternion ); mesh.scale.copy( ch.scale );
			mesh.layers.mask = ch.layers.mask;
			group.add( mesh );
		}
		return { ...src, group, uniforms: u, clone: true, dispose: () => { for ( const c of made.values() ) this._drop( c ); } };
	}
	// Find a verified obstacle-free spawn point near the desired spot in front of the diver
	_findClearSpawn( fish, ax, az, rx, rz, i, n ) {
		const cam = this.camera;
		const baseAhead = clamp( fish.radius * 3.2 + 1.0, 1.3, 16 ) + ( n > 1 ? rnd( - 0.3, 0.6 ) * fish.radius : 0 );
		const gap = clamp( fish.radius * 2.2, 0.25, 6 );
		const side = ( i - ( n - 1 ) / 2 ) * gap;
		const baseY = cam.position.y - 0.15 - fish.half.y + ( n > 1 ? rnd( - 0.5, 0.5 ) * gap : 0 );
		const pad = Math.min( Math.max( fish.half.y, fish.half.z * 0.6 ) + 0.16, 0.68 );
		const offsets = [
			[ 0, 0, 0 ], [ 0, 0.7, 0 ], [ - 0.6, 0.4, 0 ], [ 0.8, 0.5, 0.7 ],
			[ 0.8, 0.5, - 0.7 ], [ 0, 1.4, 0 ], [ 1.6, 0.8, 1.2 ], [ 1.6, 0.8, - 1.2 ],
		];
		let bestX = cam.position.x + ax * baseAhead + rx * side;
		let bestY = baseY;
		let bestZ = cam.position.z + az * baseAhead + rz * side;
		let bestD = - 1e9;
		for ( const [ da, dy, ds ] of offsets ) {
			const a = Math.max( 1.0, baseAhead + da );
			const tx = cam.position.x + ax * a + rx * ( side + ds );
			const tz = cam.position.z + az * a + rz * ( side + ds );
			const c = this.column( tx, tz, baseY + dy, fish );
			const ty = c.hi > c.lo ? clamp( baseY + dy, c.lo + 0.08, c.hi - 0.08 ) : c.hi;
			const sd = this.solid( tx, ty, tz );
			if ( sd > bestD ) { bestD = sd; bestX = tx; bestY = ty; bestZ = tz; }
			if ( sd >= pad && c.hi - c.lo > 0.2 ) break;
		}
		_v.set( bestX, bestY, bestZ );
	}
	_placeOne( fam, info, i, n ) {
		const cam = this.camera;
		lookDir( cam, _d );
		const fx = _d.x, fz = _d.z, fl = Math.hypot( fx, fz ) || 1, ax = fx / fl, az = fz / fl, rx = - az, rz = ax;
		fam.refs ++;
		const fish = new Fish( this, fam, this._individual( fam ), { name: info.name, sci: info.sci, size: info.size * ( n > 1 ? rnd( 0.86, 1.08 ) : 1 ) } );
		this._findClearSpawn( fish, ax, az, rx, rz, i, n );
		fish.place( _v, Math.atan2( - rz, rx ) + rnd( - 0.25, 0.25 ) );
		fish.setUnder( this._under !== false );
		fish.settle( 0.016 );
		this.scene.add( fish.holder );
		this.fishes.push( fish );
	}
	_placeBatch( fam, info ) {
		for ( let i = 0; i < info.count; i ++ ) {
			this._placeOne( fam, info, i, info.count );
		}
	}
	_grow( job ) {
		const n = job.count;
		for ( let i = 0; i < n; i ++ ) {
			const fam = job.sp.horse && i > 0 ? this._family( { ...job, key: job.key + '#' + i, seed: job.seed + i } ) : this._family( job );
			this._placeOne( fam, job, i, n );
		}
	}
	// ---------------------------------------------------------------------------------- the water over and under a place
	surfaceAt( x, z ) { return this.water.surfaceAt( x, z, _S ).height; }
	// The water column a fish can use at ( x, z ): its middle may be between lo and hi (still water), under
	// `surface` (the wave there now). y: about where the fish is (the kelp world's rock can overhang).
	column( x, z, y, fish ) {
		const s = this.water.surfaceAt( x, z, _S ), out = this._col;
		let floor = s.level - s.depth;
		const m = this.marine;
		if ( m && m.floorHeightAt ) { const h = m.floorHeightAt( x, z, y + 0.5 ); if ( Number.isFinite( h ) && h > floor ) floor = h; }
		const reach = fish ? fish.reach : 0.1;
		out.surface = s.height;
		out.level = s.level;
		out.lo = floor + reach * 1.06 + 0.06;
		out.hi = s.level - reach * 1.08 - 0.18;
		return out;
	}
	homeRadius( fish ) { return clamp( 3.2 * fish.bodyLen + 1.6, 2.2, 14 ); }
	// the bed under ( x, z ): the terrain, or the kelp world's rock below y
	floorAt( x, z, y ) {
		const s = this.water.surfaceAt( x, z, _S );
		let floor = s.level - s.depth;
		const m = this.marine;
		if ( m && m.floorHeightAt ) { const h = m.floorHeightAt( x, z, y + 0.5 ); if ( Number.isFinite( h ) && h > floor ) floor = h; }
		return floor;
	}
	// the kelp world's chunk under ( x, z ), if it has been built
	_chunkAt( x, z ) {
		const m = this.marine;
		if ( ! m || ! m.chunksMap || ! m.data ) return null;
		const wx = x + m.data.offsetX, wz = z + m.data.offsetZ;
		const ch = m.chunksMap.get( `${ Math.floor( wx / CHUNK_W ) },${ Math.floor( wz / CHUNK_W ) }` );
		return ch && ! ch.empty ? ch : null;
	}
	_solidMarineObst( ch, wx, y, wz, d ) {
		if ( ! ch || ch.empty || ! ch.fishObst || ! ch.fishObst.length ) return d;
		const o = ch.fishObst;
		for ( let i = 0; i < o.length; i += 4 ) {
			const r = o[ i + 3 ], dx = wx - o[ i ], dz = wz - o[ i + 2 ], hh = dx * dx + dz * dz;
			const lim = r + 3.2;
			if ( hh > lim * lim ) continue;
			const dy = ( y - ( o[ i + 1 ] + r * 0.88 ) ) / 1.28;
			const e = ( Math.sqrt( hh + dy * dy ) / r - 1 ) * r;
			if ( e < d ) d = e;
		}
		return d;
	}
	_solidFreshCell( cell, bx, bz, x, y, z, d ) {
		if ( ! cell || cell.empty ) return d;
		for ( let ki = 0; ki < FRESH_SOLID_KEYS.length; ki ++ ) {
			const k = FRESH_SOLID_KEYS[ ki ];
			const a = cell[ k ];
			if ( ! a ) continue;
			const isLog = k === 'log';
			for ( let i = 0; i < a.length; i += 16 ) {
				const sz = a[ i + 3 ];
				if ( sz < 0.22 ) continue;
				const rx = bx + a[ i ], ry = a[ i + 1 ], rz = bz + a[ i + 2 ];
				const r = sz * ( isLog ? 0.48 : 0.68 );
				const dx = x - rx, dz = z - rz, hh = dx * dx + dz * dz;
				const lim = r + 2.4;
				if ( hh > lim * lim ) continue;
				const tall = a[ i + 5 ] || 1;
				const cy = isLog ? ry : ry + sz * 0.42 * tall;
				const dy = ( y - cy ) / Math.max( 0.55, isLog ? 0.65 : 0.85 * tall );
				const e = Math.sqrt( hh + dy * dy ) - r;
				if ( e < d ) d = e;
			}
		}
		return d;
	}
	// How far ( x, y, z ) is from the nearest solid, in metres (negative inside one): terrain heightfield,
	// marine rock 3D SDF, marine boulders/corals/sponges (including neighbouring chunks across boundaries),
	// freshwater lake/river/wetland rocks & logs, and the submerged boat hull.
	solid( x, y, z ) {
		const s = this.water.surfaceAt( x, z, _S );
		let d = y - ( s.level - s.depth );
		const m = this.marine;
		if ( m ) {
			if ( m.ownsFloorAt && m.sampleWorldSD && m.ownsFloorAt( x, z ) ) {
				const sd = m.sampleWorldSD( x, y, z );
				if ( sd > - 0.96 && - sd < d ) d = - sd;
			}
			if ( m.chunksMap && m.data ) {
				const wx = x + m.data.offsetX, wz = z + m.data.offsetZ;
				const cx = Math.floor( wx / CHUNK_W ), cz = Math.floor( wz / CHUNK_W );
				const lx = wx - cx * CHUNK_W, lz = wz - cz * CHUNK_W;
				const pad = 4.8;
				const dx0 = lx < pad ? - 1 : 0, dx1 = lx > CHUNK_W - pad ? 1 : 0;
				const dz0 = lz < pad ? - 1 : 0, dz1 = lz > CHUNK_W - pad ? 1 : 0;
				for ( let oz = dz0; oz <= dz1; oz ++ ) {
					for ( let ox = dx0; ox <= dx1; ox ++ ) {
						d = this._solidMarineObst( m.chunksMap.get( `${ cx + ox },${ cz + oz }` ), wx, y, wz, d );
					}
				}
			}
		}
		// Freshwater bed rocks, stones & sunken logs
		const fw = this.freshwater && this.freshwater.growth;
		if ( fw && fw.cells && this.data && y < 3.5 && y > - 15 ) {
			const wx = x + this.data.offsetX, wz = z + this.data.offsetZ;
			const cx = Math.floor( wx / FRESH_CELL ), cz = Math.floor( wz / FRESH_CELL );
			const lx = wx - cx * FRESH_CELL, lz = wz - cz * FRESH_CELL;
			const pad = 3.0;
			const dx0 = lx < pad ? - 1 : 0, dx1 = lx > FRESH_CELL - pad ? 1 : 0;
			const dz0 = lz < pad ? - 1 : 0, dz1 = lz > FRESH_CELL - pad ? 1 : 0;
			for ( let oz = dz0; oz <= dz1; oz ++ ) {
				for ( let ox = dx0; ox <= dx1; ox ++ ) {
					const ccx = cx + ox, ccz = cz + oz;
					const cell = fw.cells.get( `${ ccx },${ ccz }` );
					if ( cell && ! cell.empty ) {
						d = this._solidFreshCell( cell, ccx * FRESH_CELL - this.data.offsetX, ccz * FRESH_CELL - this.data.offsetZ, x, y, z, d );
					}
				}
			}
		}
		// Submerged boat hull clearance
		const bg = this.boat && this.boat.model && this.boat.model.group;
		if ( bg && y > bg.position.y - 2.6 ) {
			const dx = x - bg.position.x, dz = z - bg.position.z;
			const hh = dx * dx + dz * dz;
			if ( hh < 81 ) {
				const dy = ( y - ( bg.position.y - 0.3 ) ) / 0.85;
				const bd = Math.sqrt( hh + dy * dy ) - 3.6;
				if ( bd < d ) d = bd;
			}
		}
		return d;
	}
	// Unbiased outward 3D gradient of solid() at (x, y, z). If deep inside a saturated SDF rock, searches an
	// expanding 14-direction shell so fish escape toward true open water instead of pushing up into an overhang.
	solidGrad( x, y, z, e, out ) {
		const gx = this.solid( x + e, y, z ) - this.solid( x - e, y, z );
		const gy = this.solid( x, y + e, z ) - this.solid( x, y - e, z );
		const gz = this.solid( x, y, z + e ) - this.solid( x, y, z - e );
		const l = Math.hypot( gx, gy, gz );
		if ( l > 0.015 ) return out.set( gx / l, gy / l, gz / l );
		let bestD = - 1e9, bx = 0, by = 1, bz = 0;
		for ( const r of [ 0.7, 1.6, 2.8 ] ) {
			for ( let i = 0; i < ESC_DIRS.length; i ++ ) {
				const dir = ESC_DIRS[ i ];
				const sd = this.solid( x + dir[ 0 ] * r, y + dir[ 1 ] * r, z + dir[ 2 ] * r );
				if ( sd > bestD ) { bestD = sd; bx = dir[ 0 ]; by = dir[ 1 ]; bz = dir[ 2 ]; }
			}
			if ( bestD > 0.15 ) break;
		}
		const bl = Math.hypot( bx, by, bz ) || 1;
		return out.set( bx / bl, by / bl, bz / bl );
	}
	// Multi-step swept ray probe: returns clearance ratio [0..1] along (dx, dy, dz) out to maxDist.
	probeRay( ox, oy, oz, dx, dy, dz, maxDist, rad, minDepth ) {
		let minD = 99;
		for ( let i = 0; i < RAY_FRACS.length; i ++ ) {
			const f = RAY_FRACS[ i ];
			const t = maxDist * f;
			const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
			const s = this.water.surfaceAt( px, pz, _S );
			// Stop before water surface or overly shallow water
			if ( s.depth < minDepth || py > s.height - rad - 0.12 ) {
				const prevF = i > 0 ? RAY_FRACS[ i - 1 ] : 0;
				_probe.clear = prevF * 0.65;
				_probe.hitDist = maxDist * prevF;
				_probe.minD = - 0.5;
				return _probe;
			}
			const sd = this.solid( px, py, pz );
			if ( sd < minD ) minD = sd;
			if ( sd < rad ) {
				const prevF = i > 0 ? RAY_FRACS[ i - 1 ] : 0;
				const frac = clamp( sd / Math.max( rad, 0.05 ), 0, 1 );
				const hitF = lerp( prevF, f, frac );
				_probe.clear = hitF;
				_probe.hitDist = maxDist * hitF;
				_probe.minD = sd;
				return _probe;
			}
		}
		_probe.clear = 1;
		_probe.hitDist = maxDist;
		_probe.minD = minD;
		return _probe;
	}
	// Line-of-sight check between two 3D points so goals are never placed behind walls or rocks.
	hasClearPath( a, b, rad, minDepth ) {
		const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
		const dist = Math.hypot( dx, dy, dz );
		if ( dist < 0.05 ) return true;
		const steps = Math.min( 7, Math.max( 3, Math.ceil( dist / 1.4 ) ) );
		for ( let i = 1; i < steps; i ++ ) {
			const t = i / steps;
			const px = a.x + dx * t, py = a.y + dy * t, pz = a.z + dz * t;
			const s = this.water.surfaceAt( px, pz, _S );
			if ( s.depth < minDepth || py > s.height - rad - 0.1 ) return false;
			if ( this.solid( px, py, pz ) < rad ) return false;
		}
		return true;
	}
	// The kelp stalk nearest ahead of a fish at ( x, y, z ) heading ( ax, az ): within `reach` of it and at its
	// height, or within `flank` of it anywhere round. Out: the way from the stalk to the fish ( nx, nz ), the
	// distance, and which side of the heading the stalk is ( side: +1 left, -1 right ). Null when there is none.
	kelpNear( x, y, z, ax, az, reach, flank ) {
		const ch = this._chunkAt( x, z );
		if ( ! ch || ! ch.fishKelp || ! ch.fishKelp.length ) return null;
		const k = ch.fishKelp, m = this.marine, wx = x + m.data.offsetX, wz = z + m.data.offsetZ;
		let best = - 1, bd = reach;
		for ( let i = 0; i < k.length; i += 4 ) {
			const dx = k[ i ] - wx, dz = k[ i + 2 ] - wz, h = Math.hypot( dx, dz );
			if ( h >= bd || y < k[ i + 1 ] - 0.3 || y > k[ i + 1 ] + k[ i + 3 ] + 0.3 ) continue;
			const along = ( dx * ax + dz * az ) / Math.max( h, 1e-4 );
			if ( along < 0.35 && h > flank ) continue; // behind or beside it, and clear of its flank
			bd = h; best = i;
		}
		if ( best < 0 ) return null;
		const dx = k[ best ] - wx, dz = k[ best + 2 ] - wz, h = Math.max( bd, 1e-4 );
		_K.nx = - dx / h; _K.nz = - dz / h; _K.d = bd;
		_K.side = ( ax * dz - az * dx ) < 0 ? 1 : - 1;
		return _K;
	}
	// ---------------------------------------------------------------------------------- each frame
	// Before the cameras: the fishes swim, then the eye (the diver's, or the inspection camera) sees them where they are.
	update( dt, camera ) {
		dt = Math.min( dt, 0.05 );
		this._pump();
		flushFishTextures();
		const under = G.cameraUnderwater.value > 0.5;
		if ( under !== this._under ) { this._under = under; for ( const f of this.fishes ) f.setUnder( under ); }
		if ( ! this.fishes.length ) return;
		const cam = camera.position;
		lookDir( camera, _v );
		const fl = Math.hypot( _v.x, _v.z ) || 1, ax = _v.x / fl, az = _v.z / fl;
		// the view: its frustum (a whole fish in or out of it) and its height at a metre, for the sets
		camera.updateMatrixWorld();
		_vp.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse.copy( camera.matrixWorld ).invert() );
		_frustum.setFromProjectionMatrix( _vp, camera.coordinateSystem, camera.reversedDepth !== false );
		const viewH = 2 * Math.tan( ( camera.fov || 60 ) * Math.PI / 360 );
		for ( const f of this.fishes ) {
			// the diver has swum on: the fish's home water comes along, and the fish swims after it
			if ( ! f.frozen && this.focus !== f ) {
				const hx = cam.x + ax * 5 - f.home.x, hz = cam.z + az * 5 - f.home.z, hd = Math.hypot( hx, hz );
				if ( hd > 70 ) {
					// left far behind (a quick travel): it turns up in front of the diver again
					_d.set( cam.x + ax * ( f.radius * 3.2 + 1.5 ), cam.y - 0.3, cam.z + az * ( f.radius * 3.2 + 1.5 ) );
					const c = this.column( _d.x, _d.z, _d.y, f );
					if ( c.hi - c.lo > 0.15 ) { _d.y = clamp( _d.y, c.lo, c.hi ); f.place( _d, f.yaw ); f.revealT = 0; f.build.uniforms.uReveal.value = 0; }
				} else if ( hd > FOLLOW_AT + this.homeRadius( f ) * 0.5 ) {
					const step = Math.min( hd, 3 * dt ) / hd, nx = f.home.x + hx * step, nz = f.home.z + hz * step;
					const c = this.column( nx, nz, f.home.y, f );
					if ( c.hi - c.lo > 0.15 ) {
						f.home.x = nx; f.home.z = nz;
						f.home.y = clamp( f.home.y + clamp( cam.y - 0.3 - f.home.y, - dt, dt ), c.lo, c.hi );
						if ( Math.hypot( f.goal.x - nx, f.goal.z - nz ) > this.homeRadius( f ) * 1.5 && f.mode !== 'dart' ) { f.mode = 'cruise'; f.timer = 6; f.goal.copy( f.home ); }
					}
				}
			}
			f.swim( dt );
			f.settle( dt );
			// out in the murk, or out of the view, it is not drawn (nor animated: its clocks still run)
			const far = Math.hypot( f.holder.position.x - cam.x, f.holder.position.y - cam.y, f.holder.position.z - cam.z );
			const r = f.radius * 1.25 + 0.05;
			_sphere.center.copy( f.holder.position ); _sphere.radius = r;
			// Fish stay drawn well past the murk's end: distance fades them into the water colour (murk in the shader)
			// instead of cutting them off at a hard radius. Only the camera's far plane and the frustum limit them now.
			const seen = far < FISH_DRAW_FAR + r && _frustum.intersectsSphere( _sphere );
			f.holder.visible = seen;
			if ( ! seen && f.revealT >= 2 ) { f.t += dt * f.rate; f.clock += dt; f.ft += dt; f.bt += dt; f.lod.warm -= dt; continue; }
			f.animate( dt );
			f.lodStep( dt, f.lenM / Math.max( far * viewH, 1e-3 ) );
		}
	}
	// the world's origin moved (islands-main maybeShift)
	shift( dx, dz ) {
		for ( const f of this.fishes ) for ( const v of [ f.pos, f.home, f.goal, f.safe, f.holder.position ] ) { v.x -= dx; v.z -= dz; }
		this.orbit.pos.x -= dx; this.orbit.pos.z -= dz;
		this.orbit.aim.x -= dx; this.orbit.aim.z -= dz;
	}
	// ---------------------------------------------------------------------------------- the fishes in the water
	list() {
		const cam = this.camera.position;
		return this.fishes.map( ( f ) => ( {
			uid: f.uid, name: f.name, sci: f.sci, id: f.sp.id, lenM: f.lenM, frozen: f.frozen,
			doing: f.frozen ? MODE_LABEL.held : MODE_LABEL[ f.mode ],
			swim: f.sp.swim ? f.sp.swim.mode : '',
			away: Math.hypot( f.holder.position.x - cam.x, f.holder.position.y - cam.y, f.holder.position.z - cam.z ),
		} ) );
	}
	state() {
		const f = this.focus;
		return {
 version: this.version, busy: this.busy, error: this.error, max: MAX_FISH, count: this.fishes.length,
 frozen: this.fishes.length > 0 && this.fishes.every( ( x ) => x.frozen ),
			inspect: f ? { uid: f.uid, name: f.name, sci: f.sci, lenM: f.lenM, view: this.view, motion: f.anim.swim, lamp: f.lamp, swim: f.sp.swim ? f.sp.swim.mode : '' } : null,
		};
	}
	_get( uid ) { return this.fishes.find( ( f ) => f.uid === uid ) || null; }
	// hold a fish where it is (or let it go); uid 'all' for every fish
	freeze( uid, on ) {
		for ( const f of uid === 'all' ? this.fishes : [ this._get( uid ) ] ) {
			if ( ! f || ( ! on && this.focus === f ) ) continue;
			f.frozen = !! on;
			if ( ! on ) { f.timer = 0; f.home.copy( f.pos ); f.anim.swim = f.anim.fins = f.anim.eyes = f.anim.breathe = true; }
		}
		this._changed();
	}
	remove( uid ) {
		const f = this._get( uid );
		if ( ! f ) return;
		if ( this.focus === f ) this.inspect( null );
		this.fishes.splice( this.fishes.indexOf( f ), 1 );
		this.scene.remove( f.holder );
		const fam = f.family;
		for ( const m of f.lod.mats ) this._drop( m );
		if ( f.build.clone ) f.build.dispose();
		if ( -- fam.refs <= 0 ) {
			this.families.delete( fam.key );
			fam.build.group.traverse( ( m ) => { if ( m.isMesh ) for ( const x of materialsOf( m ) ) this._forget( x ); } );
			const shared = sharedBuffersOf( fam.build.group );
			if ( fam.lodGeo ) for ( const level of [ 1, 2 ] ) for ( const g of fam.lodGeo[ level ].values() ) g.dispose();
			try { fam.build.dispose(); } catch ( e ) { console.warn( e ); }
			const mr = this.engine && this.engine.meshRenderer;
			if ( mr && mr.releaseShared ) for ( const b of shared ) mr.releaseShared( b );
		}
		this._changed();
	}
	clear() {
		this._epoch ++;
		for ( const f of this.fishes.slice() ) this.remove( f.uid );
		this.queue.length = 0;
		this._pendingAsync = 0;
		this.busy = null;
		this._changed();
	}
	// bring every free fish back in front of the eye
	gather() {
		const cam = this.camera;
		lookDir( cam, _v );
		const fl = Math.hypot( _v.x, _v.z ) || 1, ax = _v.x / fl, az = _v.z / fl;
		for ( const f of this.fishes ) {
			if ( f.frozen ) continue;
			_d.set( cam.position.x + ax * ( f.radius * 3.2 + 2 ), cam.position.y - 0.3, cam.position.z + az * ( f.radius * 3.2 + 2 ) );
			const c = this.column( _d.x, _d.z, _d.y, f );
			if ( c.hi - c.lo < 0.15 ) continue;
			_d.y = clamp( _d.y, c.lo, c.hi );
			f.home.copy( _d ); f.goal.copy( _d );
			f.mode = 'dart'; f.timer = 4;
		}
	}
	_drop( material ) {
		this._forget( material );
		material.dispose();
	}
	// a material that is gone leaves no pipelines behind in the renderer's cache
	_forget( material ) {
		const mr = this.engine && this.engine.meshRenderer;
		if ( ! mr || ! mr.pipelines ) return;
		const head = material.id + '.';
		for ( const k of mr.pipelines.keys() ) if ( k.startsWith( head ) ) mr.pipelines.delete( k );
	}
	// ---------------------------------------------------------------------------------- a closer look
	get inspecting() { return !! this.focus; }
 // the fish the eye is looking at: the one nearest the middle of the view (nearer fishes first when it is close)
 nearest() {

 const cam = this.camera;
 lookDir( cam, _v );
 let best = null, score = Infinity;
 for ( const f of this.fishes ) {

 _d.subVectors( f.holder.position, cam.position );
 const d = _d.length() || 1e-3, off = Math.acos( clamp( _d.dot( _v ) / d, - 1, 1 ) );
 const s = off * 12 + d / Math.max( f.radius, 0.05 ) * 0.15;
 if ( s < score ) { score = s; best = f; }

 }

 return best ? best.uid : null;

 }

 // Hold a fish and look at it closely (null: back to the diver's eye).
	inspect( uid ) {
		const cam = this.camera, was = this.focus;
		if ( was ) {
			was.setLamp( false );
			was.anim.swim = was.anim.fins = was.anim.eyes = was.anim.breathe = true;
			was.frozen = was.heldBefore;
		}
		const f = uid === null ? null : this._get( uid );
		this.focus = f;
		if ( f ) {
			if ( ! was ) this._saved = { fov: cam.fov, near: cam.near };
			f.heldBefore = f.frozen;
			f.frozen = true;
			this.orbit.pos.copy( cam.position );
			this.setView( 'three', true );
			if ( typeof document !== 'undefined' && document.pointerLockElement && document.exitPointerLock ) document.exitPointerLock();
		} else if ( was && this._saved ) {
			cam.fov = this._saved.fov; cam.near = this._saved.near;
			cam.updateProjectionMatrix();
			this._saved = null;
			if ( this.engine && this.engine.resize ) this.engine.resize();
		}
		this._changed();
	}
	// one of the fishes project's views: side, three, front, portrait, gills, tail, top, below
	setView( name, first = false ) {
		const f = this.focus, v = VIEWS[ name ];
		if ( ! f || ! v ) return;
		this.view = name;
		const o = this.orbit, cam = this.camera;
		// its direction is in the fish's frame; the camera orbits in the world's
		_d.set( v[ 0 ][ 0 ], v[ 0 ][ 1 ], v[ 0 ][ 2 ] ).normalize().applyQuaternion( f.holder.quaternion );
		o.thT = Math.atan2( _d.x, _d.z );
		o.polT = Math.acos( clamp( _d.y, - 1, 1 ) );
		const aspect = cam.aspect || 1.6;
		o.distT = f.radius / Math.tan( VIEW_FOV * Math.PI / 360 ) * v[ 1 ] * 1.06 / Math.min( 1, aspect * 0.92 );
		o.along = v[ 2 ];
 o.th = o.thT - wrapPi( o.thT - o.th ); // turn the short way round
		if ( first ) {
			// from where the diver's eye is now
			_v.subVectors( cam.position, f.holder.position );
			const d = _v.length() || 1;
			o.dist = d; o.th = Math.atan2( _v.x, _v.z ); o.pol = Math.acos( clamp( _v.y / d, - 1, 1 ) );
			o.th = o.thT - wrapPi( o.thT - o.th );
			o.aim.copy( f.holder.position );
		}
		this._changed();
	}
	// drag: turn the camera round the fish (pixels);  dolly: closer ( k < 1 ) or farther
	orbitBy( dx, dy ) {
		const o = this.orbit, h = ( typeof window !== 'undefined' && window.innerHeight ) || 800;
		o.thT -= dx * TAU / h;
		o.polT = clamp( o.polT - dy * TAU / h, 0.03, Math.PI - 0.03 );
	}
	dolly( k ) {
		const f = this.focus;
		if ( f ) this.orbit.distT = clamp( this.orbit.distT * k, f.radius * 0.13, f.radius * 13 );
	}
	// swimming, fins, eyes and breathing, on or off together (a still specimen)
	setMotion( on ) {
		const f = this.focus;
		if ( ! f ) return;
		f.anim.swim = f.anim.fins = f.anim.eyes = f.anim.breathe = !! on;
		this._changed();
	}
	setLamp( on ) {
		if ( this.focus ) this.focus.setLamp( !! on );
		this._changed();
	}
	// a feeding strike, now
	strike() {
		if ( this.focus ) this.focus.strikeT = 0;
	}
	// The inspection camera, in place of the diver's eye: orbits the held fish, stays under the waves and off the bed.
	driveCamera( dt, camera ) {
		const f = this.focus, o = this.orbit;
		if ( ! f ) return;
