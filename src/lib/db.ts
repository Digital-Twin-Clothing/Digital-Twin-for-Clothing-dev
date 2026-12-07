import { Datastore } from "@google-cloud/datastore";
import fs from "node:fs";
import path from "node:path";

type LocalKey = { kind: string; name: string; _localKey: string };
type EntityRecord = Record<string, unknown>;

const LOCAL_DB_PATH = path.join(/*turbopackIgnore: true*/ process.cwd(), ".local-data", "datastore.json");

function readStore(): Record<string, EntityRecord> {
  try {
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf-8");
    return JSON.parse(raw) as Record<string, EntityRecord>;
  } catch {
    return {};
  }
}

function writeStore(data: Record<string, EntityRecord>): void {
  fs.mkdirSync(path.dirname(LOCAL_DB_PATH), { recursive: true });
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data, null, 2), "utf-8");
}

function reviveDates(val: unknown): unknown {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    if (typeof obj.__isoDate === "string") return new Date(obj.__isoDate);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = reviveDates(v);
    return out;
  }
  return val;
}

function serializeDates(val: unknown): unknown {
  if (val instanceof Date) return { __isoDate: val.toISOString() };
  if (val && typeof val === "object" && !Array.isArray(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) out[k] = serializeDates(v);
    return out;
  }
  return val;
}

function createLocalDatastore(): Datastore {
  const key = (parts: (string | number)[]) => {
    const [kind, name] = parts.map(String);
    return { kind, name, _localKey: `${kind}::${name}` } as unknown as ReturnType<Datastore["key"]>;
  };

  const toKeyStr = (k: unknown): string => (k as LocalKey)._localKey;

  const client = {
    key,
    async get(k: unknown) {
      const store = readStore();
      const item = store[toKeyStr(k)];
      return [item ? reviveDates(item) : undefined];
    },
    async insert({ key: k, data }: { key: unknown; data: EntityRecord }) {
      const store = readStore();
      const id = toKeyStr(k);
      if (store[id]) throw new Error(`Entity already exists: ${id}`);
      store[id] = serializeDates(data) as EntityRecord;
      writeStore(store);
    },
    async save({ key: k, data }: { key: unknown; data: EntityRecord }) {
      const store = readStore();
      store[toKeyStr(k)] = serializeDates(data) as EntityRecord;
      writeStore(store);
    },
    async delete(k: unknown) {
      const store = readStore();
      delete store[toKeyStr(k)];
      writeStore(store);
    },
    transaction() {
      let pending: Array<() => void> = [];
      let active = false;
      return {
        async run() {
          active = true;
          pending = [];
        },
        async get(k: unknown) {
          return client.get(k);
        },
        save({ key: k, data }: { key: unknown; data: EntityRecord }) {
          pending.push(() => {
            const store = readStore();
            store[toKeyStr(k)] = serializeDates(data) as EntityRecord;
            writeStore(store);
          });
        },
        insert({ key: k, data }: { key: unknown; data: EntityRecord }) {
          pending.push(() => {
            const store = readStore();
            const id = toKeyStr(k);
            if (store[id]) throw new Error(`Entity already exists: ${id}`);
            store[id] = serializeDates(data) as EntityRecord;
            writeStore(store);
          });
        },
        delete(k: unknown) {
          pending.push(() => {
            const store = readStore();
            delete store[toKeyStr(k)];
            writeStore(store);
          });
        },
        async commit() {
          if (!active) return;
          for (const op of pending) op();
          active = false;
          pending = [];
        },
        async rollback() {
          active = false;
          pending = [];
        },
      };
    },
  };

  return client as unknown as Datastore;
}

// On Cloud Run this authenticates with the service account automatically.
// Locally, if GCP_PROJECT_ID is unset in dev, it falls back to .local-data/datastore.json.
const globalForDb = globalThis as unknown as { datastore?: Datastore };

const useLocalDevStore = !process.env.GCP_PROJECT_ID && process.env.NODE_ENV !== "production";

export const db =
  globalForDb.datastore ??
  (useLocalDevStore ? createLocalDatastore() : new Datastore({ projectId: process.env.GCP_PROJECT_ID }));

if (process.env.NODE_ENV !== "production") globalForDb.datastore = db;
