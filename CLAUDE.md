# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

An Adobe Commerce App Builder app built on `@adobe/aio-commerce-lib-app`. When a customer account is created in Commerce, the `customer-welcome-notifier` Runtime action posts the customer's email and `created_at` to an external webhook capture service, at most once per account. An Admin page shows the delivery history. Read `docs/data-boundary.md` before changing what is stored, logged or retried.

## Commands

```bash
npm test                                   # node:test, runs every actions/**/__tests__/*.test.js
node --test src/commerce-extensibility-1/actions/customer-welcome-notifier/__tests__/index.test.js   # one file
node --test --test-name-pattern="falls back" <file>                                                  # one test
npm run typecheck                          # tsc --noEmit for actions and for web-src
aio app build / aio app deploy             # pre-app-build hooks regenerate .generated/ first
```

`npm install` runs `aio-commerce-lib-app hooks postinstall`. No linter is configured. Tests use plain `node:test` with `node:assert/strict`, not Jest. `actions/shared/testing/fake-storage.js` is the in-memory database and State used by tests.

Run the SDK scaffolder as `./node_modules/.bin/aio-commerce-lib-app init`. Through `npx` it fails with `EALLOWSCRIPTS` on npm 11.

`aio app build` exits 0 even when a pre-build hook fails, so check its output for `ERROR`.

## Architecture

**`app.commerce.config.ts` is the source of truth.** It declares metadata, the business-config schema and Commerce eventing. The `pre-app-build` hooks in each `ext.config.yaml` (`npx aio-commerce-lib-app hooks pre-app-build`, run with `EXTENSION=extensibility/1` or `configuration/1`) generate the following from it:
- `src/commerce-extensibility-1/.generated/`: `app.commerce.config.js`, `app.commerce.manifest.json`, and the `app-management` actions (installation, association, app-config)
- `src/commerce-configuration-1/.generated/`: `configuration-schema.json` and the `config` and `scope-tree` actions

Don't hand-edit `.generated/` or the blocks in `ext.config.yaml` marked "auto-generated". To change config fields or event subscriptions, edit `app.commerce.config.ts` and rebuild. `webpack-config.cjs` (which must stay CommonJS) uses `ts-loader` so that actions can import the TS config through the `#app.commerce.config` import alias in `package.json`.

**Three extension points**, all registered in `app.config.yaml` and `install.yaml`. All are required:
- `commerce/extensibility/1`: app management, plus the custom `customer-welcome` Runtime package
- `commerce/configuration/1`: business configuration that merchants edit in the Commerce admin, stored encrypted with `AIO_COMMERCE_CONFIG_ENCRYPTION_KEY`
- `commerce/backend-ui/2`: the Admin menu page (`web-src`) and its `welcome-history/delivery-history` action

**Event flow:** Commerce `observer.customer_save_commit_after` (fields `entity_id`, `email`, `created_at`, `updated_at`) → `customer-welcome/customer-welcome-notifier`. The event is wired in the `eventing` section of `app.commerce.config.ts` and set up by the installation action on install, not through `aio event` CLI setup. The action:
1. Validates `params.data.value`. If it is invalid, the action returns 400.
2. Treats the save as a new account only when `created_at === updated_at`. For any other save it returns 200 with `skipped`.
3. Reads `webhook_capture_base_url` at `global/global` scope through `@adobe/aio-commerce-lib-config`. It imports the generated `configuration-schema.json` and falls back to the schema default. A failure here returns 500.
4. Claims the attempt in Database Storage before sending. An attempt that already exists is not sent again, unless it failed before the email was posted. A storage failure returns 500.
5. Calls `notifyWelcome` (`webhook-capture-client.js`), which makes two POSTs. The first creates a session that returns `{capture_id, update_url}`. The second posts `{email, created_at}` to `update_url`. A failure here returns 502.
6. Records the outcome in the `welcome-delivery-history` collection, then the current status in State.

The client accepts only HTTPS URLs with no credentials, query or fragment. It requires `update_url` to share the base URL's origin and sit under its path. It also sets a 10 s timeout on each request. Keep these checks when you modify it.

**Testability convention:** handlers are built through factories (`createMain(config, send)` and `notifyWelcome(..., fetchImpl)`) so tests inject fakes instead of mocking modules. Errors are logged as one-line JSON `{operation, errorType, status}` and never include the payload.

Actions are ESM (`import ... with { type: 'json' }`) and run on `nodejs:24`. The custom action is `web: 'no'` and is invoked only by Commerce events.

## Release

Deploy only through `.github/workflows/deploy_stage.yml`, never with a local `aio app deploy`. See `docs/release-guide.md` for approval, rollback and credential rotation.

## Environment

`.env` and `.aio` hold workspace credentials. `CUSTOMER_KEY_SECRET` (32+ characters) keys the customer and attempt IDs. Changing it orphans existing history. The database region is `amer` in `app.config.yaml` and `actions/shared/db.js`. `naumanFirstProject-304500-stageAppBuilder.json` is a downloaded Console workspace file. `.gitignore` excludes all three, plus `node_modules/` and build output. A workspace file downloaded for a differently named workspace won't match its `*-stageAppBuilder.json` pattern, so add a pattern for it.
