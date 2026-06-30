/* eslint-disable no-console */
const fs = require("node:fs");
const path = require("node:path");

const CONTROL_DIR = path.resolve(__dirname, "..", "BookingStatusTransitionControl");
const SCENARIOS_PATH = path.join(CONTROL_DIR, "test-scenarios.json");
const LEGACY_DATA_PATH = path.join(CONTROL_DIR, "data.json");

const DEFAULT_METADATA = {
  bookingstatus: {
    displayName: "Booking Status",
    primaryIdAttribute: "bookingstatusid",
    primaryNameAttribute: "name",
    columns: {
      bookingstatusid: { displayName: "Booking Status", type: "Uniqueidentifier" },
      name: { displayName: "Name", type: "String" },
      msdyn_statuscolor: { displayName: "Status Color", type: "String" },
      msdyn_imageurl: { displayName: "Image URL", type: "String" },
    },
  },
  jdp_bookingstatustransition: {
    displayName: "Booking Status Transition",
    primaryIdAttribute: "jdp_bookingstatustransitionid",
    columns: {
      jdp_bookingstatustransitionid: { displayName: "Booking Status Transition", type: "Uniqueidentifier" },
      jdp_validstatefrom: { displayName: "Valid State From", type: "String" },
      jdp_validstateto: { displayName: "Valid State To", type: "String" },
    },
  },
};

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toV2Scenario(raw) {
  if (!isObject(raw)) return null;
  if (typeof raw.name !== "string" || !raw.name.trim()) return null;

  if (raw.schemaVersion === 2) return raw;

  const normalized = {
    schemaVersion: 2,
    name: raw.name,
    description: typeof raw.description === "string" ? raw.description : undefined,
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : new Date().toISOString(),
    propertyValues: isObject(raw.propertyValues) ? raw.propertyValues : undefined,
    isControlDisabled: typeof raw.isControlDisabled === "boolean" ? raw.isControlDisabled : false,
  };

  if (isObject(raw.pageContext)) {
    normalized.pageContext = raw.pageContext;
  } else {
    const entityId = typeof raw.pageEntityId === "string" ? raw.pageEntityId : "";
    const typeName = typeof raw.pageEntityTypeName === "string" ? raw.pageEntityTypeName : "";
    if (entityId || typeName) {
      normalized.pageContext = { entityId: entityId || undefined, typeName: typeName || undefined };
    }
  }

  if (isObject(raw.network)) {
    normalized.network = raw.network;
  } else if (typeof raw.networkMode === "string") {
    normalized.network = { mode: raw.networkMode };
  }

  if (isObject(raw.device)) {
    normalized.device = raw.device;
  } else if (typeof raw.devicePreset === "string") {
    normalized.device = { preset: raw.devicePreset };
  }

  if (isObject(raw.fieldBindings)) normalized.fieldBindings = raw.fieldBindings;
  if (isObject(raw.dataRecords)) normalized.dataRecords = raw.dataRecords;
  if (raw.dataSource === "mock" || raw.dataSource === "live") normalized.dataSource = raw.dataSource;
  if (isObject(raw.metadata)) normalized.metadata = raw.metadata;
  if (isObject(raw.liveProfile)) normalized.liveProfile = raw.liveProfile;
  if (isObject(raw.datasetBindings)) normalized.datasetBindings = raw.datasetBindings;

  return normalized;
}

function normalizeScenariosFile(raw) {
  if (Array.isArray(raw)) {
    return { schemaVersion: 3, scenarios: raw.map(toV2Scenario).filter(Boolean), metadata: { ...DEFAULT_METADATA } };
  }

  if (!isObject(raw)) {
    return { schemaVersion: 3, scenarios: [], metadata: { ...DEFAULT_METADATA } };
  }

  const scenarios = Array.isArray(raw.scenarios) ? raw.scenarios.map(toV2Scenario).filter(Boolean) : [];
  const metadata = isObject(raw.metadata) ? { ...DEFAULT_METADATA, ...raw.metadata } : { ...DEFAULT_METADATA };

  return { schemaVersion: 3, scenarios, metadata };
}

function main() {
  const scenariosRaw = readJson(SCENARIOS_PATH);
  const legacyData = readJson(LEGACY_DATA_PATH);
  const file = normalizeScenariosFile(scenariosRaw);

  if (isObject(legacyData)) {
    file.scenarios = file.scenarios.map((scenario) => {
      if (isObject(scenario.dataRecords) && Object.keys(scenario.dataRecords).length > 0) return scenario;
      return {
        ...scenario,
        dataSource: "mock",
        dataRecords: legacyData,
      };
    });
  }

  fs.writeFileSync(SCENARIOS_PATH, `${JSON.stringify(file, null, 2)}\n`, "utf8");

  if (fs.existsSync(LEGACY_DATA_PATH)) {
    fs.unlinkSync(LEGACY_DATA_PATH);
    console.log("[scenario-migrate] Removed legacy data.json after migration.");
  }

  console.log("[scenario-migrate] test-scenarios.json normalized to schemaVersion 3.");
}

main();
