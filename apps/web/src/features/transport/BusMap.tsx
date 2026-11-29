import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Map with one bus marker. Tiles come from OpenStreetMap unless VITE_MAP_TILE_URL is set.
 * OpenStreetMap's own servers are for light use only; set a paid tile service before a large rollout.
 */
const TILES = (import.meta.env.VITE_MAP_TILE_URL as string | undefined) || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const icon = L.divIcon({ className: '', html: '<div role="img" aria-label="School bus" style="font-size:30px;line-height:30px;filter:drop-shadow(0 1px 2px rgb(0 0 0 / .5))">🚌</div>', iconSize: [30, 30], iconAnchor: [15, 15] });

export default function BusMap({ lat, lng, height = 300 }: { lat: number; lng: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: L.Map; marker: L.Marker } | null>(null);

  useEffect(() => {
    const m = L.map(box.current!).setView([lat, lng], 15);
    L.tileLayer(TILES, { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
    map.current = { map: m, marker: L.marker([lat, lng], { icon, interactive: false, keyboard: false }).addTo(m) };
    return () => { m.remove(); map.current = null; };
    // The map is built once; later positions only move the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    map.current?.marker.setLatLng([lat, lng]);
    map.current?.map.panTo([lat, lng]);
  }, [lat, lng]);

  return <div ref={box} aria-label="Map showing the school bus" style={{ height, borderRadius: 14, overflow: 'hidden', zIndex: 0, position: 'relative' }} />;
}
