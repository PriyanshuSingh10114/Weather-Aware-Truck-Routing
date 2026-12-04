import { useQuery } from '@tanstack/react-query';
import { Loader2, MapPin, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { searchGeocode } from '../../services/api';
import type { GeocodingResult } from '../../types/routing';

interface AddressAutocompleteProps {
  id: string;
  label: string;
  placeholder: string;
  variant?: 'origin' | 'destination';
  selected: GeocodingResult | null;
  onSelect: (location: GeocodingResult | null) => void;
  error?: string;
}

export function AddressAutocomplete({
  id,
  label,
  placeholder,
  variant = 'origin',
  selected,
  onSelect,
  error,
}: AddressAutocompleteProps) {
  const [inputValue, setInputValue] = useState(selected?.label ?? '');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setInputValue(selected?.label ?? '');
  }, [selected]);

  const debouncedQuery = useDebouncedValue(inputValue.trim(), 300);
  const shouldFetch =
    isOpen &&
    debouncedQuery.length >= 2 &&
    (!selected || debouncedQuery !== selected.label);

  const { data, isFetching, error: fetchError } = useQuery({
    queryKey: ['geocode', debouncedQuery],
    queryFn: ({ signal }) => searchGeocode(debouncedQuery, signal),
    enabled: shouldFetch,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const results = data?.results ?? [];

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelect = (item: GeocodingResult) => {
    onSelect(item);
    setInputValue(item.label);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleClear = () => {
    onSelect(null);
    setInputValue('');
    setIsOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-hc-text">
          {label}
        </label>
        {selected && (
          <span className="font-mono text-[11px] text-hc-muted tabular-nums">
            {selected.latitude.toFixed(2)}, {selected.longitude.toFixed(2)}
          </span>
        )}
      </div>

      <div className="relative">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 rounded-full ${
            variant === 'origin'
              ? 'h-2.5 w-2.5 border-2 border-hc-text bg-hc-surface'
              : 'h-2.5 w-2.5 bg-hc-accent ring-[3px] ring-hc-accent/20'
          }`}
        />
        <input
          id={id}
          type="text"
          value={inputValue}
          placeholder={placeholder}
          autoComplete="off"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            const nextVal = e.target.value;
            setInputValue(nextVal);
            setIsOpen(true);
            setActiveIndex(-1);
            if (selected && nextVal !== selected.label) {
              onSelect(null);
            }
          }}
          onKeyDown={(e) => {
            if (!isOpen || results.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % results.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
            } else if (e.key === 'Enter' && activeIndex >= 0) {
              e.preventDefault();
              handleSelect(results[activeIndex]);
            } else if (e.key === 'Escape') {
              setIsOpen(false);
            }
          }}
          className={`h-10 w-full rounded-lg border bg-hc-surface pl-9 pr-9 text-[13px] text-hc-text placeholder:text-hc-muted transition focus:outline-none focus:ring-2 ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200 dark:focus:ring-red-900/50'
              : 'border-hc-border hover:border-hc-border-strong focus:border-hc-accent focus:ring-hc-accent/20'
          }`}
        />

        <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center">
          {isFetching ? (
            <Loader2 className="h-4 w-4 animate-spin text-hc-accent" aria-label="Searching" />
          ) : (
            inputValue && (
              <button
                type="button"
                onClick={handleClear}
                aria-label={`Clear ${label}`}
                className="flex h-6 w-6 items-center justify-center rounded-md text-hc-muted transition hover:bg-hc-elevated hover:text-hc-text"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )
          )}
        </div>
      </div>

      {isOpen && shouldFetch && (
        <div
          role="listbox"
          className="hc-scroll absolute left-0 right-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-hc-border bg-hc-surface p-1 shadow-float"
        >
          {fetchError ? (
            <div className="px-3 py-2.5 text-xs text-red-700 dark:text-red-300">
              {(fetchError as Error).message || 'Unable to reach location search.'}
            </div>
          ) : isFetching && results.length === 0 ? (
            <div className="space-y-2 px-3 py-2.5">
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-hc-elevated" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-hc-elevated" />
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-hc-muted">
              No matches found. Try adding state or postal code.
            </div>
          ) : (
            results.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIndex}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(item);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                  idx === activeIndex
                    ? 'bg-hc-accent-soft text-hc-text'
                    : 'text-hc-text hover:bg-hc-elevated'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <MapPin
                    className={`h-3.5 w-3.5 shrink-0 ${
                      idx === activeIndex ? 'text-hc-accent' : 'text-hc-muted'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium">{item.label}</span>
                </span>
                {item.timezone && (
                  <span className="shrink-0 rounded-md bg-hc-elevated px-1.5 py-0.5 font-mono text-[10px] font-medium text-hc-muted">
                    {item.utc_offset || item.timezone}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}

      {error && <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
