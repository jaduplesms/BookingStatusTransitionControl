# PR Checklist — BookingStatusTransitionControl

## General

- [ ] Control compiles without errors (`npm run build`)
- [ ] All unit tests pass (`npm test`)
- [ ] ESLint reports no errors (`npm run lint`)
- [ ] `ControlManifest.Input.xml` declares `value` (Lookup.Simple), `transitionTable`, `fromStateFieldName`, `toStateFieldName`
- [ ] Control version in manifest is updated if this is a revision

## PCF Lifecycle

- [ ] `init` is lightweight (container setup + one delegated event listener only)
- [ ] `updateView` reads properties, validates, then starts async WebAPI fetch
- [ ] `updateView` uses generation counter to prevent stale async renders
- [ ] `updateView` skips redundant re-renders when inputs haven't changed
- [ ] `getOutputs` returns selected BookingStatus lookup value
- [ ] `destroy` removes event listener, clears DOM, nulls all references

## Business Logic

- [ ] No lookup value → shows "No status"
- [ ] Missing config (transition table, from field, or to field blank) → shows current status label only
- [ ] No matching transition record → shows from-state only
- [ ] Multiple matching from-state records → error: "Too many matching from status in the {tableName}"
- [ ] To-states > 3 → error: "Too many To States provided"
- [ ] Unmatched state name → error: "Matching state not found for {name}"
- [ ] WebAPI failure → error: "Failed to load booking statuses"
- [ ] Button click updates bound lookup, calls `notifyOutputChanged()`, and auto-saves the form
- [ ] Auto-save via `Xrm.Page.data.save()` — fails silently if Xrm is unavailable
- [ ] Selected button gets `--selected` visual treatment; previous selection is cleared

## UI / UX

- [ ] From-state renders as non-interactive pill with "CURRENT" badge
- [ ] To-state buttons use `msdyn_statuscolor` as background color
- [ ] Text color auto-adjusts for contrast (white on dark, black on light)
- [ ] `msdyn_imageurl` displayed as 26px icon; graceful fallback if URL 404s
- [ ] Buttons meet 48px minimum touch target height (Apple HIG)
- [ ] Layout is horizontal flex with wrapping for narrow screens
- [ ] `-webkit-tap-highlight-color: transparent` for clean mobile taps

## Offline / Field Service Mobile

- [ ] Uses `context.webAPI.retrieveMultipleRecords` (offline-compatible)
- [ ] `bookingstatus` entity documented as requiring inclusion in Mobile Offline Profile
- [ ] Custom transition table documented as requiring inclusion in Mobile Offline Profile
- [ ] No external service calls (`external-service-usage` is `false`)
- [ ] Graceful error rendering when data isn't synced
- [ ] Lookup value update works with offline sync
- [ ] Auto-save works offline (`Xrm.Page.data.save()` queues for sync)

## Packaging & Deployment

- [ ] `pac pcf push` succeeds against a dev environment
- [ ] Build output is in `out/controls/BookingStatusTransitionControl/`
- [ ] `.pcfproj` and `.pcproj` are present and valid
- [ ] `package.json` includes `pcf-scripts` and `pcf-start` in devDependencies
- [ ] `npm start` launches the test harness

## Code Quality

- [ ] TypeScript strict mode enabled
- [ ] No `any` types in control source (except `window as any` for Xrm access)
- [ ] No `console.log` in production code
- [ ] CSS uses scoped class names (`bst-*`)
- [ ] Event listener properly cleaned up via delegation pattern

## Documentation

- [ ] `README.md` includes form configuration instructions
- [ ] `README.md` documents all input properties and validation rules
- [ ] `README.md` includes offline notes and Microsoft Learn citations
