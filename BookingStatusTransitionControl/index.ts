// path: BookingStatusTransitionControl/index.ts
import { IInputs, IOutputs } from "./generated/ManifestTypes";

/**
 * Describes the visual metadata for a single BookingStatus record,
 * fetched via WebAPI from the bookingstatus entity.
 */
interface BookingStatusInfo {
  id: string;
  name: string;
  statusColor: string;
}

const DEFAULT_COLOR = "#0078d4";
const CHEVRON_SVG =
  '<svg viewBox="0 0 20 16" fill="currentColor" aria-hidden="true">' +
  '<path d="M2.22 3.22a.75.75 0 0 1 1.06 0L7.53 7.47a.75.75 0 0 1 0 1.06L3.28 12.78a.75.75 0 1 1-1.06-1.06L5.94 8 2.22 4.28a.75.75 0 0 1 0-1.06z"/>' +
  '<path d="M9.22 3.22a.75.75 0 0 1 1.06 0L14.53 7.47a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 1 1-1.06-1.06L12.94 8 9.22 4.28a.75.75 0 0 1 0-1.06z"/>' +
  "</svg>";

/** Total duration of the slide-shift commit animation (ms). Must match CSS.
 *  Kept slightly above the CSS transition duration (450ms) plus one RAF tick
 *  (~16ms) as a safety fallback; the actual cleanup is driven by `transitionend`. */
const ANIM_FALLBACK_MS = 700;

/** Maker-controlled identifiers (table + field names) interpolated into OData
 *  URLs. Restrict to the Dataverse logical-name shape to avoid URL breakage and
 *  $filter injection at config time. */
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class BookingStatusTransitionControl
  implements ComponentFramework.StandardControl<IInputs, IOutputs>
{
  private _container: HTMLDivElement | null = null;
  private _notifyOutputChanged: (() => void) | null = null;
  private _selectedLookupValue: ComponentFramework.LookupValue[] | null = null;

  // Composite key of all inputs; used to skip redundant re-renders
  private _lastRenderKey = "";

  // Generation counter to discard stale async renders
  private _renderGeneration = 0;

  // Stored context for re-fetching transitions after a button click
  private _context: ComponentFramework.Context<IInputs> | null = null;

  // True while a commit animation is in flight — suppresses redundant re-renders
  private _committing = false;

  // If updateView is called while _committing is true, we stash the latest
  // context here and replay it once the commit finishes (issue #3).
  private _pendingContext: ComponentFramework.Context<IInputs> | null = null;

  // Tracks the in-flight animation so destroy() can cancel it (issue #2).
  private _animTimer: number | null = null;
  private _animTransitionEnd: ((ev: TransitionEvent) => void) | null = null;
  private _animSlidingBtn: HTMLButtonElement | null = null;

  // Event delegation handler (stored for cleanup in destroy)
  private _clickHandler: ((e: Event) => void) | null = null;

  // Single aria-live region for screen-reader announcements of status changes (issue #11)
  private _liveRegion: HTMLDivElement | null = null;

  constructor() {
    // intentionally empty – no heavy work before init
  }

  public init(
    context: ComponentFramework.Context<IInputs>,
    notifyOutputChanged: () => void,
    _state: ComponentFramework.Dictionary,
    container: HTMLDivElement
  ): void {
    this._container = container;
    this._notifyOutputChanged = notifyOutputChanged;
    this._context = context;
    container.classList.add("bst-root");

    // aria-live region for status-change announcements (issue #11)
    const live = document.createElement("div");
    live.className = "bst-sr-only";
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    container.appendChild(live);
    this._liveRegion = live;

    this._clickHandler = (e: Event): void => {
      const target = e.target as HTMLElement;
      const button = target.closest<HTMLButtonElement>(".bst-transition-btn");
      if (!button) return;
      if (button.classList.contains("bst-transition-btn--sliding")) return;
      if (this._committing) return;

      const statusId = button.dataset.statusId;
      const statusName = button.dataset.statusName;
      if (statusId && statusName) {
        this._onTransitionClick(statusId, statusName, button);
      }
    };
    container.addEventListener("click", this._clickHandler);
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this._context = context;

    // While an animation is mid-flight, stash the context and replay after the
    // commit finishes — so externally-driven changes (business rules, server
    // pushes) during the ~450ms window aren't lost (issue #3).
    if (this._committing) {
      this._pendingContext = context;
      return;
    }

    this._renderFromContext(context);
  }

  private _renderFromContext(context: ComponentFramework.Context<IInputs>): void {
    const currentName = this._getCurrentLookupName(context);
    const transitionTable = (context.parameters.transitionTable?.raw ?? "").trim();
    const fromFieldName = (context.parameters.fromStateFieldName?.raw ?? "").trim();
    const toFieldName = (context.parameters.toStateFieldName?.raw ?? "").trim();

    const renderKey = `${currentName}|${transitionTable}|${fromFieldName}|${toFieldName}`;
    if (renderKey === this._lastRenderKey) return;
    this._lastRenderKey = renderKey;

    // No config — just render the current status label.
    if (!transitionTable && !fromFieldName && !toFieldName) {
      this._renderFromStateOnly(currentName || "No status", null);
      return;
    }

    // Partial config or invalid identifiers — show a clear maker error (issue #9).
    if (!transitionTable || !fromFieldName || !toFieldName) {
      this._renderError(
        "Transition Table, From State Field, and To State Field must all be configured."
      );
      return;
    }
    for (const [propLabel, propValue] of [
      ["Transition Table", transitionTable],
      ["From State Field", fromFieldName],
      ["To State Field", toFieldName],
    ] as const) {
      if (!IDENTIFIER_RE.test(propValue)) {
        this._renderError(
          `${propLabel} must be a valid Dataverse logical name (letters, digits, underscore; no spaces or special characters).`
        );
        return;
      }
    }

    const generation = ++this._renderGeneration;
    this._renderLoading();
    void this._fetchAndRender(
      context,
      currentName,
      transitionTable,
      fromFieldName,
      toFieldName,
      generation
    );
  }

  public getOutputs(): IOutputs {
    if (this._selectedLookupValue) {
      return { value: this._selectedLookupValue };
    }
    return {};
  }

  public destroy(): void {
    // Cancel any in-flight commit animation so its setTimeout cannot fire a
    // form save after the user has navigated away (issue #2).
    this._cancelAnimation();

    if (this._container && this._clickHandler) {
      this._container.removeEventListener("click", this._clickHandler);
    }
    if (this._container) {
      this._container.innerHTML = "";
    }
    this._container = null;
    this._liveRegion = null;
    this._notifyOutputChanged = null;
    this._selectedLookupValue = null;
    this._clickHandler = null;
    this._context = null;
    this._pendingContext = null;
  }

  private _cancelAnimation(): void {
    if (this._animTimer !== null) {
      window.clearTimeout(this._animTimer);
      this._animTimer = null;
    }
    if (this._animSlidingBtn && this._animTransitionEnd) {
      this._animSlidingBtn.removeEventListener(
        "transitionend",
        this._animTransitionEnd
      );
    }
    this._animTransitionEnd = null;
    this._animSlidingBtn = null;
    this._committing = false;
    this._pendingContext = null;
  }

  // ─── Private helpers ──────────────────────────────────────────────────

  private _getCurrentLookupName(
    context: ComponentFramework.Context<IInputs>
  ): string {
    const raw = context.parameters.value?.raw;
    if (raw && raw.length > 0) {
      return raw[0].name || "";
    }
    return "";
  }

  /**
   * Two-step async fetch:
   *  1. Query the transition table for the record whose fromStateFieldName
   *     matches the current booking status name.
   *  2. Parse the comma-separated to-states from that record.
   *  3. Query bookingstatus for color metadata for all states.
   *  4. Render the transition row.
   */
  private async _fetchAndRender(
    context: ComponentFramework.Context<IInputs>,
    currentStatusName: string,
    transitionTable: string,
    fromFieldName: string,
    toFieldName: string,
    generation: number
  ): Promise<void> {
    const isNullFromState = !currentStatusName;

    try {
      const transitionFilter = isNullFromState
        ? `${fromFieldName} eq null`
        : `${fromFieldName} eq '${currentStatusName.replace(/'/g, "''")}'`;
      const transitionQuery =
        `?$select=${fromFieldName},${toFieldName}` +
        `&$filter=${transitionFilter}`;

      const transitionResult = await context.webAPI.retrieveMultipleRecords(
        transitionTable,
        transitionQuery
      );

      if (generation !== this._renderGeneration) return;

      if (transitionResult.entities.length === 0) {
        await this._renderFromStateOnlyWithColor(currentStatusName || "No status", currentStatusName, context, generation);
        return;
      }

      if (transitionResult.entities.length > 1) {
        this._renderError(
          `Too many matching from status in the ${transitionTable}`
        );
        return;
      }

      const record = transitionResult.entities[0];
      const toStatesRaw = ((record[toFieldName] as string) ?? "").trim();

      if (!toStatesRaw) {
        await this._renderFromStateOnlyWithColor(currentStatusName || "No status", currentStatusName, context, generation);
        return;
      }

      const toStatesArray = toStatesRaw
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      if (toStatesArray.length > 3) {
        this._renderError("Too many To States provided");
        return;
      }

      const allNames = isNullFromState
        ? toStatesArray
        : [currentStatusName, ...toStatesArray];
      const uniqueNames = [...new Set(allNames)];
      const statusFilter = uniqueNames
        .map((n) => `name eq '${n.replace(/'/g, "''")}'`)
        .join(" or ");
      const statusQuery =
        `?$select=bookingstatusid,name,msdyn_statuscolor` +
        `&$filter=${statusFilter}`;

      const statusResult = await context.webAPI.retrieveMultipleRecords(
        "bookingstatus",
        statusQuery
      );

      if (generation !== this._renderGeneration) return;

      const statusMap = new Map<string, BookingStatusInfo>();
      for (const entity of statusResult.entities) {
        statusMap.set(entity["name"] as string, {
          id: entity["bookingstatusid"] as string,
          name: entity["name"] as string,
          statusColor: (entity["msdyn_statuscolor"] as string) || DEFAULT_COLOR,
        });
      }

      for (const name of allNames) {
        if (!statusMap.has(name)) {
          this._renderError(`Matching state not found for ${name}`);
          return;
        }
      }

      if (isNullFromState) {
        if (toStatesArray.length === 1) {
          const autoInfo = statusMap.get(toStatesArray[0])!;
          this._autoSelectStatus(autoInfo);
        } else {
          this._renderInitialSelection(toStatesArray, statusMap);
        }
      } else {
        this._renderTransitions(currentStatusName, toStatesArray, statusMap);
      }
    } catch (err: unknown) {
      if (generation !== this._renderGeneration) return;
      let msg: string;
      if (err instanceof Error) {
        msg = err.message;
      } else if (typeof err === "object" && err !== null) {
        const errObj = err as Record<string, unknown>;
        msg = typeof errObj.message === "string"
          ? errObj.message
          : JSON.stringify(err);
      } else {
        msg = String(err);
      }
      this._renderError(`Failed to load booking statuses: ${msg}`);
    }
  }

  // ─── Render methods ───────────────────────────────────────────────────

  /** Remove only the visible render area (wrapper / error / loading) — preserve
   *  the aria-live region so screen-reader announcements aren't dropped. */
  private _clearRenderArea(): void {
    if (!this._container) return;
    const live = this._liveRegion;
    const toRemove: ChildNode[] = [];
    this._container.childNodes.forEach((n) => {
      if (n !== live) toRemove.push(n);
    });
    toRemove.forEach((n) => n.parentNode?.removeChild(n));
  }

  /** Shows only the from-state pill (no transition buttons). */
  private _renderFromStateOnly(label: string, color: string | null): void {
    if (!this._container) return;
    this._clearRenderArea();

    const wrapper = document.createElement("div");
    wrapper.className = "bst-control";
    wrapper.appendChild(this._createFromStateElement(label, color || DEFAULT_COLOR));
    this._container.appendChild(wrapper);
  }

  /** As above but does an extra bookingstatus fetch to get the color. */
  private async _renderFromStateOnlyWithColor(
    label: string,
    name: string,
    context: ComponentFramework.Context<IInputs>,
    generation: number
  ): Promise<void> {
    if (!name) {
      this._renderFromStateOnly(label, null);
      return;
    }
    try {
      const result = await context.webAPI.retrieveMultipleRecords(
        "bookingstatus",
        `?$select=msdyn_statuscolor&$filter=name eq '${name.replace(/'/g, "''")}'`
      );
      if (generation !== this._renderGeneration) return;
      const color = (result.entities[0]?.["msdyn_statuscolor"] as string) || DEFAULT_COLOR;
      this._renderFromStateOnly(label, color);
    } catch {
      if (generation !== this._renderGeneration) return;
      this._renderFromStateOnly(label, null);
    }
  }

  private _renderError(message: string): void {
    if (!this._container) return;
    this._clearRenderArea();
    const errorDiv = document.createElement("div");
    errorDiv.className = "bst-error";
    errorDiv.setAttribute("role", "alert");
    errorDiv.textContent = message;
    this._container.appendChild(errorDiv);
  }

  private _renderLoading(): void {
    if (!this._container) return;
    this._clearRenderArea();
    const loading = document.createElement("div");
    loading.className = "bst-loading";
    loading.textContent = "Loading statuses\u2026";
    this._container.appendChild(loading);
  }

  /** Renders the full from-state + chevron + segmented to-state group. */
  private _renderTransitions(
    fromState: string,
    toStatesArray: string[],
    statusMap: Map<string, BookingStatusInfo>
  ): void {
    if (!this._container) return;
    this._clearRenderArea();

    const wrapper = document.createElement("div");
    wrapper.className = "bst-control";

    const fromInfo = statusMap.get(fromState)!;
    wrapper.appendChild(this._createFromStateElement(fromInfo.name, this._normalizeColor(fromInfo.statusColor)));
    wrapper.appendChild(this._createChevronElement());

    const group = document.createElement("div");
    group.className = "bst-to-states";
    for (const toName of toStatesArray) {
      const toInfo = statusMap.get(toName)!;
      group.appendChild(this._createTransitionButton(toInfo));
    }
    wrapper.appendChild(group);
    this._container.appendChild(wrapper);
  }

  /**
   * Renders only to-state buttons when the from-state is null (new record).
   */
  private _renderInitialSelection(
    toStatesArray: string[],
    statusMap: Map<string, BookingStatusInfo>
  ): void {
    if (!this._container) return;
    this._clearRenderArea();

    const wrapper = document.createElement("div");
    wrapper.className = "bst-control bst-initial-selection";

    const label = document.createElement("span");
    label.className = "bst-initial-label";
    label.textContent = "Set status:";
    wrapper.appendChild(label);

    const group = document.createElement("div");
    group.className = "bst-to-states";
    for (const toName of toStatesArray) {
      const toInfo = statusMap.get(toName)!;
      group.appendChild(this._createTransitionButton(toInfo));
    }
    wrapper.appendChild(group);
    this._container.appendChild(wrapper);
  }

  private _autoSelectStatus(info: BookingStatusInfo): void {
    this._selectedLookupValue = [
      { id: info.id, name: info.name, entityType: "bookingstatus" },
    ];
    if (this._notifyOutputChanged) this._notifyOutputChanged();
    this._saveForm();
    this._refreshAfterTransition(info.name);
  }

  private _createFromStateElement(name: string, color: string): HTMLDivElement {
    const el = document.createElement("div");
    el.className = "bst-from-state";
    el.style.setProperty("--bst-clr", color);

    const nameSpan = document.createElement("span");
    nameSpan.className = "bst-status-name";
    nameSpan.textContent = name;
    el.appendChild(nameSpan);

    return el;
  }

  private _createChevronElement(): HTMLDivElement {
    const chev = document.createElement("div");
    chev.className = "bst-chevron";
    chev.setAttribute("aria-hidden", "true");
    chev.innerHTML = CHEVRON_SVG;
    return chev;
  }

  private _createTransitionButton(info: BookingStatusInfo): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.className = "bst-transition-btn";
    btn.type = "button";
    btn.dataset.statusId = info.id;
    btn.dataset.statusName = info.name;
    btn.style.setProperty("--bst-clr", this._normalizeColor(info.statusColor));
    btn.setAttribute("aria-label", `Set status to ${info.name}`);

    const label = document.createElement("span");
    label.className = "bst-btn-label";
    label.textContent = info.name;
    btn.appendChild(label);
    return btn;
  }

  // ─── Click handling + slide-shift animation ───────────────────────────

  private _onTransitionClick(
    statusId: string,
    statusName: string,
    clickedButton: HTMLButtonElement
  ): void {
    this._selectedLookupValue = [
      { id: statusId, name: statusName, entityType: "bookingstatus" },
    ];
    if (this._notifyOutputChanged) this._notifyOutputChanged();

    // Commit visually first; the post-animation step performs the save + refresh.
    this._animateCommit(statusName, clickedButton);
  }

  private _animateCommit(newName: string, clickedBtn: HTMLButtonElement): void {
    if (!this._container) return;

    const wrapper = this._container.querySelector<HTMLDivElement>(".bst-control");
    const oldFrom = this._container.querySelector<HTMLDivElement>(".bst-from-state");
    const group = clickedBtn.parentElement as HTMLDivElement | null;
    if (!wrapper || !oldFrom || !group) {
      this._beginCommit();
      this._postCommit(newName);
      return;
    }

    // Respect reduced-motion users (issue #4 — still set the _committing flag
    // so a rapid second tap is filtered while the post-commit fetch is in flight).
    const prefersReduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      this._beginCommit();
      this._postCommit(newName);
      return;
    }

    // If the to-states row wrapped to a new line (narrow viewport), the
    // getBoundingClientRect math no longer represents a single horizontal slide
    // and overflow:hidden on the wrapper would clip the absolutely-positioned
    // sliding button (issue #12). Fall back to a non-animated commit.
    if (Math.abs(group.offsetTop - oldFrom.offsetTop) > 4) {
      this._beginCommit();
      this._postCommit(newName);
      return;
    }

    this._beginCommit();

    const wrapperRect = wrapper.getBoundingClientRect();
    const fromRect = oldFrom.getBoundingClientRect();
    const btnRect = clickedBtn.getBoundingClientRect();
    const groupRect = group.getBoundingClientRect();

    // Reserve the clicked button's slot in the group so siblings don't reflow.
    const placeholder = document.createElement("span");
    placeholder.style.display = "inline-block";
    placeholder.style.width = `${btnRect.width}px`;
    placeholder.style.height = `${btnRect.height}px`;
    clickedBtn.parentNode?.insertBefore(placeholder, clickedBtn);

    // Promote the clicked button out of the overflow-clipped group, into the wrapper.
    clickedBtn.style.position = "absolute";
    clickedBtn.style.left = `${btnRect.left - wrapperRect.left}px`;
    clickedBtn.style.top = `${btnRect.top - wrapperRect.top}px`;
    clickedBtn.style.width = `${btnRect.width}px`;
    clickedBtn.style.height = `${btnRect.height}px`;
    clickedBtn.style.margin = "0";
    clickedBtn.classList.add(
      "bst-transition-btn--sliding",
      "bst-transition-btn--becoming-from"
    );
    wrapper.appendChild(clickedBtn);

    // Old from-state slides off to the left
    oldFrom.classList.add("bst-from-state--departing");
    oldFrom.style.transform = `translateX(-${fromRect.width + 40}px)`;

    // Sibling old buttons fade in place
    group.querySelectorAll<HTMLButtonElement>(".bst-transition-btn").forEach((b) => {
      b.classList.add("bst-transition-btn--fading");
    });

    // Ghost placeholder for the new next-state group sliding in from the right.
    const ghostGroup = document.createElement("div");
    ghostGroup.className = "bst-to-states bst-to-states--arriving";
    ghostGroup.style.position = "absolute";
    ghostGroup.style.left = `${groupRect.left - wrapperRect.left}px`;
    ghostGroup.style.top = `${groupRect.top - wrapperRect.top}px`;
    ghostGroup.style.minWidth = `${groupRect.width}px`;
    ghostGroup.style.minHeight = `${groupRect.height}px`;
    wrapper.appendChild(ghostGroup);

    // Drive cleanup off the `left` transition's end event for frame-accurate
    // handoff (issue #1). Fall back to a generous timeout for safety.
    this._animSlidingBtn = clickedBtn;
    this._animTransitionEnd = (ev: TransitionEvent): void => {
      if (ev.propertyName !== "left") return;
      this._finishCommit(newName);
    };
    clickedBtn.addEventListener("transitionend", this._animTransitionEnd);
    this._animTimer = window.setTimeout(
      () => this._finishCommit(newName),
      ANIM_FALLBACK_MS
    );

    // Kick off slide of clicked button to from-state slot on the next frame.
    requestAnimationFrame(() => {
      clickedBtn.style.left = `${fromRect.left - wrapperRect.left}px`;
    });
  }

  private _beginCommit(): void {
    this._committing = true;
    this._pendingContext = null;
  }

  /** Called exactly once per commit, whether via transitionend or fallback timer. */
  private _finishCommit(newName: string): void {
    if (!this._committing) return; // already handled (e.g. fallback fired after transitionend)
    if (this._animTimer !== null) {
      window.clearTimeout(this._animTimer);
      this._animTimer = null;
    }
    if (this._animSlidingBtn && this._animTransitionEnd) {
      this._animSlidingBtn.removeEventListener(
        "transitionend",
        this._animTransitionEnd
      );
    }
    this._animTransitionEnd = null;
    this._animSlidingBtn = null;

    this._postCommit(newName);

    // Clear _committing AFTER _postCommit's synchronous render (loading state)
    // so a click landing in this window is filtered out (issue #6).
    this._committing = false;

    // If updateView was suppressed during the commit, replay the latest context
    // now so any external change made during the ~450ms window is honored (issue #3).
    const pending = this._pendingContext;
    this._pendingContext = null;
    if (pending) {
      // Force a re-render even if the key matches what we just rendered.
      this._lastRenderKey = "";
      this._renderFromContext(pending);
    }
  }

  private _postCommit(newName: string): void {
    this._announce(`Status changed to ${newName}`);
    this._saveForm();
    this._refreshAfterTransition(newName);
  }

  private _announce(message: string): void {
    if (!this._liveRegion) return;
    // Toggle the text content so the live region re-fires even if the same
    // status name is announced twice in a row.
    this._liveRegion.textContent = "";
    // Use a microtask so the empty assignment commits before the new value.
    Promise.resolve().then(() => {
      if (this._liveRegion) this._liveRegion.textContent = message;
    });
  }

  private _refreshAfterTransition(newStatusName: string): void {
    if (!this._context) return;

    const transitionTable = (this._context.parameters.transitionTable?.raw ?? "").trim();
    const fromFieldName = (this._context.parameters.fromStateFieldName?.raw ?? "").trim();
    const toFieldName = (this._context.parameters.toStateFieldName?.raw ?? "").trim();

    // Bump generation so any in-flight prior fetch is discarded (issue #7).
    const generation = ++this._renderGeneration;

    if (
      !transitionTable ||
      !fromFieldName ||
      !toFieldName ||
      !IDENTIFIER_RE.test(transitionTable) ||
      !IDENTIFIER_RE.test(fromFieldName) ||
      !IDENTIFIER_RE.test(toFieldName)
    ) {
      this._renderFromStateOnly(newStatusName, null);
      this._restoreFocus();
      return;
    }

    // Reset render key so a subsequent updateView won't be skipped.
    this._lastRenderKey = "";

    this._renderLoading();
    void this._fetchAndRender(
      this._context,
      newStatusName,
      transitionTable,
      fromFieldName,
      toFieldName,
      generation
    ).then(() => this._restoreFocus());
  }

  /** Restore keyboard focus to the new from-state pill after a re-render so
   *  keyboard / screen-reader users don't lose their place (issue #5). */
  private _restoreFocus(): void {
    if (!this._container) return;
    const pill =
      this._container.querySelector<HTMLDivElement>(".bst-from-state");
    if (pill) {
      pill.setAttribute("tabindex", "-1");
      pill.focus({ preventScroll: true });
    }
  }

  /**
   * Triggers a form save via Xrm.Page.data.save().
   * Works both online and offline in Field Service Mobile.
   * Fails silently if Xrm is unavailable (e.g. test harness).
   */
  private _saveForm(): void {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const xrm = (window as any).Xrm;
      if (xrm?.Page?.data?.save) {
        xrm.Page.data.save();
      }
    } catch {
      // Save may not be available in the test harness or certain runtime
      // contexts. The lookup value is still updated and notifyOutputChanged
      // has already fired.
    }
  }

  private _normalizeColor(color: string): string {
    if (!color) return DEFAULT_COLOR;
    return color.startsWith("#") ? color : `#${color}`;
  }
}
