# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

An Adobe Commerce App Builder app built on `@adobe/aio-commerce-lib-app`. It has one custom feature. When a customer account is created in Commerce, the `customer-welcome-notifier` Runtime action posts the customer's email and `created_at` to an external webhook capture service.

## Commands

```bash
npm test                                   # node:test, runs every file in the action's __tests__/
node --test src/commerce-extensibility-1/actions/customer-welcome-notifier/__tests__/index.test.js   # one file
node --test --test-name-pattern="falls back" <file>                                                  # one test
npm run typecheck                          # tsc --noEmit (covers app.commerce.config.ts and .generated actions)
aio app build / aio app deploy             # pre-app-build hooks regenerate .generated/ first
```

`npm install` runs `aio-commerce-lib-app hooks postinstall`. No linter is configured. Tests use plain `node:test` with `node:assert/strict`, not Jest. The `test` script points at one action's `__tests__` directory, so add the path of any new action's tests to it.

## Architecture

**`app.commerce.config.ts` is the source of truth.** It declares metadata, the business-config schema and Commerce eventing. The `pre-app-build` hooks in each `ext.config.yaml` (`npx aio-commerce-lib-app hooks pre-app-build`, run with `EXTENSION=extensibility/1` or `configuration/1`) generate the following from it:
- `src/commerce-extensibility-1/.generated/`: `app.commerce.config.js`, `app.commerce.manifest.json`, and the `app-management` actions (installation, association, app-config)
- `src/commerce-configuration-1/.generated/`: `configuration-schema.json` and the `config` and `scope-tree` actions

Don't hand-edit `.generated/` or the blocks in `ext.config.yaml` marked "auto-generated". To change config fields or event subscriptions, edit `app.commerce.config.ts` and rebuild. `webpack-config.cjs` (which must stay CommonJS) uses `ts-loader` so that actions can import the TS config through the `#app.commerce.config` import alias in `package.json`.

**Two extension points**, both registered in `app.config.yaml` and `install.yaml`. Both are required, so don't remove either:
- `commerce/extensibility/1`: app management, plus the custom `customer-welcome` Runtime package
- `commerce/configuration/1`: business configuration that merchants edit in the Commerce admin, stored encrypted with `AIO_COMMERCE_CONFIG_ENCRYPTION_KEY`

**Event flow:** Commerce `observer.customer_save_commit_after` (fields `email`, `created_at`, `updated_at`) → `customer-welcome/customer-welcome-notifier`. The event is wired in the `eventing` section of `app.commerce.config.ts` and set up by the installation action on install, not through `aio event` CLI setup. The action:
1. Validates `params.data.value`. If it is invalid, the action returns 400.
2. Treats the save as a new account only when `created_at === updated_at`. For any other save it returns 200 with `skipped`.
3. Reads `webhook_capture_base_url` at `global/global` scope through `@adobe/aio-commerce-lib-config`. It imports the generated `configuration-schema.json` and falls back to the schema default. A failure here returns 500.
4. Calls `notifyWelcome` (`webhook-capture-client.js`), which makes two POSTs. The first creates a session that returns `{capture_id, update_url}`. The second posts `{email, created_at}` to `update_url`. A failure here returns 502.

The client accepts only HTTPS URLs with no credentials, query or fragment. It requires `update_url` to share the base URL's origin and sit under its path. It also sets a 10 s timeout on each request. Keep these checks when you modify it.

**Testability convention:** handlers are built through factories (`createMain(config, send)` and `notifyWelcome(..., fetchImpl)`) so tests inject fakes instead of mocking modules. Errors are logged as one-line JSON `{operation, errorType, status}` and never include the payload.

Actions are ESM (`import ... with { type: 'json' }`) and run on `nodejs:24`. The custom action is `web: 'no'` and is invoked only by Commerce events.

## Environment

`.env` (empty right now) and `.aio` hold workspace credentials. `naumanFirstProject-304500-stageAppBuilder.json` is a downloaded Console workspace file. `.gitignore` excludes all three, plus `node_modules/` and build output. A workspace file downloaded for a differently named workspace won't match its `*-stageAppBuilder.json` pattern, so add a pattern for it.
