# FareWise frontend

The basic origin/destination search calls the Python Flask backend at
`http://localhost:5001/api/flights`. It displays up to 20 historical fare records,
cheapest first. Other features remain previews; additional filters and saving
are disabled until their Python endpoints are implemented.

## Run locally

Follow the [FareWise startup guide](../README.md) to start the Cloud SQL proxy,
activate the repo’s `.venv`, and run Flask and the frontend.

Open http://localhost:3000, enter airport codes such as EWR and LAX, then click
**Search flights**. No npm dependencies are needed for the static frontend.
The API response is rendered into a table; no matching records shows an empty
state, and failed requests show an error. Search uses airport codes, not city names.

The Python backend is in `../backend/`. No Express backend is used.
`db/schema.sql` is retained only as a reference and is not executed.
