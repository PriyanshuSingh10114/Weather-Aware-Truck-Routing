import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  analyzeRoutes,
  fetchCorridorForecast,
  fetchHealth,
} from '../services/api';
import type {
  CorridorForecastResponse,
  RouteAnalysisResponse,
  RouteAnalyzeRequest,
} from '../types/routing';

export function useBackendHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useAnalyzeRoutesMutation() {
  const abortControllerRef = useRef<AbortController | null>(null);

  return useMutation<RouteAnalysisResponse, Error, RouteAnalyzeRequest>({
    mutationFn: async (request) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      return analyzeRoutes(request, controller.signal);
    },
  });
}

export function useCorridorForecastQuery(
  analysisId: string | null,
  loadWeightLb: number | null,
  fallbackPolylines?: [number, number][][]
) {
  return useQuery<CorridorForecastResponse, Error>({
    queryKey: ['corridor-forecast', analysisId, loadWeightLb],
    queryFn: ({ signal }) => {
      if (!analysisId || loadWeightLb === null) {
        throw new Error('Missing analysis context.');
      }
      return fetchCorridorForecast(analysisId, loadWeightLb, fallbackPolylines, signal);
    },
    enabled: Boolean(analysisId && loadWeightLb !== null),
    staleTime: 10 * 60_000,
    retry: 1,
  });
}
