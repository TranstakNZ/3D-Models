/**
 * Transtak 3D viewers: shared environment.
 * Ground (grass paddock or studio floor), sky, lighting, shadows and the 3/4 camera start,
 * so every Transtak viewer (tippers, bin trailers, ...) looks the same.
 *
 * Usage (any viewer, after creating renderer, scene, camera and controls):
 *   import { createEnvironment } from '<path to>/shared/environment.js';
 *   const env = createEnvironment(THREE, { renderer, scene, camera, controls });
 *   // once the model is in the scene, at rest:
 *   env.fit(model);              // ground, shadows and camera start scale to the model's size
 *                                // (env.fit(model, { front: -1 }) when the drawbar points along -x)
 *   env.bakeShadow(model);       // soft ground shadow (light mode)
 *   env.startCamera();           // put the camera at the 3/4 start view
 *
 * THREE is passed in, so this file works with three.js from a CDN or bundled into a viewer.
 * ?hq in the page address turns on real-time shadows (light mode otherwise).
 */
export function createEnvironment( THREE, opts = {} ) {

	const R = opts.renderer, scene = opts.scene, camera = opts.camera, controls = opts.controls;
	const lite = opts.lite ?? ! new URLSearchParams( location.search ).has( 'hq' );
	const dark = opts.dark || ( () => false );
	const Sky = makeSky( THREE ), RoomEnvironment = makeRoomEnvironment( THREE );

	// renderer look
	R.toneMapping = THREE.NeutralToneMapping; R.toneMappingExposure = 1.0;
	R.shadowMap.enabled = ! lite; R.shadowMap.type = THREE.PCFSoftShadowMap;

	// sun placed to match a clear late-morning sky
	const sunDir = new THREE.Vector3().setFromSphericalCoords( 1, THREE.MathUtils.degToRad( 38 ), THREE.MathUtils.degToRad( 55 ) );
	const sun = new THREE.DirectionalLight( 0xfff3e0, 3.0 ); sun.position.copy( sunDir ).multiplyScalar( 14 ).add( new THREE.Vector3( 1, 0, 0 ) ); sun.castShadow = true;
	sun.shadow.mapSize.set( 2048, 2048 ); Object.assign( sun.shadow.camera, { left: - 6, right: 6, top: 6, bottom: - 6, near: 2, far: 32 } ); sun.shadow.bias = - 0.0003; sun.shadow.normalBias = 0.02;
	sun.target.position.set( 1, 0, 0 ); scene.add( sun, sun.target );
	const hemi = new THREE.HemisphereLight( 0xcfe3ff, 0x6f8a3a, 0.55 ); scene.add( hemi );

	const pm = new THREE.PMREMGenerator( R );
	const studioEnv = pm.fromScene( new RoomEnvironment(), 0.03 ).texture;
	// sky dome + environment from the same sky so paint and aluminium reflect it
	const sky = new Sky(); sky.scale.setScalar( 2000 );
	const su = sky.material.uniforms; su.turbidity.value = 2.2; su.rayleigh.value = 1.1; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8; su.sunPosition.value.copy( sunDir );
	const envScene = new THREE.Scene(); const sky2 = sky.clone(); sky2.material = sky.material; envScene.add( sky2 );
	const g2 = new THREE.Mesh( new THREE.CircleGeometry( 900, 32 ), new THREE.MeshBasicMaterial( { color: 0x5d7a2c } ) ); g2.rotation.x = - Math.PI / 2; g2.position.y = - 1; envScene.add( g2 );
	const skyEnv = pm.fromScene( envScene, 0.02 ).texture;

	// paddock: grass ground disc (texture in shared/grass.jpg) and hills on the horizon
	const paddock = new THREE.Group(); scene.add( paddock ); paddock.add( sky );
	const grass = new THREE.TextureLoader().load( opts.grassUrl || new URL( 'grass.jpg', import.meta.url ).href, () => opts.onChange && opts.onChange() );
	grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.repeat.set( 700, 700 ); grass.colorSpace = THREE.SRGBColorSpace; grass.anisotropy = lite ? 4 : 8;
	const ground = new THREE.Mesh( new THREE.CircleGeometry( 1200, 64 ), new THREE.MeshStandardMaterial( { map: grass, roughness: 1, color: 0xffffff } ) );
	ground.rotation.x = - Math.PI / 2; ground.position.y = - 0.01; ground.receiveShadow = true; const turf = new THREE.Group(); paddock.add( turf ); turf.add( ground );
	// two hazy ridgelines on the horizon
	[ [ 950, 0x9db2c8, 85, 0 ], [ 640, 0x87a294, 38, 2.1 ] ].forEach( ( [ r, col, hmax, ph ] ) => {

		const seg = 256, pos = [], idx = [];
		for ( let i = 0; i <= seg; i ++ ) {

			const a = i / seg * Math.PI * 2, h = hmax * ( 0.35 + 0.35 * Math.sin( a * 3 + ph ) + 0.2 * Math.sin( a * 7.3 + ph * 2 ) + 0.1 * Math.sin( a * 17 + ph ) );
			pos.push( Math.cos( a ) * r, - 5, Math.sin( a ) * r, Math.cos( a ) * r, Math.max( 4, h ), Math.sin( a ) * r );
			if ( i < seg ) {

				const k = i * 2; idx.push( k, k + 1, k + 2, k + 1, k + 3, k + 2 );

			}

		}

		const g = new THREE.BufferGeometry(); g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) ); g.setIndex( idx );
		paddock.add( new THREE.Mesh( g, new THREE.MeshBasicMaterial( { color: col, side: THREE.DoubleSide, fog: false } ) ) );

	} );

	// studio: plain floor that matches the background, with a shadow catcher
	const studio = new THREE.Group(); scene.add( studio );
	const floorMat = new THREE.MeshBasicMaterial( { color: 0xe9ecf2 } );
	const floor = new THREE.Mesh( new THREE.CircleGeometry( 60, 96 ), floorMat ); floor.rotation.x = - Math.PI / 2; studio.add( floor );
	const shadowCatcher = new THREE.Mesh( new THREE.CircleGeometry( 20, 64 ), new THREE.ShadowMaterial( { opacity: 0.28 } ) ); shadowCatcher.rotation.x = - Math.PI / 2; shadowCatcher.receiveShadow = true; studio.add( shadowCatcher );

	// soft ground shadow baked once per model from a top-down silhouette (replaces real-time shadows in light mode)
	const bakeMat = new THREE.MeshBasicMaterial( { color: 0x000000 } );
	const bakedShadow = new THREE.Mesh( new THREE.PlaneGeometry( 1, 1 ), new THREE.MeshBasicMaterial( { color: 0x10141f, transparent: true, depthWrite: false, opacity: 0.62 } ) );
	bakedShadow.rotation.x = - Math.PI / 2; bakedShadow.renderOrder = 1; bakedShadow.visible = false; scene.add( bakedShadow );

	// size and position of the current model (set by fit)
	const centre = new THREE.Vector3( 1.1, 0.75, 0 );
	const fitPts = []; let hasBox = false;
	let scale = 1, groundY = 0, front = opts.front === - 1 ? - 1 : 1;   // front: +1 = drawbar toward +x (tippers), -1 = toward -x
	setGround( - 0.75 );

	function setGround( y ) {

		groundY = y;
		turf.position.set( centre.x - 1.1 * front, y, 0 ); floor.position.y = y - 0.002; shadowCatcher.position.y = y;

	}

	/** Scale ground, shadows and camera start to a model (call with the model in the scene, at rest).
	 *  groundY: tyre contact height if known (default: the model's lowest point).
	 *  front: -1 if the drawbar points along -x (default +1, as the tippers).
	 *  visibleOnly: size the model from its visible parts only. */
	function fit( object, o = {} ) {

		if ( o.front !== undefined ) front = o.front === - 1 ? - 1 : 1;
		object.updateMatrixWorld( true );
		const box = new THREE.Box3().setFromObject( object ), size = box.getSize( new THREE.Vector3() );
		hasBox = true;
		// a sample of the visible surface: the model's real outline, for framing the start view
		fitPts.length = 0; const shown = o => { for ( ; o; o = o.parent ) if ( ! o.visible ) return false; return true; };
		const meshes = []; let nv = 0;
		object.traverse( m => { if ( m.isMesh && m.geometry && m.geometry.attributes.position && shown( m ) ) { meshes.push( m ); nv += m.geometry.attributes.position.count; } } );
		const step = Math.max( 1, Math.ceil( nv / 30000 ) );
		for ( const m of meshes ) {

			const a = m.geometry.attributes.position;
			for ( let k = 0; k < a.count; k += step ) fitPts.push( new THREE.Vector3().fromBufferAttribute( a, k ).applyMatrix4( m.matrixWorld ) );

		}

		if ( o.visibleOnly && fitPts.length ) { box.setFromPoints( fitPts ); box.getSize( size ); }   // leave hidden parts (stowed, switched off) out
		const length = Math.max( size.x, size.z );
		scale = length / 5.6;                                   // 1.0 = 8 t tip trailer
		centre.set( ( box.min.x + box.max.x ) / 2 - 0.43 * scale * front, box.max.y - ( 0.422 + 0.045 * ( scale - 1 ) ), ( box.min.z + box.max.z ) / 2 );   // aim just below the top, set back from the middle
		setGround( o.groundY ?? box.min.y );
		Object.assign( sun.shadow.camera, { left: - 6 * scale, right: 6 * scale, top: 6 * scale, bottom: - 6 * scale } ); sun.shadow.camera.updateProjectionMatrix();
		sun.target.position.set( centre.x, centre.y - 0.75, centre.z ); sun.position.copy( sunDir ).multiplyScalar( 14 * scale ).add( sun.target.position );
		return { centre, scale, groundY };

	}

	/** hide: extra scene objects to leave out of the shadow (glows, light pools, ...) */
	function bakeShadow( object, o = {} ) {

		if ( ! lite || ! object ) return;
		const box = new THREE.Box3().setFromObject( object ), pad = 0.7, w = box.max.x - box.min.x + 2 * pad, d = box.max.z - box.min.z + 2 * pad, N2 = 256;
		const oc = new THREE.OrthographicCamera( - w / 2, w / 2, d / 2, - d / 2, 0.01, 20 ); oc.position.set( ( box.min.x + box.max.x ) / 2, box.max.y + 5, ( box.min.z + box.max.z ) / 2 ); oc.up.set( 0, 0, - 1 ); oc.lookAt( oc.position.x, groundY, oc.position.z );
		const rtS = new THREE.WebGLRenderTarget( N2, N2 ); const keep = { bg: scene.background, fog: scene.fog, env: scene.environment };
		const hide = [ paddock, studio, bakedShadow, ...( o.hide || [] ) ].map( o => [ o, o.visible ] ); hide.forEach( ( [ o ] ) => o.visible = false );
		scene.background = new THREE.Color( 0xffffff ); scene.fog = null; scene.overrideMaterial = bakeMat;
		R.setRenderTarget( rtS ); R.render( scene, oc ); R.setRenderTarget( null );
		scene.overrideMaterial = null; Object.assign( scene, { background: keep.bg, fog: keep.fog, environment: keep.env } ); hide.forEach( ( [ o, v ] ) => o.visible = v );
		const px = new Uint8Array( N2 * N2 * 4 ); R.readRenderTargetPixels( rtS, 0, 0, N2, N2, px ); rtS.dispose();
		const a = new Float32Array( N2 * N2 ); for ( let i = 0; i < a.length; i ++ ) a[ i ] = px[ i * 4 ] < 128 ? 1 : 0;
		const blur = ( src, r ) => {

			let o = src;
			for ( let pass = 0; pass < 3; pass ++ ) {

				const t = new Float32Array( o.length ), u = new Float32Array( o.length );
				for ( let y = 0; y < N2; y ++ ) {

					let s = 0; for ( let x = - r; x <= r; x ++ ) s += o[ y * N2 + Math.min( N2 - 1, Math.max( 0, x ) ) ];
					for ( let x = 0; x < N2; x ++ ) {

						t[ y * N2 + x ] = s / ( 2 * r + 1 ); s += o[ y * N2 + Math.min( N2 - 1, x + r + 1 ) ] - o[ y * N2 + Math.max( 0, x - r ) ];

					}

				}

				for ( let x = 0; x < N2; x ++ ) {

					let s = 0; for ( let y = - r; y <= r; y ++ ) s += t[ Math.min( N2 - 1, Math.max( 0, y ) ) * N2 + x ];
					for ( let y = 0; y < N2; y ++ ) {

						u[ y * N2 + x ] = s / ( 2 * r + 1 ); s += t[ Math.min( N2 - 1, y + r + 1 ) * N2 + x ] - t[ Math.max( 0, y - r ) * N2 + x ];

					}

				}

				o = u;

			}

			return o;

		};

		const near = blur( a, 2 ), far = blur( a, 9 ), out = new Uint8Array( N2 * N2 * 4 );
		for ( let i = 0; i < a.length; i ++ ) out[ i * 4 + 3 ] = Math.min( 255, 255 * ( 0.55 * near[ i ] + 0.6 * far[ i ] ) );
		const tex = new THREE.DataTexture( out, N2, N2 ); tex.needsUpdate = true; tex.flipY = false;
		const mt = bakedShadow.material; if ( mt.map ) mt.map.dispose(); mt.map = tex; mt.needsUpdate = true;
		bakedShadow.scale.set( w, d, 1 ); bakedShadow.position.set( oc.position.x, groundY + 0.003, oc.position.z ); bakedShadow.visible = true;

	}

	// paddock (sky, grass, hills) or studio (plain floor that follows light/dark theme)
	let mode = opts.mode || 'paddock';
	function apply() {

		const pad = mode === 'paddock'; paddock.visible = pad; studio.visible = ! pad;
		bakedShadow.material.opacity = pad ? 0.62 : 0.4;
		if ( pad ) {

			scene.background = null; scene.environment = skyEnv; scene.environmentIntensity = 0.8; scene.fog = new THREE.Fog( 0xcfe2f0, 60, 700 ); hemi.intensity = 0.55; sun.intensity = 3.0;

		} else {

			const c = new THREE.Color( dark() ? 0x0d1330 : 0xe9ecf2 ); scene.background = c; floorMat.color.copy( c ); scene.environment = studioEnv; scene.environmentIntensity = 0.9; scene.fog = null; hemi.intensity = 0.35; sun.intensity = 2.4;

		}

	}

	apply();

	// 3/4 front view, scaled to the model; widened for narrow screens and for a view offset (panel under the canvas)
	const HERO = [ 6.5, 0.8, 7.3 ];
	const SPAN_DESK = 1.0, SPAN_PHONE = 1.47;   // how much of the frame width an 8 t fills at the start (set from the tippers)
	function cameraStart() {

		const fit = Math.max( 1, ( camera.aspect < 1 ? 1.15 : 1.6 ) / Math.min( 1.6, camera.aspect ) ) * ( camera.view ? camera.view.fullHeight / camera.view.height : 1 ) ** 0.85;
		const dir = new THREE.Vector3( HERO[ 0 ] * front, HERO[ 1 ], HERO[ 2 ] ).multiplyScalar( scale * fit );
		// long models (drawbar far out front): step back until the whole model sits inside the frame sideways
		if ( hasBox ) {

			const c = camera.clone(), p = new THREE.Vector3(), base = dir.length();
			for ( let i = 0; i < 4; i ++ ) {

				c.position.copy( dir ).add( centre ); c.lookAt( centre ); c.updateMatrixWorld( true );
				let lo = 1e9, hi = - 1e9;
				for ( const q of fitPts ) { const x = p.copy( q ).project( c ).x; if ( x < lo ) lo = x; if ( x > hi ) hi = x; }
				const m = Math.max( - lo, hi ), span = hi - lo, want = camera.aspect < 1 ? SPAN_PHONE : SPAN_DESK;
				if ( m > 0.97 ) dir.multiplyScalar( 1 + ( m - 0.97 ) * 0.9 );
				// a slim model left small in the frame comes closer (up to 30 %), so it reads as big as an 8 t
				else if ( span < want * 0.95 && dir.length() > base * 0.71 ) dir.multiplyScalar( Math.max( base * 0.7 / dir.length(), span / want, m / 0.95 ) );
				else break;

			}

		}

		if ( controls && controls.maxDistance < dir.length() * 1.15 ) controls.maxDistance = dir.length() * 1.15;   // zoom-out limit must allow the start view
		return { position: dir.add( centre ), target: centre.clone() };

	}

	function startCamera() {

		const s = cameraStart(); camera.position.copy( s.position ); camera.lookAt( s.target );
		if ( controls ) { controls.target.copy( s.target ); controls.update(); }
		return s;

	}

	return {
		lite, sun, hemi, sky, paddock, studio, ground, floor, bakedShadow, centre,
		get scale() { return scale; }, get groundY() { return groundY; }, get mode() { return mode; },
		setMode( m ) { mode = m === 'studio' ? 'studio' : 'paddock'; apply(); }, refresh: apply,
		fit, setGround, bakeShadow, cameraStart, startCamera
	};

}

// ---- three.js add-ons, included here so this file only needs THREE passed in (three.js r170, MIT licence) ----
function makeSky( THREE ) {

	const { BackSide, BoxGeometry, Mesh, ShaderMaterial, UniformsUtils, Vector3 } = THREE;
/**
 * Based on "A Practical Analytic Model for Daylight"
 * aka The Preetham Model, the de facto standard analytic skydome model
 * https://www.researchgate.net/publication/220720443_A_Practical_Analytic_Model_for_Daylight
 *
 * First implemented by Simon Wallner
 * http://simonwallner.at/project/atmospheric-scattering/
 *
 * Improved by Martin Upitis
 * http://blenderartists.org/forum/showthread.php?245954-preethams-sky-impementation-HDR
 *
 * Three.js integration by zz85 http://twitter.com/blurspline
*/

class Sky extends Mesh {

	constructor() {

		const shader = Sky.SkyShader;

		const material = new ShaderMaterial( {
			name: shader.name,
			uniforms: UniformsUtils.clone( shader.uniforms ),
			vertexShader: shader.vertexShader,
			fragmentShader: shader.fragmentShader,
			side: BackSide,
			depthWrite: false
		} );

		super( new BoxGeometry( 1, 1, 1 ), material );

		this.isSky = true;

	}

}

Sky.SkyShader = {

	name: 'SkyShader',

	uniforms: {
		'turbidity': { value: 2 },
		'rayleigh': { value: 1 },
		'mieCoefficient': { value: 0.005 },
		'mieDirectionalG': { value: 0.8 },
		'sunPosition': { value: new Vector3() },
		'up': { value: new Vector3( 0, 1, 0 ) }
	},

	vertexShader: /* glsl */`
		uniform vec3 sunPosition;
		uniform float rayleigh;
		uniform float turbidity;
		uniform float mieCoefficient;
		uniform vec3 up;

		varying vec3 vWorldPosition;
		varying vec3 vSunDirection;
		varying float vSunfade;
		varying vec3 vBetaR;
		varying vec3 vBetaM;
		varying float vSunE;

		// constants for atmospheric scattering
		const float e = 2.71828182845904523536028747135266249775724709369995957;
		const float pi = 3.141592653589793238462643383279502884197169;

		// wavelength of used primaries, according to preetham
		const vec3 lambda = vec3( 680E-9, 550E-9, 450E-9 );
		// this pre-calcuation replaces older TotalRayleigh(vec3 lambda) function:
		// (8.0 * pow(pi, 3.0) * pow(pow(n, 2.0) - 1.0, 2.0) * (6.0 + 3.0 * pn)) / (3.0 * N * pow(lambda, vec3(4.0)) * (6.0 - 7.0 * pn))
		const vec3 totalRayleigh = vec3( 5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5 );

		// mie stuff
		// K coefficient for the primaries
		const float v = 4.0;
		const vec3 K = vec3( 0.686, 0.678, 0.666 );
		// MieConst = pi * pow( ( 2.0 * pi ) / lambda, vec3( v - 2.0 ) ) * K
		const vec3 MieConst = vec3( 1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14 );

		// earth shadow hack
		// cutoffAngle = pi / 1.95;
		const float cutoffAngle = 1.6110731556870734;
		const float steepness = 1.5;
		const float EE = 1000.0;

		float sunIntensity( float zenithAngleCos ) {
			zenithAngleCos = clamp( zenithAngleCos, -1.0, 1.0 );
			return EE * max( 0.0, 1.0 - pow( e, -( ( cutoffAngle - acos( zenithAngleCos ) ) / steepness ) ) );
		}

		vec3 totalMie( float T ) {
			float c = ( 0.2 * T ) * 10E-18;
			return 0.434 * c * MieConst;
		}

		void main() {

			vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
			vWorldPosition = worldPosition.xyz;

			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			gl_Position.z = gl_Position.w; // set z to camera.far

			vSunDirection = normalize( sunPosition );

			vSunE = sunIntensity( dot( vSunDirection, up ) );

			vSunfade = 1.0 - clamp( 1.0 - exp( ( sunPosition.y / 450000.0 ) ), 0.0, 1.0 );

			float rayleighCoefficient = rayleigh - ( 1.0 * ( 1.0 - vSunfade ) );

			// extinction (absorbtion + out scattering)
			// rayleigh coefficients
			vBetaR = totalRayleigh * rayleighCoefficient;

			// mie coefficients
			vBetaM = totalMie( turbidity ) * mieCoefficient;

		}`,

	fragmentShader: /* glsl */`
		varying vec3 vWorldPosition;
		varying vec3 vSunDirection;
		varying float vSunfade;
		varying vec3 vBetaR;
		varying vec3 vBetaM;
		varying float vSunE;

		uniform float mieDirectionalG;
		uniform vec3 up;

		// constants for atmospheric scattering
		const float pi = 3.141592653589793238462643383279502884197169;

		const float n = 1.0003; // refractive index of air
		const float N = 2.545E25; // number of molecules per unit volume for air at 288.15K and 1013mb (sea level -45 celsius)

		// optical length at zenith for molecules
		const float rayleighZenithLength = 8.4E3;
		const float mieZenithLength = 1.25E3;
		// 66 arc seconds -> degrees, and the cosine of that
		const float sunAngularDiameterCos = 0.999956676946448443553574619906976478926848692873900859324;

		// 3.0 / ( 16.0 * pi )
		const float THREE_OVER_SIXTEENPI = 0.05968310365946075;
		// 1.0 / ( 4.0 * pi )
		const float ONE_OVER_FOURPI = 0.07957747154594767;

		float rayleighPhase( float cosTheta ) {
			return THREE_OVER_SIXTEENPI * ( 1.0 + pow( cosTheta, 2.0 ) );
		}

		float hgPhase( float cosTheta, float g ) {
			float g2 = pow( g, 2.0 );
			float inverse = 1.0 / pow( 1.0 - 2.0 * g * cosTheta + g2, 1.5 );
			return ONE_OVER_FOURPI * ( ( 1.0 - g2 ) * inverse );
		}

		void main() {

			vec3 direction = normalize( vWorldPosition - cameraPosition );

			// optical length
			// cutoff angle at 90 to avoid singularity in next formula.
			float zenithAngle = acos( max( 0.0, dot( up, direction ) ) );
			float inverse = 1.0 / ( cos( zenithAngle ) + 0.15 * pow( 93.885 - ( ( zenithAngle * 180.0 ) / pi ), -1.253 ) );
			float sR = rayleighZenithLength * inverse;
			float sM = mieZenithLength * inverse;

			// combined extinction factor
			vec3 Fex = exp( -( vBetaR * sR + vBetaM * sM ) );

			// in scattering
			float cosTheta = dot( direction, vSunDirection );

			float rPhase = rayleighPhase( cosTheta * 0.5 + 0.5 );
			vec3 betaRTheta = vBetaR * rPhase;

			float mPhase = hgPhase( cosTheta, mieDirectionalG );
			vec3 betaMTheta = vBetaM * mPhase;

			vec3 Lin = pow( vSunE * ( ( betaRTheta + betaMTheta ) / ( vBetaR + vBetaM ) ) * ( 1.0 - Fex ), vec3( 1.5 ) );
			Lin *= mix( vec3( 1.0 ), pow( vSunE * ( ( betaRTheta + betaMTheta ) / ( vBetaR + vBetaM ) ) * Fex, vec3( 1.0 / 2.0 ) ), clamp( pow( 1.0 - dot( up, vSunDirection ), 5.0 ), 0.0, 1.0 ) );

			// nightsky
			float theta = acos( direction.y ); // elevation --> y-axis, [-pi/2, pi/2]
			float phi = atan( direction.z, direction.x ); // azimuth --> x-axis [-pi/2, pi/2]
			vec2 uv = vec2( phi, theta ) / vec2( 2.0 * pi, pi ) + vec2( 0.5, 0.0 );
			vec3 L0 = vec3( 0.1 ) * Fex;

			// composition + solar disc
			float sundisk = smoothstep( sunAngularDiameterCos, sunAngularDiameterCos + 0.00002, cosTheta );
			L0 += ( vSunE * 19000.0 * Fex ) * sundisk;

			vec3 texColor = ( Lin + L0 ) * 0.04 + vec3( 0.0, 0.0003, 0.00075 );

			vec3 retColor = pow( texColor, vec3( 1.0 / ( 1.2 + ( 1.2 * vSunfade ) ) ) );

			gl_FragColor = vec4( retColor, 1.0 );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>

		}`

};


	return Sky;

}
function makeRoomEnvironment( THREE ) {

	const { BackSide, BoxGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PointLight, Scene } = THREE;
/**
 * https://github.com/google/model-viewer/blob/master/packages/model-viewer/src/three-components/EnvironmentScene.ts
 */



class RoomEnvironment extends Scene {

	constructor() {

		super();

		const geometry = new BoxGeometry();
		geometry.deleteAttribute( 'uv' );

		const roomMaterial = new MeshStandardMaterial( { side: BackSide } );
		const boxMaterial = new MeshStandardMaterial();

		const mainLight = new PointLight( 0xffffff, 900, 28, 2 );
		mainLight.position.set( 0.418, 16.199, 0.300 );
		this.add( mainLight );

		const room = new Mesh( geometry, roomMaterial );
		room.position.set( - 0.757, 13.219, 0.717 );
		room.scale.set( 31.713, 28.305, 28.591 );
		this.add( room );

		const box1 = new Mesh( geometry, boxMaterial );
		box1.position.set( - 10.906, 2.009, 1.846 );
		box1.rotation.set( 0, - 0.195, 0 );
		box1.scale.set( 2.328, 7.905, 4.651 );
		this.add( box1 );

		const box2 = new Mesh( geometry, boxMaterial );
		box2.position.set( - 5.607, - 0.754, - 0.758 );
		box2.rotation.set( 0, 0.994, 0 );
		box2.scale.set( 1.970, 1.534, 3.955 );
		this.add( box2 );

		const box3 = new Mesh( geometry, boxMaterial );
		box3.position.set( 6.167, 0.857, 7.803 );
		box3.rotation.set( 0, 0.561, 0 );
		box3.scale.set( 3.927, 6.285, 3.687 );
		this.add( box3 );

		const box4 = new Mesh( geometry, boxMaterial );
		box4.position.set( - 2.017, 0.018, 6.124 );
		box4.rotation.set( 0, 0.333, 0 );
		box4.scale.set( 2.002, 4.566, 2.064 );
		this.add( box4 );

		const box5 = new Mesh( geometry, boxMaterial );
		box5.position.set( 2.291, - 0.756, - 2.621 );
		box5.rotation.set( 0, - 0.286, 0 );
		box5.scale.set( 1.546, 1.552, 1.496 );
		this.add( box5 );

		const box6 = new Mesh( geometry, boxMaterial );
		box6.position.set( - 2.193, - 0.369, - 5.547 );
		box6.rotation.set( 0, 0.516, 0 );
		box6.scale.set( 3.875, 3.487, 2.986 );
		this.add( box6 );


		// -x right
		const light1 = new Mesh( geometry, createAreaLightMaterial( 50 ) );
		light1.position.set( - 16.116, 14.37, 8.208 );
		light1.scale.set( 0.1, 2.428, 2.739 );
		this.add( light1 );

		// -x left
		const light2 = new Mesh( geometry, createAreaLightMaterial( 50 ) );
		light2.position.set( - 16.109, 18.021, - 8.207 );
		light2.scale.set( 0.1, 2.425, 2.751 );
		this.add( light2 );

		// +x
		const light3 = new Mesh( geometry, createAreaLightMaterial( 17 ) );
		light3.position.set( 14.904, 12.198, - 1.832 );
		light3.scale.set( 0.15, 4.265, 6.331 );
		this.add( light3 );

		// +z
		const light4 = new Mesh( geometry, createAreaLightMaterial( 43 ) );
		light4.position.set( - 0.462, 8.89, 14.520 );
		light4.scale.set( 4.38, 5.441, 0.088 );
		this.add( light4 );

		// -z
		const light5 = new Mesh( geometry, createAreaLightMaterial( 20 ) );
		light5.position.set( 3.235, 11.486, - 12.541 );
		light5.scale.set( 2.5, 2.0, 0.1 );
		this.add( light5 );

		// +y
		const light6 = new Mesh( geometry, createAreaLightMaterial( 100 ) );
		light6.position.set( 0.0, 20.0, 0.0 );
		light6.scale.set( 1.0, 0.1, 1.0 );
		this.add( light6 );

	}

	dispose() {

		const resources = new Set();

		this.traverse( ( object ) => {

			if ( object.isMesh ) {

				resources.add( object.geometry );
				resources.add( object.material );

			}

		} );

		for ( const resource of resources ) {

			resource.dispose();

		}

	}

}

function createAreaLightMaterial( intensity ) {

	const material = new MeshBasicMaterial();
	material.color.setScalar( intensity );
	return material;

}


	return RoomEnvironment;

}
