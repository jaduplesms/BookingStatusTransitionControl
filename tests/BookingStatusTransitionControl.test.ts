// path: tests/BookingStatusTransitionControl.test.ts
import { BookingStatusTransitionControl } from "../BookingStatusTransitionControl/index";
import { IInputs } from "../BookingStatusTransitionControl/generated/ManifestTypes";

// ─── Helpers ─────────────────────────────────────────────────────────

/** Flush the microtask queue so resolved WebAPI promises propagate. */
async function flushPromises(): Promise<void> {
  // Two ticks are needed because the control awaits two sequential WebAPI calls
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** A single BookingStatus entity row as returned by WebAPI. */
interface MockStatusEntity {
  bookingstatusid: string;
  name: string;
  msdyn_imageurl: string;
  msdyn_statuscolor: string;
}

/** A transition table row. Field names are dynamic so we use Record. */
type MockTransitionEntity = Record<string, string>;

/** Standard test statuses. */
const SCHEDULED: MockStatusEntity = {
  bookingstatusid: "aaa-111",
  name: "Scheduled",
  msdyn_imageurl: "https://img/scheduled.png",
  msdyn_statuscolor: "#0078d4",
};

const TRAVELLING: MockStatusEntity = {
  bookingstatusid: "bbb-222",
  name: "Travelling",
  msdyn_imageurl: "https://img/travelling.png",
  msdyn_statuscolor: "#ff8c00",
};

const CANCELLED: MockStatusEntity = {
  bookingstatusid: "ccc-333",
  name: "Cancelled",
  msdyn_imageurl: "",
  msdyn_statuscolor: "#d13438",
};

const IN_PROGRESS: MockStatusEntity = {
  bookingstatusid: "ddd-444",
  name: "In Progress",
  msdyn_imageurl: "https://img/inprogress.png",
  msdyn_statuscolor: "#107c10",
};

// Standard config values
const TABLE = "jdp_bookingstatustransition";
const FROM_FIELD = "jdp_validstatefrom";
const TO_FIELD = "jdp_validstateto";

/**
 * Builds a minimal mock context.
 *
 * The WebAPI mock uses `mockImplementation` to return different results
 * based on the entity type:
 *   - transitionTable → transitionEntities
 *   - "bookingstatus"  → statusEntities
 *
 * Set `webApiError: true` to reject all calls.
 */
function createMockContext(opts: {
  lookupValues?: ComponentFramework.LookupValue[] | null;
  transitionTable?: string;
  fromStateFieldName?: string;
  toStateFieldName?: string;
  transitionEntities?: MockTransitionEntity[];
  statusEntities?: MockStatusEntity[];
  webApiError?: boolean;
}): ComponentFramework.Context<IInputs> {
  const table = opts.transitionTable ?? "";

  const retrieveMock = opts.webApiError
    ? jest.fn().mockRejectedValue(new Error("WebAPI offline"))
    : jest.fn().mockImplementation((entityType: string) => {
        if (entityType === table) {
          return Promise.resolve({
            entities: opts.transitionEntities ?? [],
          });
        }
        if (entityType === "bookingstatus") {
          return Promise.resolve({
            entities: opts.statusEntities ?? [],
          });
        }
        return Promise.resolve({ entities: [] });
      });

  return {
    parameters: {
      value: {
        raw: opts.lookupValues ?? null,
        type: "Lookup.Simple",
      } as unknown as ComponentFramework.PropertyTypes.LookupProperty,
      transitionTable: {
        raw: opts.transitionTable ?? null,
        type: "SingleLine.Text",
      } as unknown as ComponentFramework.PropertyTypes.StringProperty,
      fromStateFieldName: {
        raw: opts.fromStateFieldName ?? null,
        type: "SingleLine.Text",
      } as unknown as ComponentFramework.PropertyTypes.StringProperty,
      toStateFieldName: {
        raw: opts.toStateFieldName ?? null,
        type: "SingleLine.Text",
      } as unknown as ComponentFramework.PropertyTypes.StringProperty,
    },
    webAPI: {
      retrieveMultipleRecords: retrieveMock,
    },
  } as unknown as ComponentFramework.Context<IInputs>;
}

// ─── Tests ───────────────────────────────────────────────────────────

describe("BookingStatusTransitionControl", () => {
  let control: BookingStatusTransitionControl;
  let container: HTMLDivElement;
  let notifyOutputChanged: jest.Mock;

  beforeEach(() => {
    control = new BookingStatusTransitionControl();
    container = document.createElement("div");
    notifyOutputChanged = jest.fn();
    // Provide a mock Xrm.Page.data.save for auto-save tests
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).Xrm = { Page: { data: { save: jest.fn() } } };
    // Force reduced-motion so the slide-shift commit animation is bypassed
    // in tests (otherwise the 460ms setTimeout would keep tests waiting).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).matchMedia = jest.fn().mockImplementation(() => ({
      matches: true,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
  });

  afterEach(() => {
    control.destroy();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window as any).Xrm;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (window as any).matchMedia;
  });

  // ─── init ────────────────────────────────────────────────────────

  describe("init", () => {
    it("adds the bst-root class to the container", () => {
      const ctx = createMockContext({});
      control.init(ctx, notifyOutputChanged, {}, container);
      expect(container.classList.contains("bst-root")).toBe(true);
    });
  });

  // ─── updateView: missing lookup / config ─────────────────────────

  describe("updateView — missing lookup or config", () => {
    it("shows 'No status' when no lookup value is set and no null transition exists", async () => {
      const ctx = createMockContext({
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [], // no null from-state transition
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const pill = container.querySelector(".bst-from-state");
      expect(pill).not.toBeNull();
      expect(pill!.querySelector(".bst-status-name")!.textContent).toBe(
        "No status"
      );
    });

    it("shows a config error when transitionTable is missing", () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        // transitionTable deliberately omitted
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);

      const error = container.querySelector(".bst-error");
      expect(error).not.toBeNull();
      expect(error!.textContent).toContain("must all be configured");
      expect(container.querySelectorAll(".bst-transition-btn").length).toBe(0);
    });

    it("shows a config error when fromStateFieldName is missing", () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        toStateFieldName: TO_FIELD,
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);

      expect(container.querySelector(".bst-error")).not.toBeNull();
    });

    it("shows a config error when toStateFieldName is missing", () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);

      expect(container.querySelector(".bst-error")).not.toBeNull();
    });

    it("shows a config error when a field name has invalid characters", () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: "jdp validstatefrom", // space — invalid
        toStateFieldName: TO_FIELD,
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);

      const error = container.querySelector(".bst-error");
      expect(error).not.toBeNull();
      expect(error!.textContent).toContain("From State Field");
      expect(error!.textContent).toContain("logical name");
    });
  });

  // ─── updateView: transition table results ────────────────────────

  describe("updateView — transition table results", () => {
    it("shows from-state only when no transition record matches", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [], // no match
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const pill = container.querySelector(".bst-from-state");
      expect(pill).not.toBeNull();
      expect(pill!.querySelector(".bst-status-name")!.textContent).toBe(
        "Scheduled"
      );
      expect(container.querySelectorAll(".bst-transition-btn").length).toBe(0);
    });

    it("shows error when multiple transition records match the same from-state", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Cancelled" },
        ],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const error = container.querySelector(".bst-error");
      expect(error!.textContent).toBe(
        `Too many matching from status in the ${TABLE}`
      );
    });

    it("shows from-state only when to-states field is empty in the transition record", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "" },
        ],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const pill = container.querySelector(".bst-from-state");
      expect(pill).not.toBeNull();
    });
  });

  // ─── updateView: too many to-states ──────────────────────────────

  describe("updateView — too many to-states", () => {
    it("shows error when more than 3 to-states in transition record", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "A, B, C, D" },
        ],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const error = container.querySelector(".bst-error");
      expect(error!.textContent).toBe("Too many To States provided");
    });
  });

  // ─── updateView: successful render ───────────────────────────────

  describe("updateView — successful render", () => {
    it("renders from-state pill + arrow + to-state buttons", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling, Cancelled" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING, CANCELLED],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      // From-state pill
      const fromPill = container.querySelector(
        ".bst-from-state"
      );
      expect(fromPill).not.toBeNull();
      expect(fromPill!.querySelector(".bst-status-name")!.textContent).toBe(
        "Scheduled"
      );

      // Chevron separator
      expect(container.querySelector(".bst-chevron")).not.toBeNull();

      // Transition buttons
      const buttons = container.querySelectorAll(".bst-transition-btn");
      expect(buttons.length).toBe(2);
      expect(buttons[0].querySelector(".bst-btn-label")!.textContent).toBe(
        "Travelling"
      );
      expect(buttons[1].querySelector(".bst-btn-label")!.textContent).toBe(
        "Cancelled"
      );
    });

    it("sets button accent color from msdyn_statuscolor via CSS custom property", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const btn = container.querySelector(
        ".bst-transition-btn"
      ) as HTMLButtonElement;
      // Color is applied as a CSS custom property so CSS rules can use it
      // for border, hover tint, etc. (no inline background).
      expect(btn.style.getPropertyValue("--bst-clr")).toBe("#ff8c00");
    });

    it("renders up to 3 to-state buttons", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          {
            [FROM_FIELD]: "Scheduled",
            [TO_FIELD]: "Travelling, Cancelled, In Progress",
          },
        ],
        statusEntities: [SCHEDULED, TRAVELLING, CANCELLED, IN_PROGRESS],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      expect(container.querySelectorAll(".bst-transition-btn").length).toBe(3);
    });

    it("queries transition table with correct OData filter", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const retrieveMock = (
        ctx.webAPI as unknown as { retrieveMultipleRecords: jest.Mock }
      ).retrieveMultipleRecords;

      // First call: transition table
      expect(retrieveMock).toHaveBeenCalledWith(
        TABLE,
        expect.stringContaining(`${FROM_FIELD} eq 'Scheduled'`)
      );

      // Second call: bookingstatus
      expect(retrieveMock).toHaveBeenCalledWith(
        "bookingstatus",
        expect.stringContaining("name eq 'Scheduled'")
      );
    });
  });

  // ─── updateView: missing booking status ──────────────────────────

  describe("updateView — missing booking status", () => {
    it("shows error when a to-state name has no matching BookingStatus", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          {
            [FROM_FIELD]: "Scheduled",
            [TO_FIELD]: "Travelling, NonExistent",
          },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const error = container.querySelector(".bst-error");
      expect(error!.textContent).toBe(
        "Matching state not found for NonExistent"
      );
    });

    it("shows error when the from-state name has no matching BookingStatus", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "xxx-999", name: "Unknown", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Unknown", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const error = container.querySelector(".bst-error");
      expect(error!.textContent).toBe("Matching state not found for Unknown");
    });
  });

  // ─── updateView: WebAPI error ────────────────────────────────────

  describe("updateView — WebAPI error", () => {
    it("shows error when WebAPI call fails", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        webApiError: true,
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const error = container.querySelector(".bst-error");
      expect(error!.textContent).toContain("Failed to load booking statuses");
    });
  });

  // ─── Button click + auto-save ────────────────────────────────────

  describe("button click", () => {
    it("updates the lookup value, calls notifyOutputChanged, and triggers form save", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const btn = container.querySelector(
        ".bst-transition-btn"
      ) as HTMLButtonElement;
      btn.click();

      // These are synchronous — verified before async refresh completes
      expect(notifyOutputChanged).toHaveBeenCalledTimes(1);
      expect(control.getOutputs().value).toEqual([
        { id: "bbb-222", name: "Travelling", entityType: "bookingstatus" },
      ]);

      // Verify auto-save was triggered
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((window as any).Xrm.Page.data.save).toHaveBeenCalledTimes(1);

      // Let the refresh complete to avoid unhandled promise warnings
      await flushPromises();
    });

    it("refreshes UI to show transitions from the newly selected status", async () => {
      // Build a mock that returns different transitions depending on the from-state
      const retrieveMock = jest
        .fn()
        .mockImplementation((entityType: string, query: string) => {
          if (entityType === TABLE) {
            if (query.includes("Scheduled")) {
              return Promise.resolve({
                entities: [
                  { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
                ],
              });
            }
            if (query.includes("Travelling")) {
              return Promise.resolve({
                entities: [
                  { [FROM_FIELD]: "Travelling", [TO_FIELD]: "Cancelled" },
                ],
              });
            }
            return Promise.resolve({ entities: [] });
          }
          if (entityType === "bookingstatus") {
            return Promise.resolve({
              entities: [SCHEDULED, TRAVELLING, CANCELLED],
            });
          }
          return Promise.resolve({ entities: [] });
        });

      const ctx = {
        parameters: {
          value: {
            raw: [
              {
                id: "aaa-111",
                name: "Scheduled",
                entityType: "bookingstatus",
              },
            ],
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      // Initial render: from=Scheduled, to=Travelling
      expect(
        container.querySelector(".bst-from-state .bst-status-name")!
          .textContent
      ).toBe("Scheduled");
      expect(
        container.querySelectorAll(".bst-transition-btn").length
      ).toBe(1);

      // Click the Travelling button
      const btn = container.querySelector(
        ".bst-transition-btn"
      ) as HTMLButtonElement;
      btn.click();
      await flushPromises();

      // After refresh: from=Travelling, to=Cancelled
      expect(
        container.querySelector(".bst-from-state .bst-status-name")!
          .textContent
      ).toBe("Travelling");

      const updatedButtons =
        container.querySelectorAll(".bst-transition-btn");
      expect(updatedButtons.length).toBe(1);
      expect(
        updatedButtons[0].querySelector(".bst-btn-label")!.textContent
      ).toBe("Cancelled");
    });

    it("shows from-state only when newly selected status has no transitions", async () => {
      // Travelling has no matching transition record
      const retrieveMock = jest
        .fn()
        .mockImplementation((entityType: string, query: string) => {
          if (entityType === TABLE) {
            if (query.includes("Scheduled")) {
              return Promise.resolve({
                entities: [
                  { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
                ],
              });
            }
            // No transition record for Travelling
            return Promise.resolve({ entities: [] });
          }
          if (entityType === "bookingstatus") {
            return Promise.resolve({
              entities: [SCHEDULED, TRAVELLING],
            });
          }
          return Promise.resolve({ entities: [] });
        });

      const ctx = {
        parameters: {
          value: {
            raw: [
              {
                id: "aaa-111",
                name: "Scheduled",
                entityType: "bookingstatus",
              },
            ],
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      // Click the Travelling button
      const btn = container.querySelector(
        ".bst-transition-btn"
      ) as HTMLButtonElement;
      btn.click();
      await flushPromises();

      // Travelling has no transitions → from-state only
      const pill = container.querySelector(".bst-from-state");
      expect(pill).not.toBeNull();
      expect(pill!.querySelector(".bst-status-name")!.textContent).toBe(
        "Travelling"
      );
      expect(
        container.querySelectorAll(".bst-transition-btn").length
      ).toBe(0);
    });

    it("does not throw when Xrm is unavailable (test harness)", async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (window as any).Xrm;

      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const btn = container.querySelector(
        ".bst-transition-btn"
      ) as HTMLButtonElement;
      expect(() => btn.click()).not.toThrow();
      expect(notifyOutputChanged).toHaveBeenCalledTimes(1);

      // Let the refresh complete
      await flushPromises();
    });
  });

  // ─── getOutputs ──────────────────────────────────────────────────

  describe("getOutputs", () => {
    it("returns empty object before any button click", () => {
      expect(control.getOutputs()).toEqual({});
    });
  });

  // ─── destroy ─────────────────────────────────────────────────────

  describe("destroy", () => {
    it("clears the container and removes click listener", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      expect(container.innerHTML).not.toBe("");

      control.destroy();

      expect(container.innerHTML).toBe("");
      container.click();
      expect(notifyOutputChanged).not.toHaveBeenCalled();
    });

    it("can be called safely when init was never called", () => {
      expect(() => control.destroy()).not.toThrow();
    });
  });

  // ─── New: post-review regressions ────────────────────────────────

  describe("post-review safety", () => {
    it("blocks a second click on a sibling while committing (reduced-motion path)", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling, Cancelled" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING, CANCELLED],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const [b1, b2] =
        container.querySelectorAll<HTMLButtonElement>(".bst-transition-btn");
      b1.click();
      // Second click happens before the post-commit refresh has settled.
      b2.click();
      await flushPromises();
      // Only one notification should land — the second click hit the
      // _committing guard.
      expect(notifyOutputChanged).toHaveBeenCalledTimes(1);
    });

    it("does NOT call Xrm save when destroyed mid-animation (animated path)", async () => {
      // Disable reduced-motion for this test so we exercise the animation.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).matchMedia = jest.fn().mockImplementation(() => ({
        matches: false,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }));

      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      const xrmSave = jest.fn();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).Xrm = { Page: { data: { save: xrmSave } } };

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const btn = container.querySelector<HTMLButtonElement>(
        ".bst-transition-btn"
      )!;
      btn.click();
      // Tear down before the fallback timer / transitionend would fire.
      control.destroy();

      await new Promise((r) => setTimeout(r, 800));
      expect(xrmSave).not.toHaveBeenCalled();
    });

    it("escapes single quotes in status names for OData $filter", async () => {
      const APOSTROPHE: MockStatusEntity = {
        bookingstatusid: "eee-555",
        name: "O'Brien",
        msdyn_imageurl: "",
        msdyn_statuscolor: "#107c10",
      };
      const retrieveMock = jest.fn().mockImplementation(
        (entityType: string, query: string) => {
          if (entityType === TABLE) {
            // The control must double the apostrophe per OData rules.
            expect(query).toContain("eq 'O''Brien'");
            return Promise.resolve({
              entities: [{ [FROM_FIELD]: "O'Brien", [TO_FIELD]: "Cancelled" }],
            });
          }
          if (entityType === "bookingstatus") {
            return Promise.resolve({ entities: [APOSTROPHE, CANCELLED] });
          }
          return Promise.resolve({ entities: [] });
        }
      );
      const ctx = {
        parameters: {
          value: {
            raw: [{ id: "eee-555", name: "O'Brien", entityType: "bookingstatus" }],
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      expect(retrieveMock).toHaveBeenCalled();
    });
  });

  // ─── Null from-state (new record) ────────────────────────────────

  describe("updateView — null from-state (new record)", () => {
    it("shows 'No status' when no transition record matches null from-state", async () => {
      const retrieveMock = jest
        .fn()
        .mockImplementation((entityType: string) => {
          if (entityType === TABLE) {
            return Promise.resolve({ entities: [] });
          }
          return Promise.resolve({ entities: [] });
        });

      const ctx = {
        parameters: {
          value: {
            raw: null,
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const pill = container.querySelector(".bst-from-state");
      expect(pill).not.toBeNull();
      expect(pill!.querySelector(".bst-status-name")!.textContent).toBe(
        "No status"
      );
    });

    it("queries transition table with 'eq null' filter for null from-state", async () => {
      const retrieveMock = jest
        .fn()
        .mockImplementation(() =>
          Promise.resolve({ entities: [] })
        );

      const ctx = {
        parameters: {
          value: {
            raw: null,
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      expect(retrieveMock).toHaveBeenCalledWith(
        TABLE,
        expect.stringContaining(`${FROM_FIELD} eq null`)
      );
    });

    it("renders buttons only (no pill, no arrow) when null from-state has multiple to-states", async () => {
      const retrieveMock = jest
        .fn()
        .mockImplementation((entityType: string) => {
          if (entityType === TABLE) {
            return Promise.resolve({
              entities: [
                { [FROM_FIELD]: null, [TO_FIELD]: "Scheduled, Travelling" },
              ],
            });
          }
          if (entityType === "bookingstatus") {
            return Promise.resolve({
              entities: [SCHEDULED, TRAVELLING],
            });
          }
          return Promise.resolve({ entities: [] });
        });

      const ctx = {
        parameters: {
          value: {
            raw: null,
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      // No from-state pill or arrow
      expect(container.querySelector(".bst-from-state")).toBeNull();
      expect(container.querySelector(".bst-chevron")).toBeNull();

      // "Set status:" label present
      const label = container.querySelector(".bst-initial-label");
      expect(label).not.toBeNull();
      expect(label!.textContent).toBe("Set status:");

      // Transition buttons present
      const buttons = container.querySelectorAll(".bst-transition-btn");
      expect(buttons.length).toBe(2);
      expect(buttons[0].querySelector(".bst-btn-label")!.textContent).toBe(
        "Scheduled"
      );
      expect(buttons[1].querySelector(".bst-btn-label")!.textContent).toBe(
        "Travelling"
      );
    });

    it("auto-selects when null from-state has exactly 1 to-state", async () => {
      // After auto-select, the control will refresh and query for
      // transitions from "Scheduled"
      const retrieveMock = jest
        .fn()
        .mockImplementation((entityType: string, query: string) => {
          if (entityType === TABLE) {
            if (query.includes("eq null")) {
              return Promise.resolve({
                entities: [
                  { [FROM_FIELD]: null, [TO_FIELD]: "Scheduled" },
                ],
              });
            }
            if (query.includes("Scheduled")) {
              return Promise.resolve({
                entities: [
                  { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
                ],
              });
            }
            return Promise.resolve({ entities: [] });
          }
          if (entityType === "bookingstatus") {
            return Promise.resolve({
              entities: [SCHEDULED, TRAVELLING],
            });
          }
          return Promise.resolve({ entities: [] });
        });

      const ctx = {
        parameters: {
          value: {
            raw: null,
            type: "Lookup.Simple",
          },
          transitionTable: { raw: TABLE, type: "SingleLine.Text" },
          fromStateFieldName: { raw: FROM_FIELD, type: "SingleLine.Text" },
          toStateFieldName: { raw: TO_FIELD, type: "SingleLine.Text" },
        },
        webAPI: { retrieveMultipleRecords: retrieveMock },
      } as unknown as ComponentFramework.Context<IInputs>;

      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      // Auto-select should have fired
      expect(notifyOutputChanged).toHaveBeenCalledTimes(1);
      expect(control.getOutputs().value).toEqual([
        { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
      ]);

      // Auto-save triggered
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((window as any).Xrm.Page.data.save).toHaveBeenCalledTimes(1);

      // After refresh, should show transitions from Scheduled
      await flushPromises();
      const fromPill = container.querySelector(".bst-from-state .bst-status-name");
      expect(fromPill).not.toBeNull();
      expect(fromPill!.textContent).toBe("Scheduled");
    });

    it("shows 'No status' when lookup is null and config is missing", () => {
      const ctx = createMockContext({
        lookupValues: null,
        // No transitionTable, fromStateFieldName, toStateFieldName
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);

      const name = container.querySelector(".bst-status-name");
      expect(name!.textContent).toBe("No status");
    });
  });

  // ─── Skip redundant re-renders ───────────────────────────────────

  describe("re-render optimization", () => {
    it("skips re-render when inputs have not changed", async () => {
      const ctx = createMockContext({
        lookupValues: [
          { id: "aaa-111", name: "Scheduled", entityType: "bookingstatus" },
        ],
        transitionTable: TABLE,
        fromStateFieldName: FROM_FIELD,
        toStateFieldName: TO_FIELD,
        transitionEntities: [
          { [FROM_FIELD]: "Scheduled", [TO_FIELD]: "Travelling" },
        ],
        statusEntities: [SCHEDULED, TRAVELLING],
      });
      control.init(ctx, notifyOutputChanged, {}, container);
      control.updateView(ctx);
      await flushPromises();

      const retrieveMock = (
        ctx.webAPI as unknown as { retrieveMultipleRecords: jest.Mock }
      ).retrieveMultipleRecords;
      const callCountAfterFirst = retrieveMock.mock.calls.length;

      // Second updateView with same inputs
      control.updateView(ctx);
      await flushPromises();

      expect(retrieveMock.mock.calls.length).toBe(callCountAfterFirst);
    });
  });
});
