import { bbox, featureCollection, lineString } from '@turf/turf';
import {
  AlertTriangle,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import {
  AttributionControl,
  type GeoJSONSource,
  Map as MapLibreMap,
  Marker,
  Popup,
} from 'maplibre-gl';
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

type MapStatus = 'loading' | 'ready' | 'error' | 'offline';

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
  const gust =
    cp.weather.wind_gust_mph !== null ? `${cp.weather.wind_gust_mph.toFixed(0)} mph gust` : null;
  const rain =
    cp.weather.rain_in_per_hr !== null ? `${cp.weather.rain_in_per_hr.toFixed(2)} in/hr` : 'N/A';
  const snow =
    cp.weather.snow_in_per_hr !== null ? `${cp.weather.snow_in_per_hr.toFixed(2)} in/hr` : 'N/A';
  const eta = formatTimestampInZone(cp.eta_utc, timeZone);

  return `
    <div style="min-width:250px;max-width:295px;font-family:Manrope,system-ui,sans-serif;font-size:12px;line-height:1.4;color:#0F172A;">
      <div style="height:3px;width:100%;background:${meta.color};"></div>
      <div style="padding:10px 12px;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding-right:24px;margin-bottom:6px;">
          <div>
            <div style="font-size:13px;font-weight:700;color:#0F172A;">Checkpoint #${cp.index}</div>
            <div style="font-size:11px;color:#64748B;font-variant-numeric:tabular-nums;">Mile ${cp.distance_miles.toFixed(1)} · ETA ${escapeHtml(eta)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
          <span style="background:${meta.color};color:#fff;padding:2px 9px;border-radius:999px;font-size:10px;font-weight:700;letter-spacing:0.01em;">
            ${escapeHtml(meta.label)} risk
          </span>
          ${
            cp.risk.load_escalated
              ? '<span style="background:#FFFBEB;color:#B45309;border:1px solid #FDE68A;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;">Load escalated</span>'
              : ''
          }
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:8px;font-size:11px;margin-bottom:8px;">
          <div>
            <div style="color:#64748B;font-size:10px;font-weight:500;">Wind</div>
            <div style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${wind}</div>
            ${gust ? `<div style="color:#64748B;font-size:10px;font-variant-numeric:tabular-nums;">${gust}</div>` : ''}
          </div>
          <div>
            <div style="color:#64748B;font-size:10px;font-weight:500;">Rain</div>
            <div style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${rain}</div>
          </div>
          <div>
            <div style="color:#64748B;font-size:10px;font-weight:500;">Snow</div>
            <div style="font-weight:700;color:#0F172A;font-variant-numeric:tabular-nums;">${snow}</div>
          </div>
        </div>
        <div style="font-size:11px;color:#475569;line-height:1.45;">${escapeHtml(cp.risk.explanation)}</div>
      </div>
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
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const lastFittedAnalysisIdRef = useRef<string | null>(null);
  const styleLoadedRef = useRef(false);

  const [mapStatus, setMapStatus] = useState<MapStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'loading'
  );
  const [mapErrorMsg, setMapErrorMsg] = useState<string>('');
  const [tilesSettled, setTilesSettled] = useState(false);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showCheckpoints, setShowCheckpoints] = useState(true);

  const checkpointsByIdRef = useRef<Map<string, RouteCheckpoint>>(new Map());
  const onSelectRouteRef = useRef(onSelectRoute);
  const onSelectCheckpointRef = useRef(onSelectCheckpoint);
  const originTzRef = useRef(originTimezone);

  onSelectRouteRef.current = onSelectRoute;
  onSelectCheckpointRef.current = onSelectCheckpoint;
  originTzRef.current = originTimezone;

  const mapReady = mapStatus === 'ready';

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
      { padding: { top: 72, bottom: 96, left: 56, right: 56 }, duration: 600, maxZoom: 12 }
    );
  }, [analysis]);

  const handleRetryMap = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMapStatus('offline');
      return;
    }
    setMapErrorMsg('');
    setMapStatus('loading');
    setMapRetryKey((k) => k + 1);
  }, []);

  useEffect(() => {
    const handleOffline = () => {
      if (!styleLoadedRef.current) {
        setMapStatus('offline');
      }
    };
    const handleOnline = () => {
      setMapStatus((prev) => {
        if (prev === 'offline' || prev === 'error') {
          setMapRetryKey((k) => k + 1);
          return 'loading';
        }
        return prev;
      });
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Initialize MapLibre once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setMapStatus('offline');
      return;
    }

    styleLoadedRef.current = false;
    setTilesSettled(false);
    setMapStatus('loading');

    const map = new MapLibreMap({
      container,
      style: DEFAULT_MAP_STYLE_URL,
      center: [-96.5, 39.0],
      zoom: 3.9,
      attributionControl: false,
    });

    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    map.on('error', (e) => {
      const msg = e?.error?.message || 'Unable to load map basemap tiles.';
      console.warn('MapLibre runtime warning:', msg);
      if (!styleLoadedRef.current) {
        setMapErrorMsg(msg);
        setMapStatus(navigator.onLine === false ? 'offline' : 'error');
      }
    });

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      if (map.getSource('corridor-heatmap')) {
        setMapStatus('ready');
        return;
      }

      map.addSource('corridor-heatmap', { type: 'geojson', data: EMPTY_FC });
      map.addSource('corridor-unknown', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-outlines', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-segments', { type: 'geojson', data: EMPTY_FC });
      map.addSource('route-checkpoints', { type: 'geojson', data: EMPTY_FC });

      // Smooth risk-exact corridor weather field (circle-blur + circle-sort-key prevents KDE inflation)
      map.addLayer({
        id: 'corridor-heatmap-layer',
        type: 'circle',
        source: 'corridor-heatmap',
        layout: {
          'circle-sort-key': ['get', 'risk'],
        },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 16, 5, 26, 7, 38, 10, 54],
          'circle-blur': 0.95,
          'circle-opacity': [
            'match',
            ['get', 'risk'],
            0,
            0.3,
            1,
            0.46,
            2,
            0.58,
            3,
            0.68,
            4,
            0.78,
            0.3,
          ],
          'circle-color': [
            'match',
            ['get', 'risk'],
            0,
            '#16A34A',
            1,
            '#D97706',
            2,
            '#EA580C',
            3,
            '#DC2626',
            4,
            '#7F1D1D',
            '#64748B',
          ],
        },
      });

      // Crisp anchor dots on High+ cells so hazards stay unmistakable over terrain/labels
      map.addLayer({
        id: 'corridor-hazard-dots-layer',
        type: 'circle',
        source: 'corridor-heatmap',
        filter: ['>=', ['get', 'risk'], 2],
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2, 7, 3.2, 10, 4.5],
          'circle-color': [
            'match',
            ['get', 'risk'],
            2,
            '#EA580C',
            3,
            '#DC2626',
            4,
            '#7F1D1D',
            '#EA580C',
          ],
          'circle-opacity': 0.8,
        },
      });

      // Distinct missing forecast coverage markers
      map.addLayer({
        id: 'corridor-unknown-layer',
        type: 'circle',
        source: 'corridor-unknown',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 9, 6.5],
          'circle-color': 'rgba(100, 116, 139, 0.22)',
          'circle-stroke-color': '#475569',
          'circle-stroke-width': 1.25,
        },
      });

      // Dashed slate casing for unselected alternatives, solid deep slate casing for selected route
      map.addLayer({
        id: 'route-outlines-unselected-layer',
        type: 'line',
        source: 'route-outlines',
        filter: ['!', ['get', 'isSelected']],
        layout: {
          'line-cap': 'butt',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#475569',
          'line-width': 5.5,
          'line-opacity': 0.5,
          'line-dasharray': [2, 1.5],
        },
      });

      map.addLayer({
        id: 'route-outlines-selected-layer',
        type: 'line',
        source: 'route-outlines',
        filter: ['get', 'isSelected'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#0F172A',
          'line-width': 10,
          'line-opacity': 0.92,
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
          'line-opacity': ['case', ['get', 'isSelected'], 0.98, 0.72],
        },
      });

      // Checkpoint markers
      map.addLayer({
        id: 'route-checkpoints-layer',
        type: 'circle',
        source: 'route-checkpoints',
        paint: {
          'circle-radius': ['case', ['get', 'isFocused'], 8.5, 5.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': ['case', ['get', 'isFocused'], '#0F172A', '#FFFFFF'],
          'circle-stroke-width': ['case', ['get', 'isFocused'], 2.5, 1.75],
        },
      });

      for (const routeLayer of [
        'route-segments-layer',
        'route-outlines-selected-layer',
        'route-outlines-unselected-layer',
      ]) {
        map.on('click', routeLayer, (e) => {
          const routeId = e.features?.[0]?.properties?.routeId as string | undefined;
          if (routeId) onSelectRouteRef.current(routeId);
        });
      }

      map.on('click', 'route-checkpoints-layer', (e) => {
        const cpId = e.features?.[0]?.properties?.id as string | undefined;
        if (!cpId) return;
        const cp = checkpointsByIdRef.current.get(cpId);
        if (cp) onSelectCheckpointRef.current(cp);
      });

      for (const layerId of [
        'route-segments-layer',
        'route-outlines-selected-layer',
        'route-outlines-unselected-layer',
        'route-checkpoints-layer',
      ]) {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      }

      setMapStatus('ready');
    });

    map.once('idle', () => {
      setTilesSettled(true);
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
      styleLoadedRef.current = false;
    };
  }, [mapRetryKey]);

  // Sync routes, risk segments, checkpoints, O/D pins, and clickable route midpoint badges
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    checkpointsByIdRef.current.clear();

    if (!analysis) {
      (map.getSource('route-outlines') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-segments') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-checkpoints') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      popupRef.current?.remove();
      return;
    }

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

    (map.getSource('route-outlines') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: outlineFeatures,
    });
    (map.getSource('route-segments') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: segmentFeatures,
    });
    (map.getSource('route-checkpoints') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: checkpointFeatures,
    });

    const newMarkers: Marker[] = [];

    if (analysis.routes.length > 1) {
      orderedRoutes.forEach((route, idx) => {
        const coords = route.geometry.coordinates;
        if (coords.length < 2) return;
        const fraction = 0.4 + (idx % 3) * 0.1;
        const pt = coords[Math.min(coords.length - 1, Math.floor(coords.length * fraction))];
        const isSelected = route.id === selectedRouteId;
        const isRec = route.id === analysis.recommendation.recommended_route_id;

        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = isSelected
          ? 'rounded-full border border-slate-900 bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-float transition hover:scale-105'
          : 'rounded-full border border-slate-300 bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-card transition hover:border-[#0D9488] hover:text-slate-950';
        badge.textContent = isRec ? `${route.name} ★` : route.name;
        badge.setAttribute('aria-label', `Select ${route.name}`);
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectRouteRef.current(route.id);
        });

        newMarkers.push(new Marker({ element: badge }).setLngLat(pt).addTo(map));
      });
    }

    const createPin = (letter: string, bg: string, title: string) => {
      const el = document.createElement('div');
      el.className =
        'flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow-float';
      el.style.backgroundColor = bg;
      el.textContent = letter;
      el.title = title;
      return el;
    };

    const originMarker = new Marker({
      element: createPin('O', '#0F172A', `Origin: ${analysis.origin.label}`),
    })
      .setLngLat([analysis.origin.longitude, analysis.origin.latitude])
      .addTo(map);

    const destMarker = new Marker({
      element: createPin('D', '#0D9488', `Destination: ${analysis.destination.label}`),
    })
      .setLngLat([analysis.destination.longitude, analysis.destination.latitude])
      .addTo(map);

    newMarkers.push(originMarker, destMarker);
    markersRef.current = newMarkers;

    if (lastFittedAnalysisIdRef.current !== analysis.analysis_id) {
      lastFittedAnalysisIdRef.current = analysis.analysis_id;
      fitAllRoutes();
    }
  }, [analysis, selectedRouteId, focusedCheckpoint, mapReady, fitAllRoutes]);

  // Sync corridor heatmap data smoothly without touching viewport
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const heatSource = map.getSource('corridor-heatmap') as GeoJSONSource | undefined;
    const unknownSource = map.getSource('corridor-unknown') as GeoJSONSource | undefined;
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
    if (map.getLayer('corridor-hazard-dots-layer')) {
      map.setLayoutProperty('corridor-hazard-dots-layer', 'visibility', heatVis);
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
    const popup = new Popup({ offset: 14, closeButton: true, maxWidth: '320px' })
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
      padding: { top: 28, bottom: 95, left: 40, right: 40 },
      duration: 450,
    });
  }, [focusedCheckpoint, mapReady]);

  return (
    <div className="relative h-full w-full min-h-[380px] overflow-hidden bg-slate-100">
      <div
        ref={containerRef}
        data-map-ready={String(mapReady)}
        data-map-tiles={String(tilesSettled)}
        data-map-status={mapStatus}
        className="h-full w-full"
      />

      {/* Explicit Map Lifecycle States */}
      {mapStatus === 'loading' && (
        <div
          role="status"
          className="pointer-events-none absolute left-4 top-4 z-10 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow-card backdrop-blur-sm"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" aria-hidden="true" />
          <span>Loading basemap...</span>
        </div>
      )}

      {(mapStatus === 'error' || mapStatus === 'offline') && (
        <div
          role="alert"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#F8FAFC]/95 p-6 text-center backdrop-blur-sm"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-900 shadow-card">
            {mapStatus === 'offline' ? (
              <WifiOff className="h-5 w-5 text-slate-500" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden="true" />
            )}
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">
            {mapStatus === 'offline' ? 'Network connection offline' : 'Basemap style failed to load'}
          </h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
            {mapStatus === 'offline'
              ? 'Restore internet connectivity to load vector map tiles and corridor overlays.'
              : mapErrorMsg || 'Could not retrieve the vector basemap style.'}
          </p>
          <button
            type="button"
            onClick={handleRetryMap}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0F766E]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry map
          </button>
        </div>
      )}

      {/* Consolidated Top-Right Map Toolbar */}
      <div className="absolute right-4 top-4 z-10 flex flex-wrap items-center justify-end gap-2">
        <div
          role="group"
          aria-label="Map data layers"
          className="flex h-9 items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 p-1 shadow-float backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            aria-pressed={showHeatmap}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition ${
              showHeatmap
                ? 'bg-[#F0FDFA] text-[#0D9488] ring-1 ring-inset ring-teal-200'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Weather</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCheckpoints((v) => !v)}
            aria-pressed={showCheckpoints}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition ${
              showCheckpoints
                ? 'bg-[#F0FDFA] text-[#0D9488] ring-1 ring-inset ring-teal-200'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Checkpoints</span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Map zoom and framing"
          className="flex h-9 items-center overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 shadow-float backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
            className="flex h-9 w-9 items-center justify-center border-r border-slate-200/80 text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
            className="flex h-9 w-9 items-center justify-center border-r border-slate-200/80 text-slate-600 transition hover:bg-slate-50 hover:text-slate-950"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!analysis}
            onClick={fitAllRoutes}
            aria-label="Fit all routes"
            title="Fit all routes"
            className="flex h-9 w-9 items-center justify-center text-slate-600 transition hover:bg-slate-50 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Bottom-left Floating Risk Legend */}
      <div className="absolute bottom-10 left-4 z-10 max-w-[calc(100%-2rem)] xl:bottom-4 xl:max-w-[440px]">
        <RiskLegend />
      </div>
    </div>
  );
}
