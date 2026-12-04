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
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RISK_META, getMapStyleUrl } from '../../constants/risk';
import { useTheme } from '../../hooks/useTheme';
import type {
  CorridorForecastResponse,
  RouteAnalysisResponse,
  RouteCheckpoint,
} from '../../types/routing';
import { formatTimestampInZone } from '../../utils/datetime';
import { enhanceBasemapStyle, ensureCustomSourcesAndLayers } from '../../utils/mapStyle';
import type { ResolvedTheme } from '../../utils/theme';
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
  resetKey?: number;
}

type MapStatus = 'loading' | 'ready' | 'error' | 'offline';

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const US_CONTINENTAL_BOUNDS: [[number, number], [number, number]] = [
  [-125.2, 24.4],
  [-66.8, 49.4],
];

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
    <div style="min-width:250px;max-width:295px;font-family:Manrope,system-ui,sans-serif;font-size:12px;line-height:1.4;color:var(--hc-text);background:var(--hc-surface);">
      <div style="height:3px;width:100%;background:${meta.color};"></div>
      <div style="padding:10px 12px;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding-right:24px;margin-bottom:6px;">
          <div>
            <div style="font-size:13px;font-weight:700;color:var(--hc-text);">Checkpoint #${cp.index}</div>
            <div style="font-size:11px;color:var(--hc-muted);font-variant-numeric:tabular-nums;">Mile ${cp.distance_miles.toFixed(1)} · ETA ${escapeHtml(eta)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
          <span style="background:${meta.color};color:#fff;padding:2px 9px;border-radius:999px;font-size:10px;font-weight:700;letter-spacing:0.01em;">
            ${escapeHtml(meta.label)} risk
          </span>
          ${
            cp.risk.load_escalated
              ? '<span style="background:rgba(217,119,6,0.16);color:#D97706;border:1px solid rgba(217,119,6,0.35);padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;">Load escalated</span>'
              : ''
          }
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:var(--hc-elevated);border:1px solid var(--hc-border);border-radius:8px;padding:8px;font-size:11px;margin-bottom:8px;">
          <div>
            <div style="color:var(--hc-muted);font-size:10px;font-weight:500;">Wind</div>
            <div style="font-weight:700;color:var(--hc-text);font-variant-numeric:tabular-nums;">${wind}</div>
            ${gust ? `<div style="color:var(--hc-muted);font-size:10px;font-variant-numeric:tabular-nums;">${gust}</div>` : ''}
          </div>
          <div>
            <div style="color:var(--hc-muted);font-size:10px;font-weight:500;">Rain</div>
            <div style="font-weight:700;color:var(--hc-text);font-variant-numeric:tabular-nums;">${rain}</div>
          </div>
          <div>
            <div style="color:var(--hc-muted);font-size:10px;font-weight:500;">Snow</div>
            <div style="font-weight:700;color:var(--hc-text);font-variant-numeric:tabular-nums;">${snow}</div>
          </div>
        </div>
        <div style="font-size:11px;color:var(--hc-muted);line-height:1.45;">${escapeHtml(cp.risk.explanation)}</div>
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
  resetKey = 0,
}: RouteMapProps) {
  const { resolvedTheme } = useTheme();

  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const lastFittedAnalysisIdRef = useRef<string | null>(null);
  const hasInitialBoundsRef = useRef(false);
  const styleLoadedRef = useRef(false);
  const appliedThemeRef = useRef<ResolvedTheme>(resolvedTheme);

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
  const resolvedThemeRef = useRef<ResolvedTheme>(resolvedTheme);

  const analysisRef = useRef(analysis);
  const selectedRouteIdRef = useRef(selectedRouteId);
  const focusedCheckpointRef = useRef(focusedCheckpoint);
  const corridorDataRef = useRef(corridorData);
  const forecastHourRef = useRef(forecastHour);
  const showHeatmapRef = useRef(showHeatmap);
  const showCheckpointsRef = useRef(showCheckpoints);

  onSelectRouteRef.current = onSelectRoute;
  onSelectCheckpointRef.current = onSelectCheckpoint;
  originTzRef.current = originTimezone;
  resolvedThemeRef.current = resolvedTheme;
  analysisRef.current = analysis;
  selectedRouteIdRef.current = selectedRouteId;
  focusedCheckpointRef.current = focusedCheckpoint;
  corridorDataRef.current = corridorData;
  forecastHourRef.current = forecastHour;
  showHeatmapRef.current = showHeatmap;
  showCheckpointsRef.current = showCheckpoints;

  const mapReady = mapStatus === 'ready';

  const fitAllRoutes = useCallback(() => {
    const map = mapRef.current;
    const activeAnalysis = analysisRef.current;
    if (!map || !activeAnalysis || activeAnalysis.routes.length === 0) return;

    const features = activeAnalysis.routes.map((r) => lineString(r.geometry.coordinates));
    const fc = featureCollection(features);
    const [minLng, minLat, maxLng, maxLat] = bbox(fc);
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: { top: 72, bottom: 96, left: 56, right: 56 }, duration: 600, maxZoom: 12 }
    );
  }, []);

  const syncRoutesToMap = useCallback((map: MapLibreMap, theme: ResolvedTheme) => {
    const currentAnalysis = analysisRef.current;
    const currentSelectedId = selectedRouteIdRef.current;
    const currentFocusedCp = focusedCheckpointRef.current;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    checkpointsByIdRef.current.clear();

    if (!currentAnalysis) {
      (map.getSource('route-outlines') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-segments') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      (map.getSource('route-checkpoints') as GeoJSONSource | undefined)?.setData(EMPTY_FC);
      popupRef.current?.remove();
      return;
    }

    const orderedRoutes = [...currentAnalysis.routes].sort((a, b) =>
      a.id === currentSelectedId ? 1 : b.id === currentSelectedId ? -1 : 0
    );

    const outlineFeatures: GeoJSON.Feature[] = orderedRoutes.map((route) => ({
      type: 'Feature',
      properties: {
        routeId: route.id,
        isSelected: route.id === currentSelectedId,
        color: route.color,
      },
      geometry: route.geometry,
    }));

    const segmentFeatures: GeoJSON.Feature[] = [];
    for (const route of orderedRoutes) {
      const isSelected = route.id === currentSelectedId;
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
      currentAnalysis.routes.find((r) => r.id === currentSelectedId) ?? currentAnalysis.routes[0];
    const checkpointFeatures: GeoJSON.Feature[] = [];
    if (activeRoute) {
      for (const cp of activeRoute.checkpoints) {
        checkpointsByIdRef.current.set(cp.id, cp);
        checkpointFeatures.push({
          type: 'Feature',
          properties: {
            id: cp.id,
            color: cp.risk.color,
            isFocused: currentFocusedCp?.id === cp.id,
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
    const isDark = theme === 'dark';

    if (currentAnalysis.routes.length > 1) {
      orderedRoutes.forEach((route, idx) => {
        const coords = route.geometry.coordinates;
        if (coords.length < 2) return;
        const fraction = 0.4 + (idx % 3) * 0.1;
        const pt = coords[Math.min(coords.length - 1, Math.floor(coords.length * fraction))];
        const isSelected = route.id === currentSelectedId;
        const isRec = route.id === currentAnalysis.recommendation.recommended_route_id;

        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = isSelected
          ? isDark
            ? 'rounded-full border border-teal-300 bg-teal-400 px-2.5 py-0.5 text-[11px] font-bold text-slate-950 shadow-float transition hover:scale-105'
            : 'rounded-full border border-slate-900 bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-float transition hover:scale-105'
          : isDark
            ? 'rounded-full border border-slate-600 bg-slate-900/95 px-2.5 py-0.5 text-[11px] font-medium text-slate-200 shadow-card transition hover:border-teal-400 hover:text-white'
            : 'rounded-full border border-slate-300 bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-card transition hover:border-[#0F766E] hover:text-slate-950';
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
      element: createPin('O', '#0F172A', `Origin: ${currentAnalysis.origin.label}`),
    })
      .setLngLat([currentAnalysis.origin.longitude, currentAnalysis.origin.latitude])
      .addTo(map);

    const destMarker = new Marker({
      element: createPin('D', '#0D9488', `Destination: ${currentAnalysis.destination.label}`),
    })
      .setLngLat([currentAnalysis.destination.longitude, currentAnalysis.destination.latitude])
      .addTo(map);

    newMarkers.push(originMarker, destMarker);
    markersRef.current = newMarkers;

    if (lastFittedAnalysisIdRef.current !== currentAnalysis.analysis_id) {
      lastFittedAnalysisIdRef.current = currentAnalysis.analysis_id;
      fitAllRoutes();
    }
  }, [fitAllRoutes]);

  const syncCorridorToMap = useCallback((map: MapLibreMap) => {
    const heatSource = map.getSource('corridor-heatmap') as GeoJSONSource | undefined;
    const unknownSource = map.getSource('corridor-unknown') as GeoJSONSource | undefined;
    if (!heatSource || !unknownSource) return;

    const currentCorridor = corridorDataRef.current;
    const currentHour = forecastHourRef.current;

    if (!currentCorridor || !currentCorridor.hourly_risks[currentHour]) {
      heatSource.setData(EMPTY_FC);
      unknownSource.setData(EMPTY_FC);
      return;
    }

    const row = currentCorridor.hourly_risks[currentHour];
    const knownFeatures: GeoJSON.Feature[] = [];
    const unknownFeatures: GeoJSON.Feature[] = [];

    for (let i = 0; i < currentCorridor.points.length; i += 1) {
      const coords = currentCorridor.points[i];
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
  }, []);

  const syncLayerVisibilityToMap = useCallback((map: MapLibreMap) => {
    const heatVis = showHeatmapRef.current ? 'visible' : 'none';
    const cpVis = showCheckpointsRef.current ? 'visible' : 'none';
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
  }, []);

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

    const initialTheme = resolvedThemeRef.current;
    appliedThemeRef.current = initialTheme;

    const map = new MapLibreMap({
      container,
      ...(analysisRef.current
        ? { center: [-96.5, 38.5] as [number, number], zoom: 3.5 }
        : {
            bounds: US_CONTINENTAL_BOUNDS,
            fitBoundsOptions: { padding: { top: 28, bottom: 28, left: 28, right: 28 } },
          }),
      attributionControl: false,
    });

    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    // Mark initial US bounds as framed when mounting fresh without routes
    if (!hasInitialBoundsRef.current && !analysisRef.current) {
      hasInitialBoundsRef.current = true;
    }

    map.on('error', (e) => {
      const msg = e?.error?.message || 'Unable to load map basemap tiles.';
      console.warn('MapLibre runtime warning:', msg);
      if (!styleLoadedRef.current) {
        setMapErrorMsg(msg);
        setMapStatus(navigator.onLine === false ? 'offline' : 'error');
      }
    });

    // Register interactive layer click/hover listeners once (MapLibre binds by layerId across setStyle)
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

    map.on('idle', () => {
      if (styleLoadedRef.current && map.isStyleLoaded() && map.areTilesLoaded()) {
        setTilesSettled(true);
      }
    });

    // Idempotent style restoration on initial load & every theme switch
    map.on('style.load', () => {
      styleLoadedRef.current = true;
      const activeTheme = resolvedThemeRef.current;

      if (appliedThemeRef.current !== activeTheme) {
        appliedThemeRef.current = activeTheme;
        map.setStyle(getMapStyleUrl(activeTheme), {
          diff: false,
          transformStyle: (_prev: StyleSpecification | undefined, next: StyleSpecification) =>
            enhanceBasemapStyle(next, activeTheme),
        });
        return;
      }

      ensureCustomSourcesAndLayers(map, activeTheme);
      syncRoutesToMap(map, activeTheme);
      syncCorridorToMap(map);
      syncLayerVisibilityToMap(map);
      setMapStatus('ready');

      if (map.isStyleLoaded() && map.areTilesLoaded()) {
        setTilesSettled(true);
      }
    });

    // Apply initial enhanced basemap style after listeners are bound (compatible with MapLibre v4 & v5+)
    map.setStyle(getMapStyleUrl(initialTheme), {
      diff: false,
      transformStyle: (_prev: StyleSpecification | undefined, next: StyleSpecification) =>
        enhanceBasemapStyle(next, resolvedThemeRef.current),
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
  }, [mapRetryKey, syncCorridorToMap, syncLayerVisibilityToMap, syncRoutesToMap]);

  // Switch basemap style cleanly when theme changes while preserving camera, routes, markers & weather
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedThemeRef.current === resolvedTheme) return;

    const savedCenter = map.getCenter();
    const savedZoom = map.getZoom();
    const savedBearing = map.getBearing();
    const savedPitch = map.getPitch();

    appliedThemeRef.current = resolvedTheme;
    styleLoadedRef.current = false;
    setTilesSettled(false);

    map.setStyle(getMapStyleUrl(resolvedTheme), {
      diff: false,
      transformStyle: (_prev: StyleSpecification | undefined, next: StyleSpecification) =>
        enhanceBasemapStyle(next, resolvedTheme),
    });

    map.jumpTo({
      center: savedCenter,
      zoom: savedZoom,
      bearing: savedBearing,
      pitch: savedPitch,
    });
  }, [resolvedTheme]);

  // Sync routes, risk segments, checkpoints, O/D pins, and route pills
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncRoutesToMap(map, resolvedTheme);
  }, [analysis, selectedRouteId, focusedCheckpoint, mapReady, resolvedTheme, syncRoutesToMap]);

  // Reset map viewport and layer toggles explicitly when application resets to home
  useEffect(() => {
    if (resetKey <= 0) return;
    lastFittedAnalysisIdRef.current = null;
    hasInitialBoundsRef.current = true;
    setShowHeatmap(true);
    setShowCheckpoints(true);
    popupRef.current?.remove();
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncRoutesToMap(map, resolvedThemeRef.current);
    syncCorridorToMap(map);
    map.fitBounds(US_CONTINENTAL_BOUNDS, {
      padding: { top: 28, bottom: 28, left: 28, right: 28 },
      duration: 500,
    });
  }, [resetKey, mapReady, syncRoutesToMap, syncCorridorToMap]);

  // Sync corridor heatmap data smoothly without touching viewport
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncCorridorToMap(map);
  }, [corridorData, forecastHour, mapReady, syncCorridorToMap]);

  // Toggle layer visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncLayerVisibilityToMap(map);
  }, [showHeatmap, showCheckpoints, mapReady, syncLayerVisibilityToMap]);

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
    <div className="relative h-full w-full min-h-[380px] overflow-hidden bg-hc-elevated">
      <div
        ref={containerRef}
        data-map-ready={String(mapReady)}
        data-map-tiles={String(tilesSettled)}
        data-map-status={mapStatus}
        data-map-theme={resolvedTheme}
        className="h-full w-full"
      />

      {/* Explicit Map Lifecycle States */}
      {mapStatus === 'loading' && (
        <div
          role="status"
          className="pointer-events-none absolute left-4 top-4 z-10 inline-flex items-center gap-2 rounded-full border border-hc-border bg-hc-surface/95 px-3 py-1.5 text-xs font-medium text-hc-text shadow-card backdrop-blur-sm"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-hc-accent" aria-hidden="true" />
          <span>Loading basemap...</span>
        </div>
      )}

      {(mapStatus === 'error' || mapStatus === 'offline') && (
        <div
          role="alert"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-hc-bg/95 p-6 text-center backdrop-blur-sm"
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-hc-border bg-hc-surface text-hc-text shadow-card">
            {mapStatus === 'offline' ? (
              <WifiOff className="h-5 w-5 text-hc-muted" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-500" aria-hidden="true" />
            )}
          </div>
          <h3 className="mt-3 text-sm font-semibold text-hc-text">
            {mapStatus === 'offline' ? 'Network connection offline' : 'Basemap style failed to load'}
          </h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-hc-muted">
            {mapStatus === 'offline'
              ? 'Restore internet connectivity to load vector map tiles and corridor overlays.'
              : mapErrorMsg || 'Could not retrieve the vector basemap style.'}
          </p>
          <button
            type="button"
            onClick={handleRetryMap}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-hc-accent px-3.5 py-2 text-xs font-semibold text-hc-accent-ink transition hover:bg-hc-accent-hover"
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
          className="flex h-9 items-center gap-1 rounded-xl border border-hc-border bg-hc-surface/95 p-1 shadow-float backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setShowHeatmap((v) => !v)}
            aria-pressed={showHeatmap}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition ${
              showHeatmap
                ? 'bg-hc-accent-soft text-hc-accent ring-1 ring-inset ring-hc-accent/30'
                : 'text-hc-muted hover:bg-hc-elevated hover:text-hc-text'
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
                ? 'bg-hc-accent-soft text-hc-accent ring-1 ring-inset ring-hc-accent/30'
                : 'text-hc-muted hover:bg-hc-elevated hover:text-hc-text'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Checkpoints</span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Map zoom and framing"
          className="flex h-9 items-center overflow-hidden rounded-xl border border-hc-border bg-hc-surface/95 shadow-float backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in"
            className="flex h-9 w-9 items-center justify-center border-r border-hc-border text-hc-muted transition hover:bg-hc-elevated hover:text-hc-text"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out"
            className="flex h-9 w-9 items-center justify-center border-r border-hc-border text-hc-muted transition hover:bg-hc-elevated hover:text-hc-text"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!analysis}
            onClick={fitAllRoutes}
            aria-label={analysis ? 'Fit all routes' : 'Fit all routes — analyze a trip first'}
            title={analysis ? 'Fit all routes' : 'Analyze a trip first to frame routes'}
            className="flex h-9 w-9 items-center justify-center text-hc-muted transition hover:bg-hc-elevated hover:text-hc-text disabled:cursor-not-allowed disabled:opacity-35"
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
