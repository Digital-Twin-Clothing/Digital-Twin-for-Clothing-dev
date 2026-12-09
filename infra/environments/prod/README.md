# Prod environment

Terraform for prod, built the same way as `infra/environments/dev` and from the same modules. The same pipeline (`.github/workflows/terraform.yml`) runs it: a pull request into `infrastructure` gets a plan for dev and for prod, and a merge applies dev and then prod. After each apply, a second plan must show no changes.

| What | Value |
|---|---|
| Site | https://digital-twin-for-clothing-prod-git-878155745446.europe-west1.run.app |
| Cloud Run service | `digital-twin-for-clothing-prod-git`, europe-west1, with the web app and the try-on service as two containers |
| Code | Built from the prod repository's `main` by its Cloud Build trigger. Terraform owns the settings and ignores image changes, the same as dev. |
| Runtime account | `web-app-prod` (its own, separate from dev) |
| Secrets | Dev's: `auth-secret-dev`, `resend-api-key-dev`, `google-oauth-client-secret-dev` (see "Shared with dev") |
| Storage | Dev's: `digital-twin-clothing-dev-app-storage`, `digital-twin-clothing-dev-tryon-data` |
| Network | Subnet `digital-twin-prod-europe-west1` (10.20.0.0/24) in the dev network, and firewall rule `avatar-worker-prod-ingress` (port 8000 to the GPU worker) |
| State | `gs://digital-twin-clothing-tfstate`, prefix `prod` |

## Shared with dev

- **Google Cloud project.** The separate project `digital-twin-clothing-prod` is not available to the team, so prod runs in `digital-twin-clothing` with its own service, runtime account and subnet.
- **Data: the Firestore database, secrets and buckets.** The app reads only a project ID, so prod and dev must use the same database. The secrets and buckets are shared with it on purpose: with separate buckets, accounts in the shared database would point at photos and avatars in the other environment's bucket, and deleting an account on one site would leave its files in the other. The same sign-in secret also means one sign-in works on both sites. Dev's Terraform owns these; prod only gets access to them. A fully separate prod needs its own project.
- **GPU worker VM** (`avatar-worker-v100-dev`, created outside Terraform). It is usually switched off to save cost and stops itself 90 minutes after it starts.

## Turning the GPU on for prod

1. Start the VM: `gcloud compute instances start avatar-worker-v100-dev --zone us-central1-a`. Wait until `curl localhost:8000/health` on the VM returns `{"ok":true}`.
2. In a pull request, set `gpu_worker_enabled = true` in `prod.tfvars`. Merge it; the pipeline applies it.
3. When you are done, set it back to `false` in a pull request, then stop the VM.

While `gpu_worker_enabled` is `false`, prod builds a labelled stand-in body ("A stand-in body scaled to your height"), so no request fails when the GPU is off.

## One-time step (project Owner)

`web-app-prod` needs access to the database before the service switches to it:

```bash
gcloud projects add-iam-policy-binding digital-twin-clothing --member=serviceAccount:web-app-prod@digital-twin-clothing.iam.gserviceaccount.com --role=roles/datastore.user
```

This is a project-wide role, which the pipeline account is not allowed to grant (the same as for dev in `infra/bootstrap`). For the first apply, the account was created first with `-target=module.app.google_service_account.app`, then this command was run, then the full apply.

## History

The service, subnet and firewall rule were first created by hand on 8 Dec 2026 for the v1.0.0 release. `imports.tf` brings them under Terraform without recreating them, so the prod address does not change.
