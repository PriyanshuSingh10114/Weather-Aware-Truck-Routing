import { useQuery } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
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
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={id} className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
          {label}
        </label>
        {selected && (
          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
            {selected.latitude.toFixed(2)}, {selected.longitude.toFixed(2)}
          </span>
        )}
      </div>

      <div className="relative">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 rounded-full ${
            variant === 'origin'
              ? 'h-2.5 w-2.5 border-2 border-[#101C2C] bg-white'
              : 'h-2.5 w-2.5 bg-[#0D9488] ring-2 ring-[#0D9488]/20'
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
          className={`h-9 w-full rounded-lg border bg-white pl-8 pr-8 text-[13px] text-[#0F172A] placeholder-slate-400 transition focus:outline-none focus:ring-2 ${
            error
              ? 'border-red-400 focus:border-red-500 focus:ring-red-200'
              : 'border-[#E2E8F0] hover:border-[#CBD5E1] focus:border-[#0D9488] focus:ring-[#0D9488]/20'
          }`}
        />

        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center">
          {isFetching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" aria-label="Searching" />
          ) : (
            inputValue && (
              <button
                type="button"
                onClick={handleClear}
                aria-label={`Clear ${label}`}
                className="flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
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
          className="absolute left-0 right-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white py-1 shadow-float"
        >
          {fetchError ? (
            <div className="px-3 py-2.5 text-xs text-red-700">
              {(fetchError as Error).message || 'Unable to reach location search.'}
            </div>
          ) : isFetching && results.length === 0 ? (
            <div className="space-y-1.5 px-3 py-2">
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-[#64748B]">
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
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  idx === activeIndex
                    ? 'bg-[#F0FDFA] text-[#101C2C]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="truncate font-medium">{item.label}</span>
                {item.timezone && (
                  <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-[#64748B]">
                    {item.utc_offset || item.timezone}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}

      {error && <p className="mt-1 text-[11px] font-medium text-red-600">{error}</p>}
    </div>
  );
}
