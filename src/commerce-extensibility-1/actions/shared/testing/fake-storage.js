// In-memory stand-in for the parts of aio-lib-db and State this app uses.
export const SECRET = 'test-only-key-secret-0123456789abcdef';

function matches(doc, filter) {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === '$or') return expected.some((branch) => matches(doc, branch));
    if (expected && typeof expected === 'object') {
      const operators = Object.keys(expected);
      if (operators.length !== 1 || operators[0] !== '$lt') throw new Error(`Unsupported filter ${operators}`);
      return doc[field] < expected.$lt;
    }
    return doc[field] === expected;
  });
}

export function fakeStorage({ failOn = {} } = {}) {
  const docs = [];
  const indexes = [];
  const state = new Map();
  const stats = { opened: 0, closed: 0 };
  const guard = (operation) => {
    if (failOn[operation]) {
      const error = new Error(`${operation} unavailable`);
      error.name = 'DbError';
      throw error;
    }
  };
  const collection = () => ({
    createIndex: async (spec, options) => { guard('createIndex'); indexes.push([spec, options]); },
    insertOne: async (doc) => {
      guard('insertOne');
      if (docs.some((d) => d._id === doc._id)) {
        const error = new Error('Request x failed with code 400: E11000 duplicate key error');
        error.name = 'DbError';
        throw error;
      }
      docs.push({ ...doc });
    },
    findOneAndUpdate: async (filter, { $set }) => {
      guard('findOneAndUpdate');
      const doc = docs.find((d) => matches(d, filter));
      if (!doc) return null;
      const before = { ...doc };
      Object.assign(doc, $set);
      return before;
    },
    updateOne: async (filter, { $set }) => {
      guard('updateOne');
      const doc = docs.find((d) => matches(d, filter));
      if (doc) Object.assign(doc, $set);
      return {};
    },
    find: (filter) => {
      let rows = docs.filter((d) => matches(d, filter)).map((d) => ({ ...d }));
      const cursor = {
        sort: (spec) => {
          rows.sort((a, b) => {
            for (const [field, direction] of Object.entries(spec)) {
              if (a[field] !== b[field]) return (a[field] < b[field] ? -1 : 1) * direction;
            }
            return 0;
          });
          return cursor;
        },
        project: (spec) => {
          const fields = Object.keys(spec).filter((f) => spec[f]);
          rows = rows.map(({ _id, ...row }) => (fields.length ? Object.fromEntries(fields.map((f) => [f, row[f]])) : row));
          return cursor;
        },
        limit: (count) => { rows = rows.slice(0, count); return cursor; },
        toArray: async () => { guard('find'); return rows; },
      };
      return cursor;
    },
  });
  return {
    docs,
    failOn,
    indexes,
    state,
    stats,
    client: { collection },
    openDb: async () => {
      guard('connect');
      stats.opened++;
      return { collection, close: async () => { stats.closed++; } };
    },
    stateInit: async () => ({
      put: async (key, value) => { guard('statePut'); state.set(key, value); },
      get: async (key) => { guard('stateGet'); return state.has(key) ? { value: state.get(key) } : undefined; },
    }),
  };
}
