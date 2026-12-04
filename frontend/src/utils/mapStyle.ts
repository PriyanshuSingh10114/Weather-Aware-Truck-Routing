import type { LayerSpecification, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import type { ResolvedTheme } from './theme';

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

type GenericPaint = Record<string, unknown>;
type GenericLayout = Record<string, unknown>;

function cloneLayer(layer: LayerSpecification): LayerSpecification {
  const copy: Record<string, unknown> = { ...layer };
  if ('paint' in layer && layer.paint !== undefined) {
    copy.paint = { ...(layer.paint as GenericPaint) };
  } else {
    delete copy.paint;
  }
  if ('layout' in layer && layer.layout !== undefined) {
    copy.layout = { ...(layer.layout as GenericLayout) };
  } else {
    delete copy.layout;
  }
  return copy as unknown as LayerSpecification;
}

/**
 * Enhances fetched vector basemap styles (OpenFreeMap Positron/Dark and compatible CARTO styles)
 * so US state boundaries, interstate highways, muted blue water, terrain, and major city labels
 * are clearly legible from nationwide zoom (z3+) onward in both light and dark themes.
 */
export function enhanceBasemapStyle(
  style: StyleSpecification,
  theme: ResolvedTheme
): StyleSpecification {
  const isDark = theme === 'dark';

  const palette = isDark
    ? {
        land: '#111A2B',
        park: '#172536',
        residential: '#162033',
        water: '#0B223D',
        waterway: '#163961',
        stateBorder: '#475E7B',
        countryBorder: '#64748B',
        motorway: '#3B5272',
        motorwayCasing: '#1E293B',
        majorRoad: '#283850',
        cityText: '#E2E8F0',
        cityHalo: '#0B1120',
        townText: '#CBD5E1',
        stateText: '#94A3B8',
        stateHalo: '#0B1120',
        countryText: '#CBD5E1',
        waterText: '#5F8BB5',
      }
    : {
        land: '#F4F6F4',
        park: '#DCEAD7',
        residential: '#EAECEF',
        water: '#B4D2E7',
        waterway: '#89B6D6',
        stateBorder: '#8D9BAE',
        countryBorder: '#475569',
        motorway: '#D9B47E',
        motorwayCasing: '#B88F54',
        majorRoad: '#CBD5E1',
        cityText: '#1E293B',
        cityHalo: '#FFFFFF',
        townText: '#475569',
        stateText: '#64748B',
        stateHalo: '#F4F6F4',
        countryText: '#334155',
        waterText: '#3E6C94',
      };

  const enhancedLayers: LayerSpecification[] = (style.layers || []).map((origLayer) => {
    const layer = cloneLayer(origLayer);
    const id = layer.id;

    // Land, terrain & water
    if (id === 'background' && layer.type === 'background') {
      layer.paint = { ...(layer.paint as GenericPaint), 'background-color': palette.land };
    } else if ((id === 'park' || id === 'landuse_park' || id === 'park_nature_reserve') && layer.type === 'fill') {
      layer.minzoom = Math.min(layer.minzoom ?? 0, 3);
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'fill-color': palette.park,
        'fill-opacity': isDark ? 0.65 : 0.75,
      };
    } else if (id === 'landuse_residential' && layer.type === 'fill') {
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'fill-color': palette.residential,
        'fill-opacity': 0.5,
      };
    } else if (id === 'water' && layer.type === 'fill') {
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'fill-color': palette.water,
        'fill-antialias': true,
      };
    } else if (id === 'waterway' && layer.type === 'line') {
      layer.minzoom = Math.min(layer.minzoom ?? 0, 3);
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.waterway,
      };
    }

    // State & Country boundaries (OpenFreeMap Positron sets boundary_3 minzoom: 8; lower to 3)
    if ((id === 'boundary_3' || id === 'boundary_state') && layer.type === 'line') {
      layer.minzoom = 3;
      if (id === 'boundary_state' && layer['source-layer'] === 'boundaries') {
        // Fix CARTO's macroregion filter so US admin_level=4 states appear at z3+
        layer.filter = ['==', ['get', 'kind_detail'], 4];
      }
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.stateBorder,
        'line-opacity': 0.85,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.85, 6, 1.3],
        'line-dasharray': [3, 2],
      };
    } else if (
      (id === 'boundary_2' ||
        id === 'boundary_country_z0-4' ||
        id === 'boundary_country_z5-' ||
        id === 'boundary_country_inner') &&
      layer.type === 'line'
    ) {
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.countryBorder,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.25, 6, 1.8],
      };
    }

    // Major US Interstate & Highway networks visible at national zoom (z3+)
    if (
      (id === 'highway_motorway_subtle' || id === 'road_mot_case_noramp') &&
      layer.type === 'line'
    ) {
      layer.minzoom = 3;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.motorway,
        'line-opacity': isDark ? 0.88 : 0.85,
        'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 5, 1.2, 8, 2.2],
      };
    } else if (
      (id === 'highway_motorway_inner' || id === 'road_mot_fill_noramp') &&
      layer.type === 'line'
    ) {
      layer.minzoom = 5;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.motorway,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.1, 8, 2.2, 12, 4.5],
      };
    } else if (id === 'highway_motorway_casing' && layer.type === 'line') {
      layer.minzoom = 5;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.motorwayCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.0, 8, 3.4, 12, 6.2],
      };
    } else if (
      (id === 'highway_major_subtle' || id === 'road_trunk_case_noramp') &&
      layer.type === 'line'
    ) {
      layer.minzoom = 4;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'line-color': palette.majorRoad,
        'line-opacity': isDark ? 0.7 : 0.75,
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.55, 7, 1.0, 10, 1.8],
      };
    } else if (id === 'highway-shield-us-interstate' && layer.type === 'symbol') {
      layer.minzoom = 6;
    } else if (id === 'highway_name_motorway' && layer.type === 'symbol') {
      layer.minzoom = 6;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.stateText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1.2,
      };
    } else if (id === 'highway_name_other' && layer.type === 'symbol') {
      layer.minzoom = 11;
    }

    // Major Cities, Capitals & State Labels
    if (
      (id === 'label_city' ||
        id === 'label_city_capital' ||
        id === 'place_city' ||
        id === 'place_city_large' ||
        id === 'place_city_dot_r2') &&
      layer.type === 'symbol'
    ) {
      layer.minzoom = 3;
      layer.layout = {
        ...(layer.layout as GenericLayout),
        visibility: 'visible',
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10.5, 5, 12, 8, 13.5],
      };
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.cityText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1.4,
      };
    } else if ((id === 'label_town' || id === 'place_town') && layer.type === 'symbol') {
      layer.minzoom = 6;
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.townText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1.2,
      };
    } else if (
      (id === 'label_village' ||
        id === 'place_village' ||
        id === 'label_other' ||
        id === 'place_suburb' ||
        id === 'place_other') &&
      layer.type === 'symbol'
    ) {
      layer.minzoom = Math.max(layer.minzoom ?? 0, 8);
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.townText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1,
      };
    } else if ((id === 'label_state' || id === 'place_state') && layer.type === 'symbol') {
      layer.minzoom = 3.5;
      layer.maxzoom = 9;
      layer.layout = {
        ...(layer.layout as GenericLayout),
        visibility: 'visible',
        'text-size': ['interpolate', ['linear'], ['zoom'], 3.5, 9.5, 6, 11.5],
      };
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.stateText,
        'text-halo-color': palette.stateHalo,
        'text-halo-width': 1.2,
      };
    } else if (
      (id === 'label_country_1' ||
        id === 'label_country_2' ||
        id === 'place_country_major' ||
        id === 'place_country_minor' ||
        id === 'place_country_other' ||
        id === 'place_country_1') &&
      layer.type === 'symbol'
    ) {
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.countryText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1.5,
      };
    } else if (
      (id === 'water_name' ||
        id === 'water_name_point_label' ||
        id === 'water_name_line_label') &&
      layer.type === 'symbol'
    ) {
      layer.paint = {
        ...(layer.paint as GenericPaint),
        'text-color': palette.waterText,
        'text-halo-color': palette.cityHalo,
        'text-halo-width': 1.1,
      };
    }

    return layer;
  });

  return {
    ...style,
    layers: enhancedLayers,
  };
}

/**
 * Idempotently creates and restyles custom HaulCast corridor weather and
 * route sources & layers. Safe to call across repeated MapLibre `style.load` events.
 */
export function ensureCustomSourcesAndLayers(map: MapLibreMap, theme: ResolvedTheme) {
  const isDark = theme === 'dark';

  const sourceIds = [
    'corridor-heatmap',
    'corridor-unknown',
    'route-outlines',
    'route-segments',
    'route-checkpoints',
  ] as const;

  for (const id of sourceIds) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'geojson', data: EMPTY_FC });
    }
  }

  if (!map.getLayer('corridor-heatmap-layer')) {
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
          isDark ? 0.34 : 0.3,
          1,
          isDark ? 0.52 : 0.46,
          2,
          isDark ? 0.64 : 0.58,
          3,
          isDark ? 0.74 : 0.68,
          4,
          isDark ? 0.84 : 0.78,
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
  } else {
    map.setPaintProperty('corridor-heatmap-layer', 'circle-opacity', [
      'match',
      ['get', 'risk'],
      0,
      isDark ? 0.34 : 0.3,
      1,
      isDark ? 0.52 : 0.46,
      2,
      isDark ? 0.64 : 0.58,
      3,
      isDark ? 0.74 : 0.68,
      4,
      isDark ? 0.84 : 0.78,
      0.3,
    ]);
  }

  if (!map.getLayer('corridor-hazard-dots-layer')) {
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
        'circle-opacity': 0.82,
      },
    });
  }

  if (!map.getLayer('corridor-unknown-layer')) {
    map.addLayer({
      id: 'corridor-unknown-layer',
      type: 'circle',
      source: 'corridor-unknown',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4, 9, 6.5],
        'circle-color': isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.22)',
        'circle-stroke-color': isDark ? '#94A3B8' : '#475569',
        'circle-stroke-width': 1.25,
      },
    });
  } else {
    map.setPaintProperty(
      'corridor-unknown-layer',
      'circle-stroke-color',
      isDark ? '#94A3B8' : '#475569'
    );
  }

  if (!map.getLayer('route-outlines-unselected-layer')) {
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
        'line-color': isDark ? '#94A3B8' : '#475569',
        'line-width': 5.5,
        'line-opacity': isDark ? 0.55 : 0.5,
        'line-dasharray': [2, 1.5],
      },
    });
  } else {
    map.setPaintProperty(
      'route-outlines-unselected-layer',
      'line-color',
      isDark ? '#94A3B8' : '#475569'
    );
  }

  if (!map.getLayer('route-outlines-selected-layer')) {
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
        'line-color': isDark ? '#F1F5F9' : '#0F172A',
        'line-width': 10,
        'line-opacity': isDark ? 0.88 : 0.92,
      },
    });
  } else {
    map.setPaintProperty(
      'route-outlines-selected-layer',
      'line-color',
      isDark ? '#F1F5F9' : '#0F172A'
    );
  }

  if (!map.getLayer('route-segments-layer')) {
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
        'line-opacity': ['case', ['get', 'isSelected'], 0.98, 0.74],
      },
    });
  }

  if (!map.getLayer('route-checkpoints-layer')) {
    map.addLayer({
      id: 'route-checkpoints-layer',
      type: 'circle',
      source: 'route-checkpoints',
      paint: {
        'circle-radius': ['case', ['get', 'isFocused'], 8.5, 5.5],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': [
          'case',
          ['get', 'isFocused'],
          isDark ? '#F8FAFC' : '#0F172A',
          isDark ? '#0F172A' : '#FFFFFF',
        ],
        'circle-stroke-width': ['case', ['get', 'isFocused'], 2.5, 1.75],
      },
    });
  } else {
    map.setPaintProperty('route-checkpoints-layer', 'circle-stroke-color', [
      'case',
      ['get', 'isFocused'],
      isDark ? '#F8FAFC' : '#0F172A',
      isDark ? '#0F172A' : '#FFFFFF',
    ]);
  }
}
