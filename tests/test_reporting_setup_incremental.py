import contextlib
import csv
import io
import json
import os
import runpy
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path("analytics/reporting_setup.py").resolve()
CSV_HEADER = (
    "date,video_id,video_thumbnail_impressions,"
    "video_thumbnail_impressions_ctr\n"
)

class FakeCredentials:
    def __init__(self, **kwargs):
        self.token = "fake-token"
    def refresh(self, request):
        self.token = "fake-token-refreshed"

class FakeResponse:
    def __init__(self, text):
        self.text = text
    def raise_for_status(self):
        return None

class FakeRequest:
    def __init__(self, downloads):
        self.downloads = downloads
    def get(self, url, **kwargs):
        value = self.downloads[url]
        if isinstance(value, Exception):
            raise value
        return FakeResponse(value)

class FakeExecute:
    def __init__(self, value):
        self.value = value
    def execute(self):
        return self.value

class FakeReporting:
    def __init__(self, reports):
        self._reports = reports
    def reportTypes(self):
        return types.SimpleNamespace(
            list=lambda: FakeExecute({"reportTypes": [{"id": "channel_reach_combined_a1", "name": "Reach"}]})
        )
    def jobs(self):
        return self
    def list(self, **kwargs):
        return FakeExecute({"jobs": [{"id": "job-1", "name": "Reach job", "reportTypeId": "channel_reach_combined_a1"}]})
    def reports(self):
        return self
    def create(self, **kwargs):
        raise AssertionError("Unexpected job creation in test")
    def list_reports(self, **kwargs):
        return FakeExecute({"reports": self._reports})
    # The API client uses jobs().reports().list(...), while jobs().list(...) is also used.
    def list(self, **kwargs):
        if "jobId" in kwargs:
            return FakeExecute({"reports": self._reports})
        return FakeExecute({"jobs": [{"id": "job-1", "name": "Reach job", "reportTypeId": "channel_reach_combined_a1"}]})

class IncrementalReachIntegrationTests(unittest.TestCase):
    def run_script(self, reports, downloads, initial):
        temp = tempfile.TemporaryDirectory()
        root = Path(temp.name)
        (root / "analytics").mkdir()
        (root / "analytics" / "reach_daily.json").write_text(
            json.dumps(initial), encoding="utf-8"
        )
        fake_reporting = FakeReporting(reports)

        google = types.ModuleType("google")
        google.__path__ = []
        oauth2 = types.ModuleType("google.oauth2")
        oauth2.__path__ = []
        credentials_module = types.ModuleType("google.oauth2.credentials")
        credentials_module.Credentials = FakeCredentials
        auth = types.ModuleType("google.auth")
        auth.__path__ = []
        transport = types.ModuleType("google.auth.transport")
        transport.__path__ = []
        transport_requests = types.ModuleType("google.auth.transport.requests")
        transport_requests.Request = lambda: object()
        googleapiclient = types.ModuleType("googleapiclient")
        googleapiclient.__path__ = []
        discovery = types.ModuleType("googleapiclient.discovery")
        discovery.build = lambda *args, **kwargs: fake_reporting
        requests_module = types.ModuleType("requests")
        requests_module.get = FakeRequest(downloads).get

        modules = {
            "google": google,
            "google.oauth2": oauth2,
            "google.oauth2.credentials": credentials_module,
            "google.auth": auth,
            "google.auth.transport": transport,
            "google.auth.transport.requests": transport_requests,
            "googleapiclient": googleapiclient,
            "googleapiclient.discovery": discovery,
            "requests": requests_module,
        }
        env = {
            "YT_ANALYTICS_CLIENT_ID": "fake-client",
            "YT_ANALYTICS_CLIENT_SECRET": "fake-secret",
            "YT_ANALYTICS_REFRESH_TOKEN": "fake-refresh",
        }
        old_cwd = Path.cwd()
        try:
            os.chdir(root)
            with patch.dict(os.environ, env), patch.dict(sys.modules, modules):
                with contextlib.redirect_stdout(io.StringIO()):
                    runpy.run_path(str(SCRIPT), run_name="__main__")
            output = json.loads((root / "analytics" / "reach_daily.json").read_text(encoding="utf-8"))
            raw = json.loads((root / "analytics" / "reach_report.json").read_text(encoding="utf-8"))
            return output, raw
        finally:
            os.chdir(old_cwd)
            temp.cleanup()

    def base_initial(self, processed=None, daily=None):
        return {
            "meta": {"processedReports": processed or {}},
            "daily": daily or [],
            "videos": {},
        }

    def report(self, report_id="r1", start="2026-01-02T07:00:00Z", url="https://fake/report"):
        return {
            "id": report_id,
            "startTime": start,
            "endTime": "2026-01-03T07:00:00Z",
            "createTime": "2026-01-04T00:00:00Z",
            "downloadUrl": url,
        }

    def test_unchanged_report_is_not_downloaded(self):
        report = self.report()
        old_row = {"date": "2026-01-01", "videoId": "old", "thumbnailImpressions": 8,
                   "thumbnailClickRate": 0.1, "thumbnailClickRatePercent": 10.0}
        initial = self.base_initial({"2026-01-02T07:00:00Z|2026-01-03T07:00:00Z":
                                     {"id": "r1", "rowCount": 1}}, [old_row])
        output, raw = self.run_script([report], {}, initial)
        self.assertEqual(output["daily"], [old_row])
        self.assertEqual(output["meta"]["lastRunDownloadedReports"], 0)
        self.assertEqual(raw, [])

    def test_new_report_id_replaces_only_its_date_and_ctr_is_weighted(self):
        report = self.report("r2")
        processed = {"2026-01-02T07:00:00Z|2026-01-03T07:00:00Z":
                     {"id": "r1", "rowCount": 1}}
        old_day = {"date": "2026-01-01", "videoId": "old", "thumbnailImpressions": 50,
                   "thumbnailClickRate": 0.3, "thumbnailClickRatePercent": 30.0}
        other_day = {"date": "2026-01-02", "videoId": "keep", "thumbnailImpressions": 7,
                     "thumbnailClickRate": 0.2, "thumbnailClickRatePercent": 20.0}
        csv_data = (
            CSV_HEADER
            + "20260101,v1,100,0.1\n"
            + "20260101,v1,300,0.2\n"
        )
        output, raw = self.run_script([report], {report["downloadUrl"]: csv_data},
                                      self.base_initial(processed, [old_day, other_day]))
        self.assertEqual(len(raw), 2)
        self.assertEqual([r["videoId"] for r in output["daily"]], ["v1", "keep"])
        self.assertAlmostEqual(output["daily"][0]["thumbnailClickRate"], 0.175)
        self.assertEqual(output["daily"][1], other_day)
        self.assertEqual(output["meta"]["processedReports"][
            "2026-01-02T07:00:00Z|2026-01-03T07:00:00Z"]["id"], "r2")

    def test_download_failure_keeps_existing_rows_and_retries(self):
        report = self.report("r2")
        period = "2026-01-02T07:00:00Z|2026-01-03T07:00:00Z"
        old_row = {"date": "2026-01-01", "videoId": "old", "thumbnailImpressions": 8,
                   "thumbnailClickRate": 0.1, "thumbnailClickRatePercent": 10.0}
        output, raw = self.run_script([report], {report["downloadUrl"]: RuntimeError("simulated failure")},
                                      self.base_initial({period: {"id": "r1", "rowCount": 1}}, [old_row]))
        self.assertEqual(output["daily"], [old_row])
        self.assertEqual(output["meta"]["processedReports"][period]["id"], "r1")
        self.assertEqual(output["meta"]["lastRunFailedReports"], 1)
        self.assertEqual(raw, [])

    def test_empty_successful_report_clears_its_date_only(self):
        report = self.report()
        period = "2026-01-02T07:00:00Z|2026-01-03T07:00:00Z"
        old_day = {"date": "2026-01-01", "videoId": "old", "thumbnailImpressions": 8,
                   "thumbnailClickRate": 0.1, "thumbnailClickRatePercent": 10.0}
        other_day = {"date": "2026-01-02", "videoId": "keep", "thumbnailImpressions": 7,
                     "thumbnailClickRate": 0.2, "thumbnailClickRatePercent": 20.0}
        output, raw = self.run_script([report], {report["downloadUrl"]: CSV_HEADER},
                                      self.base_initial({period: {"id": "r0", "rowCount": 1}},
                                                        [old_day, other_day]))
        self.assertEqual(raw, [])
        self.assertEqual(output["daily"], [other_day])
        self.assertEqual(output["meta"]["lastRunDownloadedReports"], 1)

if __name__ == "__main__":
    unittest.main(verbosity=2)
