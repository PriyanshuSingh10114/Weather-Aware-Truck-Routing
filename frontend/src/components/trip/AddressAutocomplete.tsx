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
  selected: GeocodingResult | null;
  onSelect: (location: GeocodingResult | null) => void;
  error?: string;
}

export function AddressAutocomplete({
  id,
  label,
  placeholder,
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
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
          {label}
        </label>
        {selected && (
          <span className="font-mono text-[10px] text-slate-500">
            {selected.latitude.toFixed(3)}, {selected.longitude.toFixed(3)}
          </span>
        )}
      </div>

      <div className="relative">
        <MapPin
          className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400"
          aria-hidden="true"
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
          className={`w-full rounded-lg border bg-white py-2 pl-8 pr-8 text-sm text-slate-900 placeholder-slate-400 shadow-sm transition focus:outline-none focus:ring-2 ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
          }`}
        />

        <div className="absolute right-2 top-2 flex items-center">
          {isFetching ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-label="Searching" />
          ) : (
            inputValue && (
              <button
                type="button"
                onClick={handleClear}
                aria-label={`Clear ${label}`}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )
          )}
        </div>
      </div>

      {isOpen && shouldFetch && (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {fetchError ? (
            <div className="px-3 py-2 text-xs text-red-600">
              {(fetchError as Error).message || 'Geocoding lookup failed.'}
            </div>
          ) : isFetching && results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">Searching locations...</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">
              No matching locations found. Try adding state or ZIP.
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
                className={`flex w-full items-start justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  idx === activeIndex ? 'bg-blue-50 text-blue-900' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="font-medium">{item.label}</span>
                {item.timezone && (
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                    {item.utc_offset || item.timezone}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}

      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
