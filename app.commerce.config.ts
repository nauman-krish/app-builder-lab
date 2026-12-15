import { defineConfig } from "@adobe/aio-commerce-lib-app/config";

export default defineConfig({
  metadata: {
    id: "proj-55f6117f-bdd8-4ee6-825f-560ee3b920e0",
    displayName: "proj-55f6117f-bdd8-4ee6-825f-560ee3b920e0",
    description: "Commerce App Builder application",
    version: "1.0.0",
  },
  businessConfig: {
    schema: [{
      name: "webhook_capture_base_url",
      type: "url",
      label: "Webhook Capture Base URL",
      description: "Base URL for the welcome notification capture service.",
      default: "https://aisenseapi.com/services/v1/webhook_capture",
    }],
  },
  eventing: {
    commerce: [{
      provider: {
        label: "Customer Welcome Events",
        description: "Delivers committed customer saves to the welcome notifier.",
      },
      events: [{
        name: "observer.customer_save_commit_after",
        label: "Customer Saved After Commit",
        description: "Check committed customer saves for new account creation.",
        fields: [{ name: "email" }, { name: "created_at" }, { name: "updated_at" }],
        runtimeActions: ["customer-welcome/customer-welcome-notifier"],
      }],
    }],
  },
});
