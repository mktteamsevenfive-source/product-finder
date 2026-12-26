# Cloud Run Job: Winspeed sheet to Supabase

This job reads `winspeed_data!A:Z`, `Stock all new!A:I`,
`Warehouse_Location!A:G`, and `user!A:D` through the Google Sheets API,
keeps the first row for each GoodID, loads products into temporary PostgreSQL
tables with `COPY`, and upserts products and the app user allowlist in one
database transaction. It skips the extra blank column after GoodID in the
configured source spreadsheet. `GoodMarketName`, `หมวด`, and `หน่วยนับสินค้า`
are joined from `Stock all new` by GoodID and stored as `good_market_name`,
`category`, and `unit_name`. The web app and its Supabase Auth setup remain unchanged.
Warehouse locations are stored in the separate `warehouse_locations` table and
are refreshed as one authoritative snapshot in the same database transaction.

## One-time Google Cloud setup

1. Create or select a Google Cloud project and enable billing.
2. Enable the Cloud Run, Cloud Build, Artifact Registry, Secret Manager,
   Cloud Scheduler, and Google Sheets APIs.
3. Create a service account for this job. Share the spreadsheet with that
   service account email as a Viewer. Do not create or download a service
   account key; Cloud Run uses its attached identity.
4. In Supabase Dashboard, copy the PostgreSQL **Session pooler** connection
   string (port 5432) from Connect. Store it as a Secret Manager secret named
   `supabase-database-url`. Do not put it in this repository or ordinary
   environment variables. Use Google Cloud Console > Security > Secret Manager
   to create the secret and paste the connection string as its secret value.
5. Grant the Cloud Run job service account `Secret Manager Secret Accessor`
   on that secret.
6. Create a second service account for Cloud Scheduler. It needs the `Cloud Run
   Invoker` role on the `winspeed-sync` job.

## Build and deploy (PowerShell)

Run from the repository root. Replace the project ID and service account email.
Enter the database password into Secret Manager separately; it is never part
of these commands.

```powershell
$ProjectId = "YOUR_GCP_PROJECT_ID"
$Region = "asia-southeast1"
$ServiceAccount = "winspeed-sync@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com"
$SchedulerServiceAccount = "winspeed-scheduler@YOUR_GCP_PROJECT_ID.iam.gserviceaccount.com"
$Image = "$Region-docker.pkg.dev/$ProjectId/cloud-run-jobs/winspeed-sync:latest"

gcloud config set project $ProjectId
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com cloudscheduler.googleapis.com sheets.googleapis.com
gcloud iam service-accounts create winspeed-sync
gcloud iam service-accounts create winspeed-scheduler
gcloud artifacts repositories create cloud-run-jobs --repository-format=docker --location=$Region
gcloud builds submit --tag $Image .\cloud-run-sync

gcloud run jobs deploy winspeed-sync `
  --image $Image `
  --region $Region `
  --service-account $ServiceAccount `
  --set-env-vars "GOOGLE_SHEET_ID=1gDombJZC5z5YDIJYW4jtjpOafMzbZeU-QdyMkpGnUgE,GOOGLE_SHEET_RANGE=winspeed_data!A:Z,GOOGLE_STOCK_SHEET_RANGE='Stock all new'!A:I,GOOGLE_WAREHOUSE_LOCATION_RANGE=Warehouse_Location!A:G,GOOGLE_SHEET_COLUMN_OFFSET=1,GOOGLE_USER_SHEET_RANGE=user!A:D,PRUNE_STALE_PRODUCTS=false" `
  --set-secrets "DATABASE_URL=supabase-database-url:latest" `
  --tasks 1 `
  --max-retries 2 `
  --task-timeout 30m `
  --memory 1Gi `
  --cpu 2
```

Start one run and inspect its logs:

```powershell
gcloud run jobs execute winspeed-sync --region $Region --wait
```

After confirming a full successful run, set the scheduler service account and
create the daily trigger (replace the placeholder email):

```powershell
$RunJobUri = "https://run.googleapis.com/v2/projects/$ProjectId/locations/$Region/jobs/winspeed-sync`:run"

gcloud run jobs add-iam-policy-binding winspeed-sync `
  --region $Region `
  --member "serviceAccount:$SchedulerServiceAccount" `
  --role "roles/run.invoker"

gcloud scheduler jobs create http winspeed-sync-daily `
  --location $Region `
  --schedule "0 1 * * *" `
  --time-zone "Asia/Bangkok" `
  --uri $RunJobUri `
  --http-method POST `
  --oauth-service-account-email $SchedulerServiceAccount `
  --message-body "{}"
```

Keep `PRUNE_STALE_PRODUCTS=false` unless stale Winspeed products should be
deleted after a complete import.

## Notes

- The database transaction sets a 10-minute statement timeout for this import
  only; it does not change the timeout for other Supabase users.
- The database user in the Session pooler URL must be allowed to create a
  temporary table and insert/update `public.products`.
- The job reads the sheet in 2,000-row pages, avoiding one oversized Sheets API
  response.
- A failed database transaction rolls back the import. Cloud Run can retry
  without leaving partially committed batches.
- The script maps the same 25 sheet columns used by `gas_sync_to_supabase.js`.
- Product and user changes commit together. If either import fails, PostgreSQL
  rolls back both, preventing a partially refreshed allowlist.
