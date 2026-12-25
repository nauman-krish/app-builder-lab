import { defineCustomInstallationStep } from "@adobe/aio-commerce-lib-app/management";
import { ensureHistoryIndexes, openDb } from "../src/commerce-extensibility-1/actions/shared/db.js";

export default defineCustomInstallationStep({
  install: async (_config, context) => {
    let client;
    try {
      client = await openDb(context.params);
      await ensureHistoryIndexes(client);
      return { status: "success" };
    } finally {
      if (client) await client.close();
    }
  },
  // Keep delivery history across reinstalls.
  uninstall: async () => {},
});
