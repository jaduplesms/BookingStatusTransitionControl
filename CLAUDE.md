# BookingStatusTransitionControl

## What this is
A **Power Apps Component Framework (PCF)** control for Dynamics 365 Field Service Mobile. It renders the current booking status as a pill and valid next statuses as colored tap buttons, enabling one-tap status transitions on mobile devices.

## How it works
1. Binds to a `Lookup.Simple` property (`value`) pointing at a `bookingstatus` record.
2. Three configurable `SingleLine.Text` input properties specify the custom transition table name (`transitionTable`), the from-state field (`fromStateFieldName`), and the comma-separated to-state field (`toStateFieldName`).
3. On `updateView`, the control queries the transition table via `context.webAPI.retrieveMultipleRecords` to find valid next statuses, then queries `bookingstatus` for display metadata (name, image URL, status color).
4. Renders: **[Current Status pill] -> [Button per valid next status]**.
5. On button click: sets the output lookup value, calls `notifyOutputChanged()`, triggers `Xrm.Page.data.save()`, and immediately re-fetches transitions for the newly selected status.

## Key constraints
- Max **3 to-states** per from-state (enforced with error).
- Exactly **1 transition record** must match per from-state (>1 = ambiguous config error).
- Uses **generation counter** (`_renderGeneration`) to discard stale async renders.
- Composite render key skips redundant re-renders when inputs haven't changed.
- Works **offline** if entities are in the Mobile Offline Profile (WebAPI offline support).

## Project structure
```
BookingStatusTransitionControl/
  ControlManifest.Input.xml   # PCF manifest (properties, features, resources)
  index.ts                     # Main control class (~565 lines)
  css/BookingStatusTransitionControl.css  # Fluent-styled CSS
  generated/ManifestTypes.d.ts # Auto-generated types from manifest
tests/
  BookingStatusTransitionControl.test.ts  # Jest tests (~845 lines, jsdom)
```

## Build & test commands
```bash
npm run build          # pcf-scripts build
npm run rebuild        # pcf-scripts rebuild
npm run start          # pcf-scripts start (test harness)
npm run start:watch    # pcf-scripts start watch
npm test               # jest --config jest.config.js
npm run lint           # pcf-scripts lint
npm run lint:fix       # pcf-scripts lint fix
npm run refreshTypes   # pcf-scripts refreshTypes (regenerate ManifestTypes.d.ts)
```

## Tech stack
- **TypeScript** 4.9 with strict mode
- **PCF** (pcf-scripts v1, Microsoft.PowerApps.MSBuild.Pcf)
- **Jest** 29 + ts-jest + jsdom for unit tests
- **ESLint** with `@typescript-eslint` and `@microsoft/power-apps` plugins
- No React/Angular - pure DOM manipulation

## Testing patterns
- `createMockContext()` helper builds a typed mock `ComponentFramework.Context<IInputs>` with configurable WebAPI responses
- `flushPromises()` (two microtask ticks) settles sequential async WebAPI calls
- `window.Xrm` is mocked in `beforeEach` / cleaned in `afterEach` for auto-save tests
- Coverage collected from `BookingStatusTransitionControl/**/*.ts` excluding `generated/`

## CSS conventions
- All classes prefixed `bst-` (Booking Status Transition)
- Fluent UI design language (Segoe UI, Fluent colors, 48px min touch targets)
- Color utilities in index.ts: `_normalizeColor`, `_getContrastColor`, `_hexToRgba`

## Deployment
- `.pcfproj` + `.pcproj` files for MSBuild-based packaging into a Dataverse solution
- Output goes to `out/controls/`
- Solution wrapper project: `BookingStatusTransitionControl.pcproj`

## Entity references
- `bookingstatus` - Dynamics 365 system entity (fields: `bookingstatusid`, `name`, `msdyn_imageurl`, `msdyn_statuscolor`)
- Custom transition table (configurable, e.g. `jdp_bookingstatustransition`) with from-state and to-state fields
