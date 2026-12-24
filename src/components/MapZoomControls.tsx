import { useEffect, useState } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import * as L from 'leaflet';
import { fillZoom } from '../lib/mapFit';
import { Icon } from './Icon';

// Stop clicks/scrolls on the buttons from reaching the map underneath (would
// otherwise pan or box-zoom). Leaflet's own helpers handle this cleanly. A
// module-level ref callback is stable, so it runs once on mount (and gets null
// on unmount).
function stopPropagation(el: HTMLDivElement | null) {
  if (!el) return;
  L.DomEvent.disableClickPropagation(el);
  L.DomEvent.disableScrollPropagation(el);
}

// Frosted zoom controls replacing Leaflet's (`zoomControl={false}`), a child
// for `useMap()`. Shared by every map (#88).
//
// `topInset` clears the slim header on the full-bleed mobile map (#96).
export function MapZoomControls({ topInset = 12 }: { topInset?: number }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());

  // Zoomed out, keep the world at least map height, so no grey above or below.
  // Kept on resize.
  useEffect(() => {
    const fit = () => map.setMinZoom(fillZoom(map.getSize().y));
    fit();
    map.on('resize', fit);
    return () => {
      map.off('resize', fit);
    };
  }, [map]);

  // Mirror Leaflet's default control: disable a button once the map is at its
  // zoom limit. Keep it in sync as the user zooms (buttons, wheel, pinch).
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const atMax = zoom >= map.getMaxZoom();
  const atMin = zoom <= map.getMinZoom();

  return (
    <div
      ref={stopPropagation}
      // Top-right, clear of attribution. Inline on purpose: Leaflet's unlayered
      // CSS beats Tailwind's layered `absolute`/`z-`.
      style={{ position: 'absolute', right: 16, top: topInset, zIndex: 1000 }}
      className="flex flex-col overflow-hidden rounded-lg border border-white/50 bg-white/70 shadow-md backdrop-blur-sm"
    >
      <button
        type="button"
        aria-label="Zoom in"
        disabled={atMax}
        onClick={() => map.zoomIn()}
        className="flex size-9 items-center justify-center text-on-surface hover:bg-white/60 disabled:cursor-not-allowed disabled:text-on-surface/30 disabled:hover:bg-transparent"
      >
        <Icon name="add" style={{ fontSize: 20 }} />
      </button>
      <div aria-hidden="true" className="h-px bg-black/10" />
      <button
        type="button"
        aria-label="Zoom out"
        disabled={atMin}
        onClick={() => map.zoomOut()}
        className="flex size-9 items-center justify-center text-on-surface hover:bg-white/60 disabled:cursor-not-allowed disabled:text-on-surface/30 disabled:hover:bg-transparent"
      >
        <Icon name="remove" style={{ fontSize: 20 }} />
      </button>
    </div>
  );
}
