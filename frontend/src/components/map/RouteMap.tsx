import { bbox, featureCollection, lineString } from '@turf/turf';
import { Layers, LocateFixed, MapPin, Minus, Plus } from 'lucide-react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_MAP_STYLE_URL, RISK_META } from '../../constants/risk';
import type {
  CorridorForecastResponse,
  RouteAnalysisResponse,
  RouteCheckpoint,
} from '../../types/routing';
import { formatTimestampInZone } from '../../utils/datetime';
import { RiskLegend } from './RiskLegend';

interface RouteMapProps {
  analysis: RouteAnalysisResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  corridorData?: CorridorForecastResponse;
  forecastHour: number;
  focusedCheckpoint: RouteCheckpoint | null;
  onSelectCheckpoint: (checkpoint: RouteCheckpoint | null) => void;
  originTimezone: string;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildCheckpointPopupHtml(cp: RouteCheckpoint, timeZone: string): string {
  const meta = RISK_META[cp.risk.final] || RISK_META.unknown;
  const wind =
    cp.weather.wind_speed_mph !== null ? `${cp.weather.wind_speed_mph.toFixed(1)} mph` : 'N/A';
  const rain =
    cp.weather.rain_in_per_hr !== null ? `${cp.weather.rain_in_per_hr.toFixed(2)} in/hr` : 'N/A';
  const snow =
    cp.weather.snow_in_per_hr !== null ? `${cp.weather.snow_in_per_hr.toFixed(2)} in/hr` : 'N/A';
  const eta = formatTimestampInZone(cp.eta_utc, timeZone);

  return `
    <div style="min-width:220px;max-width:270px;font-size:12px;line-height:1.45;color:#0f172a;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <strong>Checkpoint #${cp.index} (${cp.distance_miles.toFixed(1)} mi)</strong>
        <span style="background:${meta.color};color:#fff;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:700;">
          ${escapeHtml(meta.label)}${cp.risk.load_escalated ? ' (Load+)' : ''}
        </span>
      </div>
      <div style="color:#475569;font-size:11px;margin-bottom:6px;">
        ETA: <strong>${escapeHtml(eta)}</strong>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px;font-size:11px;margin-bottom:6px;">
        <div><div style="color:#64748b;font-size:10px;">Wind</div><strong>${wind}</strong></div>
        <div><div style="color:#64748b;font-size:10px;">Rain</div><strong>${rain}</strong></div>
        <div><div style="color:#64748b;font-size:10px;">Snow</div><strong>${snow}</strong></div>
      </div>
      <div style="font-size:11px;color:#334155;">${escapeHtml(cp.risk.explanation)}</div>
    </div>
  `;
}

export function RouteMap({
  analysis,
  selectedRouteId,
  onSelectRoute,
  corridorData,
  forecastHour,
  focusedCheckpoint,
  onSelectCheckpoint,
  originTimezone,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const lastFittedAnalysisIdRef = useRef<string | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showCheckpoints, setShowCheckpoints] = useState(true);

  const checkpointsByIdRef = useRef<Map<string, RouteCheckpoint>>(new Map());
  const onSelectRouteRef = useRef(onSelectRoute);
  const onSelectCheckpointRef = useRef(onSelectCheckpoint);
  const originTzRef = useRef(originTimezone);

  onSelectRouteRef.current = onSelectRoute;
  onSelectCheckpointRef.current = onSelectCheckpoint;
  originTzRef.current = originTimezone;

  const fitAllRoutes = useCallback(() => {
    const map = mapRef.current;
    if (!map || !analysis || analysis.routes.length === 0) return;

    const features = analysis.routes.map((r) => lineString(r.geometry.coordinates));
    const fc = featureCollection(features);
    const [minLng, minLat, maxLng, maxLat] = bbox(fc);
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: { top: 56, bottom: 80, left: 48, right: 48 }, duration: 600, maxZoom: 12 }
    );
  }, [analysis]);

  // Initialize MapLibre once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = new maplibregl.Map({
      container,
      style: DEFAULT_MAP_STYLE_URL,
      center: [-95.7129, 39.5],
      zoom: 3.7,
      attributionControl: false,
    });

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    map.on('error', (e) => {
      console.warn('MapLibre runtime warning:', e?.error?.message || e);
    });

    map.on('style.load', () => {
      if (map.getSource('corridor-heatmap')) return;
      map.addSource('corridor-heatmap', { type: 'geojson', data: EMPTY_FC });
      map.addSource('corridor-unknown', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-outlines', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-segments', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-checkpoints', { type: 'geojson', data: EMPTY_FC });

      // Corridor heatmap layer (native MapLibre WebGL heatmap)
      map.addLayer({
        id: 'corridor-heatmap-layer',
        type: 'heatmap',
        source: 'corridor-heatmap',
        paint: {
          'heatmap-weight': [
            'interpolate',
            ['linear'],
            ['get', 'risk'],
            0,
            0.08,
            1,
            0.32,
            2,
            0.58,
            3,
            0.85,
            4,
            1.0,
          ],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.35, 7, 0.55, 10, 0.75],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 18, 7, 28, 10, 40],
          'heatmap-opacity': 0.58,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(22, 163, 74, 0)',
            0.03,
            'rgba(22, 163, 74, 0.38)',
            0.35,
            'rgba(22, 163, 74, 0.52)',
            0.48,
            'rgba(217, 119, 6, 0.68)',
            0.66,
            'rgba(234, 88, 12, 0.8)',
            0.84,
            'rgba(220, 38, 38, 0.88)',
            0.97,
            'rgba(127, 29, 29, 0.94)',
          ],
        },
      });

      // Visually distinct missing forecast coverage layer
      map.addLayer({
        id: 'corridor-unknown-layer',
        type: 'circle',
        source: 'corridor-unknown',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 9, 7],
          'circle-color': 'rgba(100, 116, 139, 0.25)',
          'circle-stroke-color': '#475569',
          'circle-stroke-width': 1.25,
        },
      });

      // Route identity halo / outline
      map.addLayer({
        id: 'route-outlines-layer',
        type: 'line',
        source: 'route-outlines',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['case', ['get', 'isSelected'], '#0F172A', '#94A3B8'],
          'line-width': ['case', ['get', 'isSelected'], 9, 5],
          'line-opacity': ['case', ['get', 'isSelected'], 0.85, 0.45],
        },
      });

      // Weather-risk colored route segments
      map.addLayer({
        id: 'route-segments-layer',
        type: 'line',
        source: 'route-segments',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['get', 'isSelected'], 5, 3],
          'line-opacity': ['case', ['get', 'isSelected'], 0.98, 0.68],
        },
      });

      // Checkpoint markers (WebGL circle layer for high performance)
      map.addLayer({
        id: 'route-checkpoints-layer',
        type: 'circle',
        source: 'route-checkpoints',
        paint: {
          'circle-radius': ['case', ['get', 'isFocused'], 8, 5.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': ['case', ['get', 'isFocused'], '#0F172A', '#FFFFFF'],
          'circle-stroke-width': ['case', ['get', 'isFocused'], 2.5, 1.5],
        },
      });

      // Click handlers
      map.on('click', 'route-segments-layer', (e) => {
        const routeId = e.features?.[0]?.properties?.routeId as string | undefined;
        if (routeId) onSelectRouteRef.current(routeId);
      });

      map.on('click', 'route-outlines-layer', (e) => {
        const routeId = e.features?.[0]?.properties?.routeId as string | undefined;
        if (routeId) onSelectRouteRef.current(routeId);
      });

      map.on('click', 'route-checkpoints-layer', (e) => {
        const cpId = e.features?.[0]?.properties?.id as string | undefined;
        if (!cpId) return;
        const cp = checkpointsByIdRef.current.get(cpId);
        if (cp) onSelectCheckpointRef.current(cp);
      });

      for (const layerId of [
        'route-segments-layer',
        'route-outlines-layer',
        'route-checkpoints-layer',
      ]) {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      }

      setMapReady(true);
    });

    mapRef.current = map;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      resizeObserver?.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      popupRef.current?.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Sync routes, risk segments, checkpoints, and O/D markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    checkpointsByIdRef.current.clear();

    if (!analysis) {
      (map.getSource('route-outlines') as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-segments') as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-checkpoints') as maplibregl.GeoJSONSource | undefined)?.setData(
        EMPTY_FC
      );
      popupRef.current?.remove();
      return;
    }

    // Order unselected first, selected last so selected draws on top
    const orderedRoutes = [...analysis.routes].sort((a, b) =>
      a.id === selectedRouteId ? 1 : b.id === selectedRouteId ? -1 : 0
    );

    const outlineFeatures: GeoJSON.Feature[] = orderedRoutes.map((route) => ({
      type: 'Feature',
      properties: {
        routeId: route.id,
        isSelected: route.id === selectedRouteId,
        color: route.color,
      },
      geometry: route.geometry,
    }));

    const segmentFeatures: GeoJSON.Feature[] = [];
    for (const route of orderedRoutes) {
      const isSelected = route.id === selectedRouteId;
      for (const seg of route.risk_segments) {
        segmentFeatures.push({
          type: 'Feature',
          properties: {
            routeId: route.id,
            isSelected,
            color: seg.color,
            risk: seg.risk,
          },
          geometry: {
            type: 'LineString',
            coordinates: seg.coordinates,
          },
        });
      }
    }

    const activeRoute =
      analysis.routes.find((r) => r.id === selectedRouteId) ?? analysis.routes[0];
    const checkpointFeatures: GeoJSON.Feature[] = [];
    if (activeRoute) {
      for (const cp of activeRoute.checkpoints) {
        checkpointsByIdRef.current.set(cp.id, cp);
        checkpointFeatures.push({
          type: 'Feature',
          properties: {
            id: cp.id,
            color: cp.risk.color,
            isFocused: focusedCheckpoint?.id === cp.id,
          },
          geometry: {
            type: 'Point',
            coordinates: [cp.longitude, cp.latitude],
          },
        });
      }
    }

    (map.getSource('route-outlines') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: outlineFeatures,
    });
    (map.getSource('route-segments') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: segmentFeatures,
    });
    (map.getSource('route-checkpoints') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: checkpointFeatures,
    });

    // Origin & Destination markers
    const createPin = (letter: string, bg: string, title: string) => {
      const el = document.createElement('div');
      el.className =
        'flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow-md';
      el.style.backgroundColor = bg;
      el.textContent = letter;
      el.title = title;
      return el;
    };

    const originMarker = new maplibregl.Marker({
      element: createPin('O', '#0F172A', `Origin: ${analysis.origin.label}`),
    })
      .setLngLat([analysis.origin.longitude, analysis.origin.latitude])
      .addTo(map);

    const destMarker = new maplibregl.Marker({
      element: createPin('D', '#2563EB', `Destination: ${analysis.destination.label}`),
    })
      .setLngLat([analysis.destination.longitude, analysis.destination.latitude])
      .addTo(map);

    markersRef.current = [originMarker, destMarker];

    if (lastFittedAnalysisIdRef.current !== analysis.analysis_id) {
      lastFittedAnalysisIdRef.current = analysis.analysis_id;
      fitAllRoutes();
    }
  }, [analysis, selectedRouteId, focusedCheckpoint, mapReady, fitAllRoutes]);

  // Sync corridor heatmap data smoothly without touching viewport
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const heatSource = map.getSource('corridor-heatmap') as maplibregl.GeoJSONSource | undefined;
    const unknownSource = map.getSource('corridor-unknown') as maplibregl.GeoJSONSource | undefined;
    if (!heatSource || !unknownSource) return;

    if (!corridorData || !corridorData.hourly_risks[forecastHour]) {
      heatSource.setData(EMPTY_FC);
      unknownSource.setData(EMPTY_FC);
      return;
    }

    const row = corridorData.hourly_risks[forecastHour];
    const knownFeatures: GeoJSON.Feature[] = [];
    const unknownFeatures: GeoJSON.Feature[] = [];

    for (let i = 0; i < corridorData.points.length; i += 1) {
      const coords = corridorData.points[i];
      const risk = row[i] ?? -1;
      if (risk >= 0) {
        knownFeatures.push({
          type: 'Feature',
          properties: { risk },
          geometry: { type: 'Point', coordinates: coords },
        });
      } else {
        unknownFeatures.push({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Point', coordinates: coords },
        });
      }
    }

    heatSource.setData({ type: 'FeatureCollection', features: knownFeatures });
    unknownSource.setData({ type: 'FeatureCollection', features: unknownFeatures });
  }, [corridorData, forecastHour, mapReady]);

  // Toggle layer visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const heatVis = showHeatmap ? 'visible' : 'none';
    const cpVis = showCheckpoints ? 'visible' : 'none';
    if (map.getLayer('corridor-heatmap-layer')) {
      map.setLayoutProperty('corridor-heatmap-layer', 'visibility', heatVis);
    }
    if (map.getLayer('corridor-unknown-layer')) {
      map.setLayoutProperty('corridor-unknown-layer', 'visibility', heatVis);
    }
    if (map.getLayer('route-checkpoints-layer')) {
      map.setLayoutProperty('route-checkpoints-layer', 'visibility', cpVis);
    }
  }, [showHeatmap, showCheckpoints, mapReady]);

  // Focus & open popup when a checkpoint is selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (!focusedCheckpoint) {
      popupRef.current?.remove();
      return;
    }

    popupRef.current?.remove();
    const popup = new maplibregl.Popup({ offset: 12, closeButton: true })
      .setLngLat([focusedCheckpoint.longitude, focusedCheckpoint.latitude])
      .setHTML(buildCheckpointPopupHtml(focusedCheckpoint, originTzRef.current))
      .addTo(map);

    popup.on('close', () => {
      onSelectCheckpointRef.current(null);
    });

    popupRef.current = popup;
    map.easeTo({
      center: [focusedCheckpoint.longitude, focusedCheckpoint.latitude],
      zoom: Math.max(map.getZoom(), 7.5),
      duration: 450,
    });
  }, [focusedCheckpoint, mapReady]);

  return (
    <div className="relative h-full w-full min-h-[380px] overflow-hidden bg-slate-100">
      <div
        ref={containerRef}
        data-map-ready={String(mapReady)}
        className="h-full w-full"
      />

      {/* Top-right Map Controls */}
      <div className="absolute right-3 top-3 z-10 flex flex-col items-end gap-2">
        <div className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center border-b border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!analysis}
            onClick={fitAllRoutes}
            aria-label="Fit all routes"
            title="Fit all routes"
            className="flex h-8 w-8 items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-md">
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            aria-pressed={showHeatmap}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition ${
              showHeatmap ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Heatmap</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCheckpoints((v) => !v)}
            aria-pressed={showCheckpoints}
            className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition ${
              showCheckpoints ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Checkpoints</span>
          </button>
        </div>
      </div>

      {/* Bottom-left Floating Risk Legend */}
      <div className="absolute bottom-9 left-3 z-10 max-w-[calc(100%-1.5rem)] sm:bottom-3 sm:max-w-[320px] xl:max-w-[calc(100%-22rem)]">
        <RiskLegend />
      </div>
    </div>
  );
}
