# Intelligent Route Optimizer

A browser-only feasibility prototype for planning a trip with 1–10 destinations. Compare the original sequence with fastest, distance-based or lowest-cost, and balanced alternatives. Demo mode runs with simulated San Francisco fixtures and makes no provider API requests. Live mode uses credentials supplied in the app.

## Architecture

React, TypeScript, Vite and Tailwind render the workspace. Leaflet displays road geometry and available incidents, weather samples, and toll sections. API adapters call TomTom, Google Routes, and OpenWeather directly from the browser. A Web Worker searches destination sequences using a directed road-routing matrix. Provider fetches and detailed re-evaluation are asynchronous. Hosting is static GitHub Pages. OpenStreetMap tiles are attributed on the map and requested on demand under the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

## Seven optimization parameters

| Parameter | Source and method |
| --- | --- |
| Travel duration | TomTom traffic-aware travel time per leg, updated at the candidate’s estimated leg departure. Journey time includes waiting and service. |
| Real-time traffic | TomTom delay, no-traffic baseline, and available incidents. Scoring uses the highest per-leg delay concentration as a residual risk indicator rather than adding total delay again. |
| Distance | TomTom driving metres and route polylines. Alternative distances are shown when supplied by TomTom. |
| Road closures | TomTom Traffic Incident geometry is compared to the route with a 22 m tolerance and overlapping time windows. A reported intersecting closure blocks that path. TomTom routing alternatives are checked against the feed. Missing or future feed coverage remains unverified. |
| Tolls | Google Routes requests toll estimates and a high-quality polyline. Pricing is accepted only for a closely matching road path, supported car travel, one currency, and covered toll-bearing legs. TomTom toll sections remain visible when pricing is unavailable. |
| Weather | OpenWeather current conditions and 3-hour, five-day forecasts. Candidate legs are sampled at predicted passage times. Rain, visibility, wind and severe condition codes inform the configurable risk score. |
| Priority | Weighted arrival and soft deadline penalties, with larger weights for critical and high-priority stops. Mandatory deadlines disqualify a candidate. |

The search combines priority-aware nearest neighbor, 2-opt, swap and relocate moves. With six or fewer movable stops, it also tests all matrix permutations before shortlisting. Detailed routing evaluates only shortlisted orders. The shortlist is heuristic with respect to time-dependent and external metrics. A fixed final destination and a return to the start are mutually exclusive. The original sequence stays in input order, so it can display a fixed-end violation.

Default weights are 30% duration, 15% traffic concentration, 15% distance, 10% toll, 10% weather and 20% priority. Balanced ranking normalizes supported columns against the largest observed value in the comparison and uses only evidence comparable across its eligible candidates. It exposes the configured weight covered. When available, candidates with an incident check that found no intersection take precedence over candidates with unverified checks. A recent incident check does not establish road safety. If no comparable toll prices are available, the cost result is labeled distance-based. Exact toll amounts are never inferred from distance.

## Provider setup and runtime security

1. In **API Settings**, paste the TomTom key into `TOMTOM_API_KEY`. Enable Search, Routing and Traffic Incidents on the provider account.
2. Enable Google Routes API on a billing-enabled Google Cloud project. Paste its key into `GOOGLE_MAPS_API_KEY`. Google can reject browser clients or restricted keys depending on project setup, and toll coverage varies by region.
3. Paste an activated OpenWeather key that can access Current Weather and 5 Day / 3 Hour Forecast into `OPENWEATHER_API_KEY`.
4. Test each connection in the browser. The settings checks cover TomTom geocoding, Google route computation, and current weather. Use the feasibility report to assess routing, traffic, tolls and forecasts separately.

No key is required for build, tests, deployment, or Demo mode. Runtime keys remain in tab memory and disappear on reload. Requests go only to the relevant provider. Browser credentials remain visible to the person operating that browser and in its network inspector. Use provider restrictions where supported, scoped keys, quotas and billing controls. The debugging panel shows HTTP status, timing, operation and response shape. It excludes URLs, headers, raw error text and credentials.

The browser enforces CORS. Terminal success does not establish iPhone or other browser access. A CORS rejection and a transport failure can look identical to browser JavaScript. If a provider rejects direct browser requests, the affected metric remains unavailable.

## Free-tier controls

No hosting charge is required for the public GitHub Pages site. Provider allowances, API billing rules and quotas vary. Review provider allowances before live testing. The app defaults to one in-flight request and one request start per second across providers, including retries. API Settings lets you reduce the rate, change concurrency, and set the session budget. The rate limit applies to this tab. Other tabs and applications may share the same provider quota.

A fresh Chennai run requires one TomTom Matrix Routing v2 synchronous request for 36 reported cells, including the diagonal. Previously it required 30 individual Routing requests. The app batches live matrices at up to 100 cells per request. A ten-stop plan uses up to two matrix requests instead of 110 directed Routing requests. TomTom counts matrix usage separately. Only shortlisted routes request detailed geometry and related data. For unavailable Matrix Routing access or an unsupported vehicle, the fallback requests routing summaries one at a time. A matrix quota error pauses TomTom instead of switching to pairwise routing. [TomTom synchronous matrix limits](https://docs.tomtom.com/matrix-routing-v2-api/documentation/synchronous-matrix)

The in-memory cache keeps geocoding responses for 15 minutes, valid matrix cells for two minutes, and detailed route traffic for one minute. Matrix cache keys include the directed endpoints, departure time, vehicle, and toll preference. Completed cells can be reused after failure while fresh. Identical in-flight requests share one network call. Retries use exponential backoff with jitter and honor `Retry-After` when exposed to the browser. The client retries at most three times. Long waits, explicit quota exhaustion, or repeated rate limits pause further provider requests. Matrix elements in the dashboard are provider-reported or returned cells. They are not a billing estimate. Avoid large production use of the public OpenStreetMap tile service.

## Local development and tests

Use Node.js 22 or later.

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npx playwright install chromium webkit
npm run test:mobile
npm run build
npm run preview
```

Open the Vite URL at `/intelligent-route-optimizer/`. The app uses hash navigation and the repository base path for assets and workers. Update the Vite base path if the repository is renamed.

## GitHub Pages and automatic CI/CD

On GitHub, open **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**. Confirm Actions are enabled. Push or merge into `main`, or run **Deploy to GitHub Pages** manually from Actions on `main`. Pull requests run lint, type checks, tests and the build. Main runs upload the `dist` directory and deploy using the official Pages actions. The deploy environment and job summary publish the actual site URL. The expected project path is `https://vikashinnamuri.github.io/intelligent-route-optimizer/`.

## Mobile and feasibility testing

1. Open the Pages URL on an iPhone in Safari. Run the demo route, switch alternatives, inspect map markers, scroll the comparison table, and open the timeline. Check portrait and landscape.
2. Switch to Live mode. Configure and test the keys. Add and confirm a starting address and two destinations, using their address search results or manually entered coordinates.
3. Set a near-term departure, add service times, and compare the routes. Add a mandatory deadline and confirm that a violating candidate cannot win.
4. Review the feasibility report and debugging traces. Repeat with a future departure for weather forecast validation and a supported toll corridor for toll-price validation. Look for missing data, geometry mismatch, provider permission errors and published response timestamps. Run with a low request budget to test early termination.

For a reproducible live run, add the runtime keys and click **Load Chennai Test Route**. The preset uses Asia/Kolkata and initializes departure ten minutes ahead. TomTom resolves the six locations. Choose a suggestion if a location has multiple plausible matches. For a custom route, the date fields and timeline use the device’s local time. Stop time windows are optional. The form flags time-window errors, and the completed timeline warns about predicted waits over two hours.

Playwright runs the mobile geocoding and date-control regressions in Chromium and WebKit at iPhone 13 dimensions. These tests use fixture responses and require no API keys. The feasibility report shows live endpoint evidence separately from browser test fixtures.

## Known limitations

Closure checks can miss unreported events and misclassify parallel or grade-separated roads. The current incident feed cannot verify future closures. Weather samples are coarse and the forecast window is limited. Travel durations within a minute of now use the provider’s current departure default. Google prices can be unavailable because its geometry differs from TomTom’s, coverage is missing, or the vehicle is unsupported. Costs exclude fuel and labor. Truck dimensions and commercial restrictions beyond the provider’s default travel mode are outside this POC. Distances come from provider road geometry in Live mode and from simulated geometry in Demo mode. Browser routes use the device’s local time zone for entry and display.
