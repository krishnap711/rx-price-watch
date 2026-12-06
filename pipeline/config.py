"""Settings for every source. Each URL can be overridden with an environment variable,
which is how the offline sample data (tests/make_sample_data.py) is plugged in."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("DATA_DIR", ROOT / "data"))

# Medicare Part D (data.cms.gov). The spending series id always serves the newest release.
CMS_API = os.environ.get("CMS_API", "https://data.cms.gov/data-api/v1/dataset")
PARTD_SPENDING_ID = os.environ.get("PARTD_SPENDING_ID", "7e0b4365-fd63-4a29-8f5e-e0ac9f66a81b")
PARTD_GEO_TITLE = "Medicare Part D Prescribers - by Geography and Drug"
# CMS's own catalog of every dataset release (DCAT); data.gov mirrors it
CMS_CATALOG = os.environ.get("CMS_CATALOG", "https://data.cms.gov/data.json")
PARTD_GEO_FALLBACK = {2023: "3463648b-1971-478d-84ca-80cadc758153",   # used only if both catalogs fail
                      2024: "9b4c142c-69cc-4a96-a09a-7cf2ba7f5816"}
STATES = ["New Jersey", "New York"]

# NADAC: one dataset per calendar year on data.medicaid.gov; file names change every week,
# so the download links are looked up from the catalog on each run.
MEDICAID_METASTORE = os.environ.get(
    "MEDICAID_METASTORE", "https://data.medicaid.gov/api/1/metastore/schemas/dataset/items")
DATAGOV_SEARCH = os.environ.get("DATAGOV_SEARCH", "https://catalog.data.gov/api/3/action/package_search")
NADAC_YEARS = int(os.environ.get("NADAC_YEARS", 3))          # current year + previous ones
NADAC_URLS = os.environ.get("NADAC_URLS")                    # "2025=/path.csv,2026=/path.csv" (offline)

# Medicare negotiated prices: CMS keeps one data file at a fixed address and replaces it whenever
# prices are announced, inflation-adjusted or ended. A .zip or a .csv path both work.
CMS_MFP_FILE = os.environ.get("CMS_MFP_FILE", "https://www.cms.gov/files/zip/selected-drug-list-mfp-data-file.zip")

# openFDA drug shortages (updated daily)
OPENFDA_SHORTAGES = os.environ.get("OPENFDA_SHORTAGES", "https://api.fda.gov/drug/shortages.json")

HEADERS = {"User-Agent": "rx-price-watch (public portfolio project; github.com/krishnap711/rx-price-watch)"}
