# To do

## Direct instrument upload (CellDrop / DS-Series)

The instruments run on a Raspberry Pi 4, so they could upload results to Data
Vault themselves over HTTPS, with no network folder, lab computer or cloud
account in between.

- [ ] Extend `POST /api/ingest` to accept per-sample images (bf, red, green,
      result) and the PDF report, attached with the same matching as folder
      sync (`src/lib/sampleFiles.ts`: result ID + instrument serial + created time).
- [ ] Write an API spec for the instrument software team: auth with an
      instrument API key, request format, idempotent retries, error codes.
- [ ] Instrument side (firmware team): "Send to Data Vault" setting (enter API
      key once), offline queue with retry, background upload of images.

## Cloud folder sync setup

- [ ] Microsoft (OneDrive / SharePoint): register the Azure app and set
      `MS_CLIENT_ID` and `MS_CLIENT_SECRET` on Netlify.
- [ ] Optional: a dedicated Google Drive service account
      (`GOOGLE_DRIVE_CLIENT_EMAIL` / `GOOGLE_DRIVE_PRIVATE_KEY`); until then
      Drive sync uses the Firebase Admin service account.

## Dashboard and hub pages

- [ ] Hub pages load the latest 100 samples of every type and then filter to
      the hub, so a hub can show fewer than 100 rows per page. Query by
      `sampleType` per hub instead; needs composite indexes
      (userId/sharedWithLabId + sampleType + measuredAt).
- [ ] "Recently imported" rows open the hub page; filter it to that import.
