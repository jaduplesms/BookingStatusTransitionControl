# BookingStatusTransitionControl — PCF Control

A Power Apps Component Framework (PCF) control that renders **booking status transitions as horizontal, one-tap buttons** for technicians using **Dynamics 365 Field Service Mobile** (model-driven, offline-first).

## What It Does

Instead of the standard lookup dropdown, this control displays:

1. **Current status** ("from" state) as a non-interactive pill with a "CURRENT" badge, colored by the status's `msdyn_statuscolor` and showing its `msdyn_imageurl` icon.
2. **Arrow separator** indicating direction of transition.
3. **Up to 3 transition buttons** ("to" states) — large, finger-friendly, each colored by their `msdyn_statuscolor` with an image icon. Tapping a button immediately updates the bound BookingStatus lookup.

```
[ Scheduled  CURRENT ] ➜  [ Travelling ] [ Cancelled ]
```

## Input Properties

| Property | Type | Usage | Description |
|----------|------|-------|-------------|
| `value` | `Lookup.Simple` | Bound (required) | The BookingStatus lookup on the booking record. **Must be named `value`** per model-driven form convention. |
| `transitionTable` | `SingleLine.Text` | Input | Schema name of the custom transition table (e.g., `jdp_bookingstatustransition`). |
| `fromStateFieldName` | `SingleLine.Text` | Input | Column name on the transition table that holds the "from" booking status name (e.g., `jdp_validstatefrom`). |
| `toStateFieldName` | `SingleLine.Text` | Input | Column name on the transition table that holds the comma-separated "to" status names, **max 3** (e.g., `jdp_validstateto`). |

## How It Works

1. **Read current status** from the bound `value` lookup (e.g., "Scheduled").
2. **Query the transition table** for the record where `fromStateFieldName` equals the current status name.
3. **Parse the to-states** from the `toStateFieldName` column (comma-separated, e.g., "Travelling, On Break, Completed").
4. **Query `bookingstatus`** for `msdyn_imageurl` and `msdyn_statuscolor` for all referenced statuses.
5. **Render** the from-state pill + arrow + to-state buttons.
6. **On button tap**, update the bound lookup, call `notifyOutputChanged()`, and **auto-save the form** via `Xrm.Page.data.save()`.

## Validation & Error Handling

- **No current status:** Displays `"No status"`.
- **Missing configuration** (transition table, from field, or to field blank): Displays only the current status label.
- **No matching transition record:** Displays only the from-state label (no transition buttons).
- **Multiple matching from-state records:** Displays `"Too many matching from status in the {tableName}"`.
- **More than 3 to-states:** Displays `"Too many To States provided"`.
- **Status name not found in bookingstatus:** Displays `"Matching state not found for {name}"`.
- **WebAPI call fails:** Displays `"Failed to load booking statuses"`.
- **Auto-save failure:** Silently swallowed — the lookup value is still updated locally.

## Project Structure

```
BookingStatusTransitionControl/
  ControlManifest.Input.xml       # Manifest: Lookup.Simple + 3 text inputs + WebAPI
  index.ts                        # Control lifecycle + WebAPI fetch + DOM rendering
  css/BookingStatusTransitionControl.css  # Mobile-first flexbox, 48px touch targets
  generated/                      # Auto-generated types
tests/
  BookingStatusTransitionControl.test.ts  # 26 Jest tests
package.json                      # pcf-scripts + pcf-start + jest
tsconfig.json                     # TypeScript strict
.eslintrc.json                    # ESLint + TS + jest env
jest.config.js                    # ts-jest + jsdom
pcfconfig.json                    # PCF output directory
BookingStatusTransitionControl.pcfproj  # Standard PCF project (pac pcf push)
BookingStatusTransitionControl.pcproj   # MSBuild project (Visual Studio)
```

## Prerequisites

- Node.js >= 18, npm >= 9
- Power Platform CLI (`pac`) — install via `dotnet tool install --global Microsoft.PowerApps.CLI.Tool`

## Build

```bash
npm install
npm run build
```

Build output: `out/controls/BookingStatusTransitionControl/`

## Test

```bash
npm test
```

Runs 26 Jest tests with jsdom. Coverage report: `coverage/`

## Debug Locally (Test Harness)

```bash
npm start
```

Opens the PCF test harness at `http://localhost:8182`. Set the `transitionTable`, `fromStateFieldName`, and `toStateFieldName` input properties in the harness UI. Note: WebAPI calls require mocking in the harness.

## Deploy with `pac pcf push`

```bash
pac auth create --url https://your-org.crm.dynamics.com
pac pcf push --publisher-prefix yourprefix
```

Uses the standard `BookingStatusTransitionControl.pcfproj` and `pcf-scripts` build pipeline.

## Visual Studio Usage

1. Open `BookingStatusTransitionControl.pcproj` in Visual Studio.
2. MSBuild targets run `npm install` and `npm run build` automatically.
3. Alternatively, use `BookingStatusTransitionControl.pcfproj` (full NuGet-based PCF project).

## Configuring on the Form

1. Open the BookableResourceBooking main form in the form designer.
2. Select the BookingStatus lookup field.
3. Switch to the custom control → select **BookingStatusTransitionControl**.
4. Bind:
   - **Value** → the BookingStatus lookup field
   - **Transition Table** → Static value, e.g., `jdp_bookingstatustransition`
   - **From State Field** → Static value: the schema name of the "from" column, e.g., `jdp_validstatefrom`
   - **To State Field** → Static value: the schema name of the "to" column, e.g., `jdp_validstateto`
5. Save and publish the form.

> **Auto-save:** When the user taps a transition button, the control updates the lookup and automatically saves the form via `Xrm.Page.data.save()`. This works both online and offline in Field Service Mobile.

## Field Service Mobile — Offline Notes

This control is designed for **offline-first** operation:

- **WebAPI is offline-compatible.** The control uses `context.webAPI.retrieveMultipleRecords("bookingstatus", ...)` which works against the local offline store when the entity is included in the Mobile Offline Profile.
- **Offline Profile prerequisite.** The `bookingstatus` entity **must** be included in the Mobile Offline Profile. If it's missing, the WebAPI call will fail and the control displays an error.
- **No external service calls.** `external-service-usage` is set to `false`. Everything runs locally.
- **Graceful degradation.** If booking status records haven't synced yet, the control shows a clear error rather than crashing.
- **Lookup update works offline.** When the user taps a transition button, the bound lookup value is updated locally and will sync to the server on the next connectivity window.
- **Transition table must be offline-enabled.** The custom transition table (e.g., `jdp_bookingstatustransition`) must also be included in the Mobile Offline Profile so the control can query it offline.
- **Auto-save works offline.** `Xrm.Page.data.save()` queues a save operation that syncs when connectivity is restored.
- **Lightweight init.** Per PCF best practices, `init` only creates the container and attaches one delegated event listener. Heavy work (WebAPI fetch) runs in `updateView`.
- **Proper cleanup in destroy.** Event listener is removed, DOM is cleared, all references are nulled.

### References

- [PCF Lifecycle Best Practices](https://learn.microsoft.com/en-us/power-apps/developer/component-framework/code-components-best-practices)
- [Mobile Offline Profile Setup](https://learn.microsoft.com/en-us/dynamics365/field-service/mobile/set-up-field-service-mobile#configure-offline)
- [PCF Lookup Property](https://learn.microsoft.com/en-us/power-apps/developer/component-framework/reference/property-types/lookupproperty)
- [PCF WebAPI Feature](https://learn.microsoft.com/en-us/power-apps/developer/component-framework/reference/webapi)
- [Field Service Mobile Overview](https://learn.microsoft.com/en-us/dynamics365/field-service/mobile/overview)
- [Booking Status Entity](https://learn.microsoft.com/en-us/dynamics365/field-service/set-up-booking-statuses)
