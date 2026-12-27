import { saveAllInputs, loadAllInputs } from '../src/features/progression/legacyAdapter.js';

// Run the actual module against each controller fixture's isolated DOM and storage.
export function bindSnapshots(context) {
  for (const [name, operation] of Object.entries({ saveAllInputs, loadAllInputs })) {
    context[name] = (...args) => {
      const previous = { document: globalThis.document, localStorage: globalThis.localStorage };
      Object.assign(globalThis, { document: context.document, localStorage: context.localStorage });
      try { return operation(...args); }
      finally { Object.assign(globalThis, previous); }
    };
  }
}
