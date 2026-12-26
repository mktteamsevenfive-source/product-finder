# GitHub Actions: Winspeed to Supabase

The workflow in `.github/workflows/sync-winspeed.yml` reads spreadsheet
`1gDombJZC5z5YDIJYW4jtjpOafMzbZeU-QdyMkpGnUgE`, reuses
`cloud-run-sync/main.py`, and runs daily at 01:17 Bangkok time. You can also
start it manually from the Actions tab. It reads `winspeed_data`, joins
`GoodMarketName`, `หมวด`, and `หน่วยนับสินค้า` from `Stock all new` by GoodID,
and reads `user`. It then uses PostgreSQL `COPY` and a transaction to upsert products and the
`app_users` allowlist. It also refreshes `Warehouse_Location!A:G` into the
`warehouse_locations` table. The product importer skips the extra blank column after
GoodID in this spreadsheet.

The `incoming` tab is replaced in full in `incoming_shipments` on each run. Columns
are found by header name, so they may move. If the tab or a required header is
missing, the run logs a warning, keeps the existing rows, and still syncs products.

## 1. Configure Google Cloud identity once

Run these commands in PowerShell after installing and authenticating the
`gcloud` CLI. Use the same Google Cloud project that owns or can access the
spreadsheet. Workload Identity Federation lets GitHub exchange a short-lived
OIDC token instead of storing a long-lived service-account key.

```powershell
$ProjectId = "YOUR_GCP_PROJECT_ID"
$ProjectNumber = gcloud projects describe $ProjectId --format="value(projectNumber)"
$ServiceAccount = "github-winspeed-sync@$ProjectId.iam.gserviceaccount.com"
$PoolId = "product-finder"
$ProviderId = "github"
$PoolResource = "projects/$ProjectNumber/locations/global/workloadIdentityPools/$PoolId"

gcloud config set project $ProjectId
gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com sheets.googleapis.com
gcloud iam service-accounts create github-winspeed-sync
gcloud iam workload-identity-pools create $PoolId --location="global" --display-name="GitHub Actions"

gcloud iam workload-identity-pools providers create-oidc $ProviderId `
  --location="global" `
  --workload-identity-pool $PoolId `
  --display-name="product-finder main branch" `
  --issuer-uri="https://token.actions.githubusercontent.com" `
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" `
  --attribute-condition="assertion.repository == 'analystsevenfive/product-finder' && assertion.ref == 'refs/heads/main'"

gcloud iam service-accounts add-iam-policy-binding $ServiceAccount `
  --role="roles/iam.workloadIdentityUser" `
  --member="principalSet://iam.googleapis.com/$PoolResource/attribute.repository/analystsevenfive/product-finder"
```

Share the Google spreadsheet with `$ServiceAccount` as a **Viewer**. No Google
service-account key is needed.

## 2. Add GitHub configuration

In the GitHub repository, open **Settings > Secrets and variables > Actions**.

Add these repository variables (or repository secrets if you already configured
them there; the workflow accepts either). Use the numeric **Project number**
from Google Cloud, not the project ID, in the provider resource name:

- `GCP_WORKLOAD_IDENTITY_PROVIDER`: `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/product-finder/providers/github`
- `GCP_SERVICE_ACCOUNT`: `github-winspeed-sync@premium-origin-454810-s8.iam.gserviceaccount.com`

Add this repository secret:

- `SUPABASE_DATABASE_URL`: the Supabase PostgreSQL **Session pooler** connection string (port 5432), copied from Supabase Dashboard > Connect. It contains the database password; never commit it to the repository.

## 3. First run

Before switching, turn off the old daily Apps Script trigger so two syncs do
not write to Supabase at once. Push the workflow to the repository's default
branch, open **Actions > Sync Winspeed to Supabase > Run workflow**, and check
that the log ends with `Sync completed successfully`. The scheduled workflow
only runs when its file is on the default branch; GitHub may delay a scheduled
run during periods of high Actions load.

`PRUNE_STALE_PRODUCTS` defaults to `false`; this job will not delete stale
products. The users allowlist is refreshed from the `user` tab.
