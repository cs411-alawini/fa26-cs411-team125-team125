# Start FareWise

Run each numbered step in a separate terminal, starting from the repository root.
You’ll need Python 3, Node.js 18 or later with npm, and `cloud-sql-proxy` on your `PATH`.
The proxy uses Google Application Default Credentials with access to the Cloud SQL instance.
Set `DB_USER` and `DB_PASSWORD` in `backend/.env` for the Flask backend.

Before using route deletion, apply `backend/saved_route_delete_trigger.sql` once
to the `cs411_project` database with a MySQL client that supports `DELIMITER`
(such as the `mysql` CLI). The trigger records deleted routes in
`Saved_Route_Deletion_Audit`.

## 1. Start the Cloud SQL proxy

```bash
cloud-sql-proxy \
  --port 3307 \
  'project-f1c5e4ab-48d1-4f90-a76:us-east1:free-trial-first-project'
```

Wait for the proxy to report that it’s listening on `127.0.0.1:3307`.

## 2. Start the Python backend

If you’re setting up a fresh checkout without `.venv`, create it and install the dependencies:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
```

Activate the existing or newly created environment and start Flask:

```bash
source .venv/bin/activate
python backend/app.py
```

Flask listens on `127.0.0.1:5001`.

## 3. Start the frontend

```bash
cd app
npm start
```

Keep all three terminals running. Open http://localhost:3000 and try a search from EWR to LAX.
