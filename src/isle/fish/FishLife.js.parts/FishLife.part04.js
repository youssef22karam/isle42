		const k = damp( 9, dt );
		o.th += ( o.thT - o.th ) * k;
		o.pol += ( o.polT - o.pol ) * k;
		o.dist += ( o.distT - o.dist ) * damp( 7, dt );
		// what it looks at: the middle, or along the body toward the snout / the tail
		_d.set( f.half.x * o.along, 0, 0 ).applyQuaternion( f.holder.quaternion ).add( f.holder.position );
		o.aim.lerp( _d, damp( 10, dt ) );
		const sp = Math.sin( o.pol );
		_v.set( o.aim.x + sp * Math.sin( o.th ) * o.dist, o.aim.y + Math.cos( o.pol ) * o.dist, o.aim.z + sp * Math.cos( o.th ) * o.dist );
		const s = this.water.surfaceAt( _v.x, _v.z, _S ), near = clamp( o.dist * 0.08, 0.004, 0.1 );
		let floor = s.level - s.depth;
		if ( this.marine && this.marine.floorHeightAt ) { const h = this.marine.floorHeightAt( _v.x, _v.z, _v.y + 0.5 ); if ( Number.isFinite( h ) && h > floor ) floor = h; }
		_v.y = Math.max( Math.min( _v.y, s.height - 0.14 - near * 2 ), Math.min( floor + 0.12, s.height - 0.2 ) );
		o.pos.copy( _v );
		camera.position.copy( o.pos );
		camera.lookAt( o.aim.x, o.aim.y, o.aim.z );
		if ( camera.fov !== VIEW_FOV || Math.abs( camera.near - near ) > near * 0.2 ) {
			camera.fov = VIEW_FOV; camera.near = near;
			camera.updateProjectionMatrix();
		}
	}
}
