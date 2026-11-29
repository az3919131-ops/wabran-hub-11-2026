import L from 'leaflet';
import { useEffect, useMemo } from 'react';
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import type { ReactNode } from 'react';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
  popup: ReactNode;
}

const MAPBOX = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
// Najran region — only used as the empty-map viewport; nothing is plotted unless a real location was reported.
const NAJRAN: [number, number] = [17.4917, 44.1322];

function icon(color: string, label: string) {
  return L.divIcon({
    className: '',
    html: `<div style="background:${color};color:#fff;border:2px solid #fff;border-radius:999px;min-width:26px;height:26px;padding:0 6px;display:flex;align-items:center;justify-content:center;font:700 11px Tajawal,Arial;box-shadow:0 1px 4px rgba(0,0,0,.45);white-space:nowrap">${label.replace(/[<>&]/g, '')}</div>`,
    iconSize: [30, 26],
    iconAnchor: [15, 13],
  });
}

function Fit({ markers }: { markers: MapMarker[] }) {
  const map = useMap();
  useEffect(() => {
    if (markers.length === 0) return;
    if (markers.length === 1) map.setView([markers[0].lat, markers[0].lng], 13);
    else map.fitBounds(L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number])), { padding: [30, 30], maxZoom: 14 });
  }, [markers, map]);
  return null;
}

export default function MapView({ markers, height = 420, onSelect }: { markers: MapMarker[]; height?: number; onSelect?: (id: string) => void }) {
  const items = useMemo(() => markers.map((m) => ({ ...m, ic: icon(m.color, m.label) })), [markers]);
  return (
    <div style={{ height }} className="overflow-hidden rounded-xl border border-slate-200" dir="ltr">
      <MapContainer center={NAJRAN} zoom={9} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        {MAPBOX ? (
          <TileLayer url={`https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/{z}/{x}/{y}?access_token=${MAPBOX}`} tileSize={512} zoomOffset={-1} attribution="© Mapbox © OpenStreetMap" />
        ) : (
          <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" maxZoom={19} />
        )}
        <Fit markers={markers} />
        {items.map((m) => (
          <Marker key={m.id} position={[m.lat, m.lng]} icon={m.ic} eventHandlers={onSelect ? { click: () => onSelect(m.id) } : undefined}>
            <Popup>{m.popup}</Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
