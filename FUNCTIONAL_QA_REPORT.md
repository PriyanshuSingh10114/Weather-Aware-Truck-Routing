# HaulCast — Functional QA, Bug Fixing & Product Stabilization Report

**Audit Date:** December 4, 2026  
**Scope:** End-to-end source review, live TomTom + Open-Meteo API checks, live Chrome user journeys, cross-timezone & validation edge cases, security/deployment hardening, and regression verification while preserving the approved HaulCast UI and Light/Dark visual system.

---

## 1. Executive Summary & Production Readiness Verdict

**Verdict:** **Ready for public assessment deployment** (subject to documented upstream dependency advisories and free-tier constraints below).

Before stabilization, manually entered trips could fail silently or disable route analysis when the browser timezone differed from the selected origin timezone, autocomplete blur/edit transitions could discard typed text or ignore `Enter` on highlighted suggestions, theme controls exposed an extra `System` option, the HaulCast logo was non-interactive, and Django deployment configuration triggered security warnings.

All identified functional, UX, accessibility, and deployment hardening defects have been resolved and verified after the final edit via automated unit/integration tests, live Chrome end-to-end tests across all 7 US freight corridors, responsive viewport checks, and deployment configuration checks.

---

## 2. Defects Discovered & Fixed

| ID | Severity | Area | Root Cause | Implemented Fix | Files Modified |
|---|---|---|---|---|---|
| **DEF-01** | **Critical** | Custom trip entry & timezones (Phases 1, 7) | Unlike `handleLoadExample`, selecting a manual origin (`onSelect`) left `departureDate` / `departureTime` anchored to the browser timezone (`browserTz`), pushing East Coast departures chosen from West Coast/non-US browsers >2h into the past. Simultaneously, React Hook Form `setValue('origin', ...)` only evaluated field-level `origin` errors while `isValid` evaluated the whole form schema, leaving **Analyze routes** disabled with zero visible validation feedback. | Auto-sync `departureDate` / `departureTime` to `getDefaultDepartureDateTime(loc.timezone)` whenever an unedited schedule changes origin timezone (via selection or swap), run `trigger()` across all cross-field constraints on location/schedule updates, and reject non-existent calendar dates (e.g. `2026-02-30`) in `buildIsoWithTimezone`. | `frontend/src/components/trip/TripPlanningForm.tsx`, `frontend/src/utils/datetime.ts` |
| **DEF-02** | **High** | Address autocomplete interaction (Phase 2) | (1) `activeIndex` initialized to `-1`, so pressing `Enter` without prior `ArrowDown` submitted or ignored the top suggestion; (2) `useEffect([selected])` cleared `inputValue` whenever editing an already-selected address invoked `onSelect(null)`, wiping user edits; (3) `onBlur` attached only to `<input>` ignored focus exiting via the Clear (`X`) button; (4) `option` buttons lacked `tabIndex={-1}`, trapping Tab navigation inside the listbox; (5) `scrollIntoView` needed optional guard (`?.`) for jsdom safety. | Default `activeIndex` to `0` when results load, support `ArrowUp`/`ArrowDown` with `scrollIntoView?.()`, select highlighted item on `Enter`, distinguish user typing (`skipNextNullSyncRef`) from external resets, attach container-level `onBlur` (`e.relatedTarget`) to surface inline `"Select a location from the suggestions list."` hint cleanly, set `tabIndex={-1}` on `<button role="option">`, and focus `<input>` on Clear. | `frontend/src/components/trip/AddressAutocomplete.tsx` |
| **DEF-03** | **High** | Sidebar loading states & scroll behavior (Phases 3, 11) | `.hc-scroll` used default `overflow-anchor: auto`, allowing DOM height swaps during loading/collapse to shift scroll position unexpectedly; loading skeleton consisted of two flat `h-24` boxes unlike actual route cards; `onValidSubmit` / `handleSubmitTrip` lacked `isPending` submission guards; `CheckpointDetailsPanel` filters persisted across brand-new trip analyses. | Added `overflowAnchor: 'none'` on `.hc-scroll`, reset `sidebarScrollRef.scrollTop = 0` cleanly upon transition to results (`isSuccess`), replaced generic boxes with `RouteSkeletonCard`, disabled inputs during `isPending` while guarding double submits + adding fetch timeouts (`28s` analyze/corridor, `12s` geocode, `8s` health), and cleared checkpoint filters when `analysisId` changes. | `frontend/src/App.tsx`, `frontend/src/services/api.ts`, `frontend/src/hooks/useRouteAnalysis.ts`, `frontend/src/components/routes/CheckpointDetailsPanel.tsx` |
| **DEF-04** | **High** | Logo & application reset (Phase 4) | `HaulCastLogo` + `haulcast` wordmark rendered as a static `<div>`, offering no interactive home/reset control. | Converted logo/wordmark into an accessible `<button type="button">` triggering `handleResetApp`: aborts in-flight `/routes/analyze/` calls (`abortAndReset()`), cancels corridor queries, increments epoch counter, resets form (`formResetKey`), map viewport & layer toggles (`mapResetKey`), route selection, checkpoint popup, timeline hour, and errors while preserving theme preference. | `frontend/src/components/layout/TopNav.tsx`, `frontend/src/hooks/useRouteAnalysis.ts`, `frontend/src/components/map/RouteMap.tsx`, `frontend/src/App.tsx` |
| **DEF-05** | **Medium** | Theme switcher simplification (Phase 5) | Exposed a third visible **System theme** radio option instead of strictly two options (Light and Dark). | Removed the visible System button (`Light mode` with Sun, `Dark mode` with Moon), preserved first-visit OS preference detection, and safely migrated legacy `localStorage` `'system'` values in both `index.html` boot script and `theme.ts`. | `frontend/index.html`, `frontend/src/utils/theme.ts`, `frontend/src/hooks/useTheme.tsx`, `frontend/src/components/layout/TopNav.tsx` |
| **DEF-06** | **Medium** | Context-aware Forecast Explorer (Phase 6) | Displayed static `"Select a route pair..."` text prior to corridor load and looped playback past `48h`. Explicitly clarified that 0–48h explorer timeline anchors to latest forecast availability while route cards use checkpoint ETAs. | Added lifecycle-exact guidance (`Select your origin to start planning a trip.`, `Choose your destination to continue.`, `Analyze your routes to unlock the 48-hour forecast.`, `Preparing your route weather forecast...`, `Loading hourly weather conditions...`, `Explore weather conditions over the next 48 hours.`, `Unable to load the weather forecast.` + Retry), stopped playback cleanly at `maxHour` (`+48h`), and kept disabled control tooltips descriptive. | `frontend/src/components/weather/ForecastTimeline.tsx`, `frontend/src/App.tsx` |
| **DEF-07** | **Medium** | Map disabled controls & branding consistency (Phases 10, 11) | `Fit all routes` lacked an explanatory disabled tooltip prior to analysis; `api.ts` network error text still mentioned `RouteShield backend`. | Updated disabled `Fit all routes` `title`/`aria-label` to explain analyzing a trip first and updated frontend client error strings cleanly to `HaulCast backend` without altering backend API routes. | `frontend/src/components/map/RouteMap.tsx`, `frontend/src/services/api.ts` |
| **DEF-08** | **Medium** | Production security headers, CSP & input bounds (Phase 13) | `manage.py check --deploy` reported 5 warnings (`W003`, `W004`, `W008`, `W009`, `W016`, `W018` in dev), serializer accepted unvalidated arbitrary `timezone` strings and unbounded polyline array lengths, and `vercel.json` lacked security headers/CSP. | Added `CsrfViewMiddleware`, `SECURE_SSL_REDIRECT`, HSTS (`31536000s`), `SECURE_REFERRER_POLICY`, `CSRF_COOKIE_SECURE`, `SESSION_COOKIE_SECURE` under `if not DEBUG:`, `DATA_UPLOAD_MAX_MEMORY_SIZE=2MB`, `ZoneInfo` timezone validation + `max_length=5000` polyline bound in `serializers.py`, and security headers + MapLibre-compatible CSP in `vercel.json`. | `backend/config/settings.py`, `backend/routing/serializers.py`, `frontend/vercel.json` |

---

## 3. Custom-Trip Live API & Browser Verification Results

All 7 requested manual US freight corridors were entered directly via live autocomplete search, keyboard `Enter` selection, and route analysis against live Django (`TomTom Search v2` + `TomTom Truck Routing v1` + `Open-Meteo Forecast API`) in headless Chrome (`qa_full_journey.mjs`):

| # | Corridor | Origin Timezone | Route Cards Returned | Live E2E Response Latency | Status |
|---|---|---|---|---|---|
| 1 | New York, NY → Boston, MA (submitted from `America/Los_Angeles` browser) | `America/New_York` | 3 routes | 7,885 ms | Pass |
| 2 | Seattle, WA → Portland, OR (via Edit trip & reanalysis) | `America/Los_Angeles` | Verified | Included in journey | Pass |
| 3 | Los Angeles, CA → San Francisco, CA | `America/Los_Angeles` | 3 routes | 7,447 ms | Pass |
| 4 | Dallas, TX → Houston, TX | `America/Chicago` | 3 routes | 11,554 ms | Pass |
| 5 | Denver, CO → Salt Lake City, UT | `America/Denver` | 3 routes | 6,804 ms | Pass |
| 6 | Chicago, IL → Minneapolis, MN | `America/Chicago` | 3 routes | 7,628 ms | Pass |
| 7 | Chicago, IL → Detroit, MI (plus Example trip verification) | `America/Chicago` | 3 routes | 17,399 ms | Pass |

**Direct Backend Integration Probe (`task-1402`):** All 7 corridors also returned HTTP `200`, `routes=3`, and exact destination timezones (`America/Detroit` on Chicago → Detroit).

---

## 4. Regression Testing & Quality Checks (Post-Final Edit)

| Check | Command | Result |
|---|---|---|
| Frontend ESLint | `npm --prefix frontend run lint` | Passed (0 errors) |
| Frontend Vitest Unit Suite | `npm --prefix frontend run test` | **15 passed** in `dashboard.test.tsx` (1 test file) |
| Frontend TypeScript + Vite Build | `npm --prefix frontend run build` | Passed (`tsc -b && vite build`, exit 0) |
| Backend Ruff Linter | `backend\.venv\Scripts\ruff.exe check backend` | Passed (`All checks passed!`) |
| Backend Pytest Suite | `backend\.venv\Scripts\python.exe -m pytest backend -v` | **72 passed** (including invalid timezone & oversized polyline tests) |
| Django Production Deployment Check | `DJANGO_DEBUG=False` + 64-char `DJANGO_SECRET_KEY` + `manage.py check --deploy` | **0 issues** (`System check identified no issues (0 silenced).`) |
| Live Chrome 15-Journey E2E (`qa_full_journey.mjs`) | Headless Chrome against Vite `:5174` + Django `:8001` | **26/26 assertions passed**, `[]` console errors, `[]` page errors |
| Responsive Viewports (Dark & Light) | `1440×900`, `1280×760`, `768×1024`, `390×844` | `scrollWidth <= clientWidth` (0 horizontal overflow) |

---

## 5. Security & Dependency Scan Findings

- **Backend (`uv tool run pip-audit -r backend/requirements.txt`):**
  - Found **7 advisories in 2 pinned package ranges**:
    - `djangorestframework 3.15.2` (`PYSEC-2026-3827`, `PYSEC-2026-3828`, `CVE-2026-114136`, `CVE-2026-114137`, `CVE-2026-114138`; fixes in `>=3.17.2` / `3.18.2`).
    - `pytest 8.4.2` dev/test runner (`PYSEC-2026-1845`; fix in `>=9.0.3`).
  - `Django 5.2.20`, `httpx`, `gunicorn`, `whitenoise`, and `django-cors-headers` reported 0 advisories. Passing `pip-audit` does not guarantee complete security.
- **Frontend (`npm --prefix frontend audit`):**
  - Reported **8 vulnerabilities (3 moderate, 2 high, 3 critical)** tied to major upgrades suggested only via `--force`:
    - `maplibre-gl` (`GHSA-jrc7-96c5-q579`; `package.json` declares `^4.7.1`, `node_modules` currently has `6.20.0`, fix referenced `>=5.24.1` / `6.21.0`). **Mitigation:** HaulCast sanitizes popup content with explicit `escapeHtml()` before rendering and does not pass untrusted style expressions into MapLibre's DOM sanitizer.
    - `zod` (`GHSA-mrhx-c7xc-m3w5`; `node_modules` has `4.6.7`, constrained form payloads only).
    - `vitest` / `@vitest/mocker` / `tinypool` / `esbuild` (dev/test-only dependencies).
  - *Left `frontend/package.json`, `frontend/package-lock.json`, and `backend/.env.example` untouched per assessment instructions.*
- **Secrets & Runtime Hardening:** Confirmed `backend/.env` and `frontend/.env` are gitignored, `TOMTOM_API_KEY` stays strictly server-side, `httpx`/`httpcore` logs are suppressed at `WARNING` to prevent URL query key leakage, and no hardcoded coordinates or mock shortcuts remain in production code.

---

## 6. Performance Measurements & Remaining Limitations

- **Client-Side Timeline Performance:** Scrubbing `+0h → +48h` and Play/Pause playback executed with **`0` backend API calls** during verification.
- **Initial & Analysis Latencies:** Live Chrome E2E round-trips for custom TomTom + Open-Meteo analyses ranged between **6.8s and 17.4s** depending on corridor length and upstream alternative-route fan-out (secondary avoid-toll & eco queries).
- **Remaining Limitations:**
  1. **Timeline Reference Anchor:** The `0–48h` Forecast Explorer is anchored to Open-Meteo's latest forecast reference time (live conditions window), whereas route cards and checkpoint details evaluate weather at each checkpoint's exact departure-based ETA (`segment_spans` or `distance_proportional` up to the 6-day / 144h window).
  2. **Provider Throughput & Quotas:** Availability and route alternative counts depend on TomTom Search/Routing and Open-Meteo rate limits/timeouts; when fewer than 3 distinct corridors exist, HaulCast transparently displays actual provider count without fabricating synthetic routes.
  3. **Render/Vercel Cold Starts & Cache:** Render free tier uses process-local `LocMemCache` and may incur cold-start latency on initial wake.
