import os
import json
import csv
import io
from datetime import datetime
from zoneinfo import ZoneInfo

import requests

from collections import defaultdict

from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build


# =========================================================
# SETTINGS
# =========================================================

CLIENT_ID = os.environ["YT_ANALYTICS_CLIENT_ID"]
CLIENT_SECRET = os.environ["YT_ANALYTICS_CLIENT_SECRET"]
REFRESH_TOKEN = os.environ["YT_ANALYTICS_REFRESH_TOKEN"]

SCOPES = [
    "https://www.googleapis.com/auth/yt-analytics.readonly"
]

TARGET_REPORT_TYPE = "channel_reach_combined_a1"

REPORT_TYPES_PATH = "analytics/report_types.json"
JOB_PATH = "analytics/reporting_job.json"
REPORT_LIST_PATH = "analytics/reporting_reports.json"

# 全レポートの生データ
RAW_ROWS_PATH = "analytics/reach_report.json"

# サイトで使いやすい動画×日付集約データ
DAILY_PATH = "analytics/reach_daily.json"


# =========================================================
# HELPERS
# =========================================================

def safe_int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def safe_float(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def normalize_date(value):
    """
    Reporting API:
    20260903

    ↓

    2026-09-03
    """

    value = str(value or "").strip()

    if len(value) == 8 and value.isdigit():
        return (
            f"{value[0:4]}-"
            f"{value[4:6]}-"
            f"{value[6:8]}"
        )

    return value


def report_period_key(report):
    return (
        f"{report.get('startTime', '')}|"
        f"{report.get('endTime', '')}"
    )


def report_start_date(report):
    """
    YouTube Reporting APIの1日分の期間開始時刻を
    America/Los_Angelesの日付に変換する。
    """
    value = report.get("startTime")

    if not value:
        return None

    try:
        parsed = datetime.fromisoformat(
            value.replace("Z", "+00:00")
        )

        return (
            parsed
            .astimezone(ZoneInfo("America/Los_Angeles"))
            .date()
            .isoformat()
        )

    except (TypeError, ValueError):
        return None


def download_report(download_url, credentials):
    """
    Reporting APIのCSVをダウンロードして
    DictReaderの行一覧として返す。
    """

    response = requests.get(
        download_url,
        headers={
            "Authorization":
                f"Bearer {credentials.token}"
        },
        timeout=120
    )

    response.raise_for_status()

    csv_text = response.text

    reader = csv.DictReader(
        io.StringIO(csv_text)
    )

    return list(reader)


# =========================================================
# AUTH
# =========================================================

credentials = Credentials(
    token=None,
    refresh_token=REFRESH_TOKEN,
    token_uri="https://oauth2.googleapis.com/token",
    client_id=CLIENT_ID,
    client_secret=CLIENT_SECRET,
    scopes=SCOPES
)


reporting = build(
    "youtubereporting",
    "v1",
    credentials=credentials
)


print("YouTube Reporting API 接続成功")


# =========================================================
# REPORT TYPES
# =========================================================

response = (
    reporting
    .reportTypes()
    .list()
    .execute()
)


report_types = response.get(
    "reportTypes",
    []
)


print()
print(
    f"利用可能なレポートタイプ: "
    f"{len(report_types)}件"
)
print()


reach_reports = []


for report in report_types:

    report_id = report.get(
        "id",
        ""
    )

    name = report.get(
        "name",
        ""
    )

    if "reach" in report_id.lower():

        reach_reports.append(
            {
                "id": report_id,
                "name": name
            }
        )

        print(
            f"{report_id}"
            f"  |  "
            f"{name}"
        )


print()
print(
    f"Reach系レポート: "
    f"{len(reach_reports)}件"
)


with open(
    REPORT_TYPES_PATH,
    "w",
    encoding="utf-8"
) as f:

    json.dump(
        reach_reports,
        f,
        ensure_ascii=False,
        indent=2
    )


print()
print(
    f"{REPORT_TYPES_PATH} "
    "を保存しました"
)


# =========================================================
# CREATE / FIND REACH REPORT JOB
# =========================================================

print()
print(
    f"対象レポート: "
    f"{TARGET_REPORT_TYPE}"
)


jobs_response = (
    reporting
    .jobs()
    .list(
        includeSystemManaged=True
    )
    .execute()
)


jobs = jobs_response.get(
    "jobs",
    []
)


existing_job = None


for job in jobs:

    if (
        job.get("reportTypeId")
        == TARGET_REPORT_TYPE
    ):

        existing_job = job
        break


# =========================================================
# EXISTING JOB
# =========================================================

if existing_job:

    print()
    print(
        "既存のReachジョブが見つかりました"
    )

    print(
        "Job ID:",
        existing_job.get("id")
    )

    print(
        "Job Name:",
        existing_job.get("name")
    )


# =========================================================
# CREATE JOB
# =========================================================

else:

    print()
    print(
        "Reachジョブがないため"
        "新規作成します"
    )

    created_job = (
        reporting
        .jobs()
        .create(
            body={
                "reportTypeId":
                    TARGET_REPORT_TYPE,

                "name":
                    "YT Analytics Reach"
            }
        )
        .execute()
    )

    existing_job = created_job

    print()
    print(
        "Reachジョブ作成成功"
    )

    print(
        "Job ID:",
        created_job.get("id")
    )

    print(
        "Job Name:",
        created_job.get("name")
    )


# =========================================================
# SAVE JOB
# =========================================================

job_info = {

    "id":
        existing_job.get("id"),

    "name":
        existing_job.get("name"),

    "reportTypeId":
        existing_job.get(
            "reportTypeId"
        ),

    "createTime":
        existing_job.get(
            "createTime"
        )
}


with open(
    JOB_PATH,
    "w",
    encoding="utf-8"
) as f:

    json.dump(
        job_info,
        f,
        ensure_ascii=False,
        indent=2
    )


print()
print(
    f"{JOB_PATH} "
    "を保存しました"
)


# =========================================================
# LIST ALL GENERATED REPORTS
# =========================================================

job_id = existing_job.get("id")


print()
print(
    "生成済みReachレポートを確認します"
)


reports = []
page_token = None


while True:

    request_args = {
        "jobId": job_id
    }

    if page_token:
        request_args["pageToken"] = page_token

    reports_response = (
        reporting
        .jobs()
        .reports()
        .list(
            **request_args
        )
        .execute()
    )

    reports.extend(
        reports_response.get(
            "reports",
            []
        )
    )

    page_token = (
        reports_response.get(
            "nextPageToken"
        )
    )

    if not page_token:
        break


print()
print(
    f"生成済みレポート: "
    f"{len(reports)}件"
)


# =========================================================
# 同じ期間のレポートが複数ある場合、
# createTimeが新しい方を採用
# =========================================================

latest_by_period = {}


for report in reports:

    period_key = (
        report.get("startTime"),
        report.get("endTime")
    )

    previous = (
        latest_by_period.get(
            period_key
        )
    )

    if (
        previous is None
        or report.get(
            "createTime",
            ""
        )
        > previous.get(
            "createTime",
            ""
        )
    ):
        latest_by_period[
            period_key
        ] = report


reports = list(
    latest_by_period.values()
)


reports.sort(
    key=lambda report:
        report.get(
            "startTime",
            ""
        )
)


print(
    "期間重複整理後:",
    f"{len(reports)}件"
)


# =========================================================
# SAVE REPORT LIST
# =========================================================

report_list = []


for report in reports:

    report_info = {

        "id":
            report.get("id"),

        "startTime":
            report.get("startTime"),

        "endTime":
            report.get("endTime"),

        "createTime":
            report.get("createTime"),

        "downloadUrl":
            report.get("downloadUrl")
    }

    report_list.append(
        report_info
    )


with open(
    REPORT_LIST_PATH,
    "w",
    encoding="utf-8"
) as f:

    json.dump(
        report_list,
        f,
        ensure_ascii=False,
        indent=2
    )


print()
print(
    f"{REPORT_LIST_PATH} "
    "を保存しました"
)


# =========================================================
# NO REPORT
# =========================================================

if not reports:

    print()
    print(
        "まだReachレポートは"
        "生成されていません"
    )

    raise SystemExit(0)


# =========================================================
# REFRESH ACCESS TOKEN
# =========================================================

credentials.refresh(
    Request()
)


# =========================================================
# INCREMENTAL DOWNLOAD
#
# 前回成功した期間は再ダウンロードしない。
# 同じ期間に新しいレポートIDが発行された場合は
# その期間だけ取り直して既存の日別データを置き換える。
# =========================================================

existing_output = {}

if os.path.exists(DAILY_PATH):
    try:
        with open(
            DAILY_PATH,
            "r",
            encoding="utf-8"
        ) as f:
            existing_output = json.load(f)
    except (OSError, json.JSONDecodeError):
        existing_output = {}

existing_meta = existing_output.get("meta", {})
existing_daily_rows = existing_output.get("daily", [])

processed_reports = existing_meta.get(
    "processedReports",
    {}
)

if not isinstance(processed_reports, dict):
    processed_reports = {}

all_rows = []
successful_reports = 0
failed_reports = 0
affected_dates = set()

pending_reports = [
    report
    for report in reports
    if (
        processed_reports
        .get(report_period_key(report), {})
        .get("id")
        != report.get("id")
    )
]

print()
print(f"今回取得が必要なレポート: {len(pending_reports)}件")
print(f"前回までに処理済みの期間: {len(processed_reports)}件")

credentials.refresh(
    Request()
)

for index, report in enumerate(
    pending_reports,
    start=1
):
    download_url = report.get("downloadUrl")
    start_time = report.get("startTime", "")
    period_key = report_period_key(report)

    if not download_url:
        failed_reports += 1
        print(
            f"[{index}/{len(pending_reports)}] "
            f"{start_time} Download URLなし"
        )
        continue

    try:
        rows = download_report(
            download_url,
            credentials
        )

        all_rows.extend(rows)

        # レポートが0行でも、その期間の既存データを
        # 正しく空に置き換えられるよう期間開始日を記録する。
        start_date = report_start_date(report)

        if start_date:
            affected_dates.add(start_date)

        for row in rows:
            date_value = normalize_date(
                row.get("date")
            )

            if date_value:
                affected_dates.add(date_value)

        processed_reports[period_key] = {
            "id": report.get("id"),
            "rowCount": len(rows)
        }

        successful_reports += 1

        print(
            f"[{index}/{len(pending_reports)}] "
            f"{start_time} {len(rows)}行"
        )

    except Exception as error:
        failed_reports += 1

        print(
            f"[{index}/{len(pending_reports)}] "
            f"{start_time} 取得失敗:"
        )
        print(f"  {error}")

print()
print(f"今回の取得成功: {successful_reports}件")
print(f"今回の取得失敗: {failed_reports}件")
print(f"今回取得したRAWデータ: {len(all_rows)}行")
print(f"今回更新対象の日付: {len(affected_dates)}日")

# 生データは今回取得した分だけを一時保存する。
# サイト表示用の全期間データはreach_daily.jsonに保持する。
with open(
    RAW_ROWS_PATH,
    "w",
    encoding="utf-8"
) as f:
    json.dump(
        all_rows,
        f,
        ensure_ascii=False,
        indent=2
    )

print()
print(
    f"{RAW_ROWS_PATH} に今回取得分のみ保存しました"
)


# =========================================================
# VALIDATE COLUMNS
# =========================================================

required_columns = {
    "date",
    "video_id",
    "video_thumbnail_impressions",
    "video_thumbnail_impressions_ctr"
}


if all_rows:

    actual_columns = set(
        all_rows[0].keys()
    )

    missing_columns = (
        required_columns
        - actual_columns
    )

    if missing_columns:

        print()
        print(
            "必要なカラムがありません:"
        )

        for column in sorted(
            missing_columns
        ):
            print(
                f"  - {column}"
            )

        raise RuntimeError(
            "Reach report column error"
        )


# =========================================================
# AGGREGATE
#
# date × video_id
#
# impressions:
#   合計
#
# click rate:
#   impressions加重平均
#
# CTR raw value:
#   0 ～ 1
#
# 例:
#   0.1111 = 11.11%
# =========================================================

aggregate = defaultdict(
    lambda: {
        "impressions": 0,
        "weightedClickRate": 0.0
    }
)


for row in all_rows:

    date_value = normalize_date(
        row.get("date")
    )

    video_id = str(
        row.get(
            "video_id",
            ""
        )
    ).strip()

    if (
        not date_value
        or not video_id
    ):
        continue

    impressions = safe_int(
        row.get(
            "video_thumbnail_impressions"
        )
    )

    click_rate = safe_float(
        row.get(
            "video_thumbnail_impressions_ctr"
        )
    )

    key = (
        date_value,
        video_id
    )

    aggregate[
        key
    ][
        "impressions"
    ] += impressions

    aggregate[
        key
    ][
        "weightedClickRate"
    ] += (
        impressions
        * click_rate
    )


# =========================================================
# CREATE DAILY OUTPUT
# =========================================================

daily_rows = []


for (
    date_value,
    video_id
), values in aggregate.items():

    impressions = values[
        "impressions"
    ]

    if impressions > 0:

        click_rate = (
            values[
                "weightedClickRate"
            ]
            / impressions
        )

    else:

        click_rate = 0.0


    daily_rows.append(
        {
            "date":
                date_value,

            "videoId":
                video_id,

            "thumbnailImpressions":
                impressions,

            # 0～1
            "thumbnailClickRate":
                round(
                    click_rate,
                    8
                ),

            # サイト表示用 %
            "thumbnailClickRatePercent":
                round(
                    click_rate * 100,
                    2
                )
        }
    )


# 今回取得できた期間だけ既存データを置き換える。
# 取得失敗した期間は既存データを保持し、次回実行時に再試行する。
if affected_dates:
    daily_rows = [
        row
        for row in existing_daily_rows
        if row.get("date") not in affected_dates
    ] + daily_rows
else:
    daily_rows = list(existing_daily_rows)


daily_rows.sort(
    key=lambda row: (
        row["date"],
        row["videoId"]
    )
)


# =========================================================
# VIDEO SUMMARY
# =========================================================

video_summary_temp = defaultdict(
    lambda: {
        "impressions": 0,
        "weightedClickRate": 0.0
    }
)


for row in daily_rows:

    video_id = row[
        "videoId"
    ]

    impressions = row[
        "thumbnailImpressions"
    ]

    click_rate = row[
        "thumbnailClickRate"
    ]

    video_summary_temp[
        video_id
    ][
        "impressions"
    ] += impressions

    video_summary_temp[
        video_id
    ][
        "weightedClickRate"
    ] += (
        impressions
        * click_rate
    )


video_summary = {}


for (
    video_id,
    values
) in video_summary_temp.items():

    impressions = values[
        "impressions"
    ]

    if impressions > 0:

        click_rate = (
            values[
                "weightedClickRate"
            ]
            / impressions
        )

    else:

        click_rate = 0.0


    video_summary[
        video_id
    ] = {
        "thumbnailImpressions":
            impressions,

        "thumbnailClickRate":
            round(
                click_rate,
                8
            ),

        "thumbnailClickRatePercent":
            round(
                click_rate * 100,
                2
            )
    }


# =========================================================
# SAVE SITE DATA
# =========================================================

dates = [
    row["date"]
    for row in daily_rows
]


output = {

    "meta": {
        "reportType":
            TARGET_REPORT_TYPE,

        "reportCount":
            len(reports),

        "successfulReports":
            len(processed_reports),

        "failedReports":
            sum(
                1
                for report in reports
                if (
                    processed_reports
                    .get(report_period_key(report), {})
                    .get("id")
                    != report.get("id")
                )
            ),

        "rawRowCount":
            sum(
                int(value.get("rowCount", 0))
                for value in processed_reports.values()
            ),

        "processedReports":
            processed_reports,

        "lastRunDownloadedReports":
            successful_reports,

        "lastRunFailedReports":
            failed_reports,

        "dailyRowCount":
            len(daily_rows),

        "firstDate":
            min(dates)
            if dates
            else None,

        "lastDate":
            max(dates)
            if dates
            else None,

        "clickRateScale":
            "ratio_0_to_1"
    },

    "daily":
        daily_rows,

    "videos":
        video_summary
}


with open(
    DAILY_PATH,
    "w",
    encoding="utf-8"
) as f:

    json.dump(
        output,
        f,
        ensure_ascii=False,
        indent=2
    )


print()
print(
    f"{DAILY_PATH} "
    "を保存しました"
)


# =========================================================
# RESULT
# =========================================================

print()
print(
    "================================"
)

print(
    "Reachデータ更新完了"
)

print(
    "================================"
)

print(
    "対象レポート:",
    len(reports),
    "件"
)

print(
    "今回取得したRAW行数:",
    len(all_rows)
)

print(
    "処理済みレポート期間:",
    len(processed_reports)
)

print(
    "動画×日付:",
    len(daily_rows),
    "行"
)

print(
    "動画数:",
    len(video_summary),
    "本"
)


if dates:

    print(
        "データ期間:",
        min(dates),
        "～",
        max(dates)
    )
