# Release guide: customer-welcome

Stage is the workspace `stageAppBuilder`. Lab 10 never releases to Production.

## Workflows

| Workflow | Trigger | Environment | Deploys |
|---|---|---|---|
| `checks.yml` | Called by the others | none | no |
| `pr_test.yml` | Pull request | `stage`, only for branches of this repo | no |
| `deploy_stage.yml` | Push to `main`, or Run workflow | `stage-deploy`, reviewer required | Stage |
| `deploy_prod.yml` | GitHub Release | `production`, reviewer required, no secrets | blocked |

```
pull request:  checks -> trusted test (skipped for forks)
Stage:         target -> checks -> approval -> deploy
Production:    evidence -> checks -> approval -> deploy
```

## Threats and controls

| Threat | Control |
|---|---|
| Fork code reads secrets | Forks run `checks.yml` only. `pull_request_target` is not used. |
| Deploy without review | `target` stops unless `stage-deploy` has a required reviewer. |
| Wrong workspace | The stored workspace name must equal `stageAppBuilder`. |
| Unreviewed commit | The commit must already be on `main`. |
| Overlapping deploys | One concurrency group per workspace. |
| Changed third-party action | Actions and the scanner image are pinned to full hashes. |
| Hidden build failure | `aio app build` exits 0 when a hook fails, so `checks.yml` runs the hooks separately. |
| Accidental Production release | Needs approved evidence and secrets that are not configured. |

One person writes, reviews and approves here. That is a deliberate pause, not an independent review.
A team should add a second reviewer and turn on **Prevent self-review**.

## Deploy to Stage

1. Merge a pull request whose checks pass.
2. Open the **Deploy to Stage** run. Check the workspace and commit in its summary.
3. Choose **Review deployments**, then **Approve and deploy**.
4. The deploy log says whether Commerce needs an app upgrade. It only plans one (`upgradeMode` is `manual`),
   so apply it in Commerce App Management.
   The deploy also publishes the `stageAppBuilder` extension points to the App Registry, where Commerce finds the
   Admin page. An upgrade reloads that page only if the `adminUi` config changed.
5. Run the Stage verification below.

## Stage verification

Use a made-up customer, never a real person.

1. Register one customer. The Admin page shows one `delivered` attempt with a capture ID.
2. Redeliver the same event. The response says `already_processed` and there is still one attempt.
3. Look up a customer with no attempts. The page says so, without an error.
4. Check the activation logs for names, emails, raw events and tokens. There must be none.

## Roll back and restore

1. Find the SHAs: `git log --format='%H %s' -5 main`.
2. **Actions > Deploy to Stage > Run workflow**, on `main`, with the last known-good SHA.
3. Approve, reinstall if the generated files differ, and repeat the Stage verification.
4. Repeat with the current SHA to restore it.

The commit must pass `checks.yml`, so nothing before the delivery-history release can be a target.
Database documents are not rolled back.

## Credentials

| Environment | Owner | Created | Rotate by | Reviewer |
|---|---|---|---|---|
| `stage` | nauman-krish | fill in | fill in | none |
| `stage-deploy` | nauman-krish | fill in | fill in | nauman-krish |
| `production` | not assigned | no credentials | no credentials | nauman-krish |

Rotate: in Developer Console add a second client secret, update `CLIENTSECRET` in `stage` and
`stage-deploy`, deploy and verify Stage, then delete the old secret.

Revoke after a leak: delete the client secret in Developer Console first, then replace it. A leaked
`AIO_RUNTIME_AUTH` also has to be replaced from a fresh workspace download.

Never rotate `CUSTOMER_KEY_SECRET` as routine. Every key changes, so existing history can no longer be
found and duplicate protection is lost for events already processed.
