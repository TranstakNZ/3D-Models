/**
 * Transtak 3D viewers: shared poster and loading screen.
 * The page shows a still picture with "Tap to view in 3D". Nothing heavy loads until the tap.
 * After the tap the picture stays up with "Loading 3D model… 42%" until the viewer says it is ready.
 *
 * Page markup (styles in shared/ui.css):
 *   <div class="tt-poster" id="poster"><img src="poster.webp" alt="..."></div>
 * or, for a scene picture with the features labelled (a phone-shaped one for narrow screens):
 *   <div class="tt-poster photo" id="poster"><picture><source media="(max-width:600px)" srcset="poster-tall.webp">
 *     <img src="poster-wide.webp" alt="..."></picture></div>
 *
 * Use:
 *   import { createPoster } from '../../shared/ui.js';
 *   createPoster(async ui => {        // runs on the tap (or at once with ?autoload in the address)
 *     ... load, calling ui.progress(loaded / total) as it goes ...
 *     ui.ready();                      // fade the poster out
 *   });
 * If the function throws, the poster says the model could not load.
 */
const CUBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/></svg>';

export function createPoster( boot, opts = {} ) {

	const el = typeof opts.el === 'string' ? document.querySelector( opts.el ) : opts.el || document.getElementById( 'poster' );
	const go = document.createElement( 'button' ); go.type = 'button'; go.className = 'tt-go'; go.innerHTML = CUBE + ( opts.label || 'Tap to view in 3D' );
	const msg = document.createElement( 'div' ); msg.className = 'tt-msg'; msg.setAttribute( 'role', 'status' ); msg.hidden = true;
	const txt = document.createElement( 'span' ), bar = document.createElement( 'i' ); msg.append( txt, bar );
	el.append( go, msg );

	const img = el.querySelector( 'img' );
	// a scene picture (class "photo"): fill the edges with a soft blur of the same picture, so it suits any frame shape
	if ( el.classList.contains( 'photo' ) && img ) {

		const fill = document.createElement( 'div' ); fill.className = 'tt-fill'; el.prepend( fill );
		const set = () => {

			try {

				// a small copy of the picture with the title area (top left) painted over with the plain sky beside it
				const c = document.createElement( 'canvas' ); c.width = 64; c.height = 32; const x = c.getContext( '2d' );
				x.drawImage( img, 0, 0, 64, 32 );
				for ( let y = 0; y < 6; y ++ ) { const d = x.getImageData( 63, y, 1, 1 ).data; x.fillStyle = `rgb(${d[ 0 ]},${d[ 1 ]},${d[ 2 ]})`; x.fillRect( 0, y, 40, 1 ); }
				fill.style.backgroundImage = `url(${c.toDataURL()})`;

			} catch ( e ) { fill.style.backgroundImage = `url("${img.currentSrc || img.src}")`; }

		};
		img.complete && img.naturalWidth ? set() : img.addEventListener( 'load', set );

	}

	// a studio picture: match the poster background to the picture's corner so its edges don't show
	const edge = () => { try {

		const c = document.createElement( 'canvas' ); c.width = c.height = 1; const x = c.getContext( '2d' );
		x.drawImage( img, 0, 0, 1, 1, 0, 0, 1, 1 ); const d = x.getImageData( 0, 0, 1, 1 ).data; el.style.background = `rgb(${d[ 0 ]},${d[ 1 ]},${d[ 2 ]})`;

	} catch ( e ) { /* cross-origin picture: keep the default */ } };
	if ( img && ! el.classList.contains( 'photo' ) ) img.complete && img.naturalWidth ? edge() : img.addEventListener( 'load', edge, { once: true } );

	let started = false, done = false;
	const ui = {
		progress( f ) {

			if ( done ) return;
			const p = Math.max( 0, Math.min( 1, f ) );
			txt.textContent = `Loading 3D model… ${Math.round( p * 100 )}%`; bar.style.width = `calc((100% - 44px) * ${p})`;

		},
		status( t ) { if ( ! done ) { txt.textContent = t; } },
		ready() {

			if ( done ) return; done = true;
			el.classList.add( 'gone' ); setTimeout( () => { el.hidden = true; }, 480 );

		},
		fail() {

			done = true; el.classList.remove( 'loading' ); bar.style.width = '0';
			txt.textContent = 'Could not load the 3D model. Please refresh to try again.';

		}
	};

	function start() {

		if ( started ) return; started = true;
		go.hidden = true; msg.hidden = false; el.classList.add( 'loading' ); txt.textContent = 'Loading 3D model…';
		Promise.resolve().then( () => boot( ui ) ).catch( e => { console.error( e ); ui.fail(); } );

	}

	el.addEventListener( 'click', start );
	if ( /[?&]autoload\b/.test( location.search ) ) start();
	return ui;

}

/** fetch() with download progress (for viewers that fetch the model themselves). */
export async function fetchWithProgress( url, onProgress ) {

	const r = await fetch( url ); if ( ! r.ok ) throw new Error( `${url}: ${r.status}` );
	const total = + r.headers.get( 'content-length' ) || 0;
	if ( ! r.body || ! total || r.headers.get( 'content-encoding' ) ) return r.arrayBuffer();
	const rd = r.body.getReader(), buf = new Uint8Array( total ); let n = 0;
	for ( ;; ) {

		const { done, value } = await rd.read(); if ( done ) break;
		if ( n + value.length > total ) return new Blob( [ buf.subarray( 0, n ), value, ...( await drain( rd ) ) ] ).arrayBuffer();
		buf.set( value, n ); n += value.length; onProgress && onProgress( n / total );

	}

	return buf.buffer.slice( 0, n );

}

async function drain( rd ) {

	const out = []; for ( ;; ) { const { done, value } = await rd.read(); if ( done ) return out; out.push( value ); }

}
