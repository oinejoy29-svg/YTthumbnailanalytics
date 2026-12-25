/* Remove obsolete local state from the retired stream-clips feature. */
try {
  [
    "creativeDeskStreamClips",
    "creativeDeskSeenStreams",
    "creativeDeskPostedStreams",
    "creativeDeskExpiredStreams"
  ].forEach(key => localStorage.removeItem(key));
} catch (error) {
  console.warn("Legacy stream state cleanup skipped:", error);
}

/* =========================================================
   POSTING CALENDAR
========================================================= */

let postingCalendarData = {
  videos: []
};

let postingCalendarMonth =
  null;

let postingRecommendation =
  null;


function postingDateObj(
  date
) {

  return new Date(
    `${date}T00:00:00+09:00`
  );

}


function postingDateToIso(
  date
) {

  const year =
    date.getFullYear();

  const month =
    String(
      date.getMonth() + 1
    ).padStart(
      2,
      "0"
    );

  const day =
    String(
      date.getDate()
    ).padStart(
      2,
      "0"
    );

  return (
    `${year}-${month}-${day}`
  );

}


function postingTodayJST() {

  const parts =
    new Intl.DateTimeFormat(
      "en-CA",
      {
        timeZone:
          "Asia/Tokyo",

        year:
          "numeric",

        month:
          "2-digit",

        day:
          "2-digit"
      }
    )
      .formatToParts(
        new Date()
      );

  const get =
    type =>
      parts.find(
        part =>
          part.type === type
      )?.value || "";

  return (
    `${get("year")}-` +
    `${get("month")}-` +
    `${get("day")}`
  );

}


function postingMonthDay(
  date
) {

  if (!date) {
    return "—";
  }

  const [
    ,
    month,
    day
  ] =
    date
      .split("-")
      .map(Number);

  return (
    `${month}/${day}`
  );

}


function postingDiffDays(
  later,
  earlier
) {

  return Math.round(
    (
      postingDateObj(later) -
      postingDateObj(earlier)
    ) /
    86400000
  );

}


function postingAddDays(
  dateString,
  days
) {

  const date =
    postingDateObj(
      dateString
    );

  date.setDate(
    date.getDate() +
    days
  );

  return postingDateToIso(
    date
  );

}


function postingEscapeHtml(
  value
) {

  return String(
    value ?? ""
  )
    .replace(
      /[&<>"']/g,
      char =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;"
        }[char])
    );

}


/* =========================================================
   POSTING INTERVALS
========================================================= */

function uniquePostingDates() {

  return [
    ...new Set(
      postingCalendarData.videos
        .map(
          video =>
            video.date
        )
        .filter(Boolean)
    )
  ]
    .sort();

}


function averagePostingIntervals(
  dates
) {

  if (
    dates.length <
    2
  ) {

    return 0;

  }

  const intervals =
    [];

  for (
    let i = 1;
    i < dates.length;
    i++
  ) {

    intervals.push(
      Math.max(
        0,
        postingDiffDays(
          dates[i],
          dates[i - 1]
        )
      )
    );

  }

  return (
    intervals.reduce(
      (a, b) =>
        a + b,
      0
    ) /
    intervals.length
  );

}


function calculatePostingRecommendation() {

  const dates =
    uniquePostingDates();

  if (
    !dates.length
  ) {

    return null;

  }

  const recentDates =
    dates.slice(
      -11
    );

  const recent =
    averagePostingIntervals(
      recentDates
    );

  const all =
    averagePostingIntervals(
      dates
    );

  let weightedInterval;

  if (
    recent > 0 &&
    all > 0
  ) {

    weightedInterval =
      recent *
      .65 +
      all *
      .35;

  } else {

    weightedInterval =
      recent ||
      all ||
      1;

  }

  const latestPost =
    dates.at(-1);

  const center =
    postingAddDays(
      latestPost,
      Math.max(
        1,
        Math.round(
          weightedInterval
        )
      )
    );

  const start =
    postingAddDays(
      center,
      -1
    );

  const end =
    postingAddDays(
      center,
      1
    );

  return {
    recent,
    all,
    weightedInterval,
    latestPost,
    center,
    start,
    end
  };

}


/* =========================================================
   POSTING SUMMARY
========================================================= */

function renderPostingSummary() {

  postingRecommendation =
    calculatePostingRecommendation();

  const recentElement =
    document.getElementById(
      "recentPostInterval"
    );

  const allElement =
    document.getElementById(
      "allPostInterval"
    );

  const recommendedElement =
    document.getElementById(
      "recommendedWindow"
    );

  if (
    !recentElement ||
    !allElement ||
    !recommendedElement
  ) {
    return;
  }

  if (
    !postingRecommendation
  ) {

    recentElement.textContent =
      "—";

    allElement.textContent =
      "—";

    recommendedElement.textContent =
      "—";

    return;

  }

  recentElement.textContent =
    postingRecommendation.recent
      .toFixed(1);

  allElement.textContent =
    postingRecommendation.all
      .toFixed(1);

  recommendedElement.textContent =
    `${postingMonthDay(
      postingRecommendation.start
    )}〜${postingMonthDay(
      postingRecommendation.end
    )}`;

  if (
    !postingCalendarMonth
  ) {

    const initialDate =
      postingDateObj(
        postingRecommendation.start
      );

    postingCalendarMonth =
      new Date(
        initialDate.getFullYear(),
        initialDate.getMonth(),
        1
      );

  }

}


/* =========================================================
   POSTING CALENDAR
========================================================= */

function postingVideosForDate(
  date
) {

  return postingCalendarData.videos
    .filter(
      video =>
        video.date ===
        date
    );

}


function isPostingRecommendationDate(
  date
) {

  if (
    !postingRecommendation
  ) {

    return false;

  }

  return (
    date >=
      postingRecommendation.start &&
    date <=
      postingRecommendation.end
  );

}


function renderPostingCalendar() {

  const grid =
    document.getElementById(
      "calendarGrid"
    );

  const monthLabel =
    document.getElementById(
      "calendarMonthLabel"
    );

  if (
    !grid ||
    !monthLabel
  ) {
    return;
  }

  if (
    !postingCalendarMonth
  ) {

    const today =
      postingDateObj(
        postingTodayJST()
      );

    postingCalendarMonth =
      new Date(
        today.getFullYear(),
        today.getMonth(),
        1
      );

  }

  const year =
    postingCalendarMonth
      .getFullYear();

  const month =
    postingCalendarMonth
      .getMonth();

  monthLabel.textContent =
    `${year}年${month + 1}月`;

  const firstDay =
    new Date(
      year,
      month,
      1
    );

  const lastDay =
    new Date(
      year,
      month + 1,
      0
    );

  const startBlank =
    firstDay.getDay();

  const days =
    lastDay.getDate();

  const cells =
    [];

  for (
    let i = 0;
    i < startBlank;
    i++
  ) {

    cells.push(`
      <div class="calendar-day empty"></div>
    `);

  }

  for (
    let day = 1;
    day <= days;
    day++
  ) {

    const date =
      postingDateToIso(
        new Date(
          year,
          month,
          day
        )
      );

    const videos =
      postingVideosForDate(
        date
      );

    const recommended =
      isPostingRecommendationDate(
        date
      );

    const today =
      date ===
      postingTodayJST();

    cells.push(`
      <div
        class="
          calendar-day
          ${recommended ? "recommended-day" : ""}
          ${today ? "today" : ""}
        "
      >

        <span class="calendar-date">
          ${day}
        </span>

        <div class="calendar-posts">

          ${videos
            .map(
              video => `
                <div
                  class="calendar-post"
                  title="${postingEscapeHtml(video.title || "")}"
                >

                  <img
                    src="${postingEscapeHtml(video.thumbnail || "")}"
                    alt=""
                    loading="lazy"
                  >

                  <span class="calendar-post-title">
                    ${postingEscapeHtml(video.title || "")}
                  </span>

                </div>
              `
            )
            .join("")
          }

        </div>

        ${
          recommended &&
          !videos.length
            ? `
              <span class="recommend-badge">
                RECOMMENDED
              </span>
            `
            : ""
        }

      </div>
    `);

  }

  const remainder =
    cells.length %
    7;

  if (
    remainder !==
    0
  ) {

    const missing =
      7 -
      remainder;

    for (
      let i = 0;
      i < missing;
      i++
    ) {

      cells.push(`
        <div class="calendar-day empty"></div>
      `);

    }

  }

  grid.innerHTML =
    cells.join("");

}


/* =========================================================
   POSTING CALENDAR CONTROLS
========================================================= */

function setupPostingCalendarControls() {

  const previousButton =
    document.getElementById(
      "prevMonth"
    );

  const nextButton =
    document.getElementById(
      "nextMonth"
    );

  previousButton?.addEventListener(
    "click",
    () => {

      postingCalendarMonth =
        new Date(
          postingCalendarMonth.getFullYear(),
          postingCalendarMonth.getMonth() - 1,
          1
        );

      renderPostingCalendar();

    }
  );

  nextButton?.addEventListener(
    "click",
    () => {

      postingCalendarMonth =
        new Date(
          postingCalendarMonth.getFullYear(),
          postingCalendarMonth.getMonth() + 1,
          1
        );

      renderPostingCalendar();

    }
  );

}


/* =========================================================
   POSTING CALENDAR DATA
========================================================= */

async function loadPostingCalendar() {

  try {

    const response =
      await fetch(
        "../data.json?ts=" +
        Date.now(),
        {
          cache:
            "no-store"
        }
      );

    if (
      !response.ok
    ) {

      throw new Error(
        `HTTP ${response.status}`
      );

    }

    const data =
      await response.json();

    postingCalendarData.videos =
      Array.isArray(
        data.videos
      )
        ? data.videos
        : [];

    renderPostingSummary();
    renderPostingCalendar();
    setupPostingCalendarControls();

  } catch (error) {

    console.error(
      "Posting calendar load failed:",
      error
    );

  }

}


loadPostingCalendar();


/* =========================================================
   ≒JOY SCHEDULE
========================================================= */

const scheduleCalendarGrid =
  document.getElementById(
    "scheduleCalendarGrid"
  );

const scheduleMonthTitle =
  document.getElementById(
    "scheduleMonthTitle"
  );

const schedulePrevMonth =
  document.getElementById(
    "schedulePrevMonth"
  );

const scheduleNextMonth =
  document.getElementById(
    "scheduleNextMonth"
  );

const scheduleDetail =
  document.getElementById(
    "scheduleDetail"
  );

const scheduleDetailOverlay =
  document.getElementById(
    "scheduleDetailOverlay"
  );

let selectedScheduleEvent =
  null;

const scheduleToday =
  new Date();

let scheduleCurrentYear =
  scheduleToday.getFullYear();

let scheduleCurrentMonth =
  scheduleToday.getMonth();

const SCHEDULE_STATE_KEY =
  "creativeDeskScheduleState";

const SCHEDULE_DELETED_KEY =
  "creativeDeskDeletedSchedule";

let scheduleEvents = [];

let scheduleDeletedIds =
  new Set();

function loadScheduleLocalState() {

  let savedState = {};

  try {

    savedState =
      JSON.parse(
        localStorage.getItem(
          SCHEDULE_STATE_KEY
        ) || "{}"
      );

  } catch (error) {

    savedState = {};

  }

  try {

    scheduleDeletedIds =
      new Set(
        JSON.parse(
          localStorage.getItem(
            SCHEDULE_DELETED_KEY
          ) || "[]"
        )
      );

  } catch (error) {

    scheduleDeletedIds =
      new Set();

  }

  return savedState;

}

function saveScheduleState() {

  const savedState = {};

  scheduleEvents.forEach(
    event => {

      savedState[event.id] = {
        status:
          event.status ||
          "default"
      };

    }
  );

  localStorage.setItem(
    SCHEDULE_STATE_KEY,
    JSON.stringify(
      savedState
    )
  );

}

function saveDeletedSchedule() {

  localStorage.setItem(
    SCHEDULE_DELETED_KEY,
    JSON.stringify(
      [...scheduleDeletedIds]
    )
  );

}

async function loadScheduleEvents() {

  try {

    const response =
      await fetch(
        "schedule.json",
        {
          cache: "no-store"
        }
      );

    if (!response.ok) {

      throw new Error(
        `HTTP ${response.status}`
      );

    }

    const data =
      await response.json();

    const savedState =
      loadScheduleLocalState();

    scheduleEvents =
      (
        Array.isArray(
          data.events
        )
          ? data.events
          : []
      )
        .filter(
          event =>
            !scheduleDeletedIds.has(
              String(event.id)
            )
        )
        .map(
          event => ({
            ...event,
            id:
              String(event.id),
            status:
              savedState[
                String(event.id)
              ]?.status ||
              "default"
          })
        );

    renderScheduleCalendar();

  } catch (error) {

    console.error(
      "Schedule load failed:",
      error
    );

    scheduleEvents = [];

    renderScheduleCalendar();

  }

}


function renderScheduleCalendar() {

  if (
    !scheduleCalendarGrid ||
    !scheduleMonthTitle
  ) {
    return;
  }

  scheduleMonthTitle.textContent =
    `${scheduleCurrentYear}年${scheduleCurrentMonth + 1}月`;

  scheduleCalendarGrid.innerHTML =
    "";

  const firstDay =
    new Date(
      scheduleCurrentYear,
      scheduleCurrentMonth,
      1
    );

  const lastDate =
    new Date(
      scheduleCurrentYear,
      scheduleCurrentMonth + 1,
      0
    ).getDate();

  const firstDayIndex =
    firstDay.getDay();

  const totalCells =
    Math.ceil(
      (
        firstDayIndex +
        lastDate
      ) / 7
    ) * 7;

  for (
    let cellIndex = 0;
    cellIndex < totalCells;
    cellIndex += 1
  ) {

    const day =
      cellIndex -
      firstDayIndex +
      1;

    const dayCell =
      document.createElement(
        "div"
      );

    dayCell.className =
      "schedule-day";

    if (
      day >= 1 &&
      day <= lastDate
    ) {

      const dayNumber =
        document.createElement(
          "div"
        );

      dayNumber.className =
        "schedule-day-number";

      dayNumber.textContent =
        day;

      dayCell.appendChild(
        dayNumber
      );

      const isToday =
        scheduleCurrentYear ===
          scheduleToday.getFullYear() &&
        scheduleCurrentMonth ===
          scheduleToday.getMonth() &&
        day ===
          scheduleToday.getDate();

      if (isToday) {
        dayCell.classList.add(
          "today"
        );
      }

      const dateKey =
        `${scheduleCurrentYear}-${String(
          scheduleCurrentMonth + 1
        ).padStart(2, "0")}-${String(
          day
        ).padStart(2, "0")}`;

      const dayEvents =
        scheduleEvents.filter(
          event =>
            event.date ===
            dateKey
        );

      dayEvents.forEach(
        event => {

          const eventButton =
            document.createElement(
              "button"
            );

          eventButton.type =
            "button";

          eventButton.className =
            `schedule-event genre-${event.genre.toLowerCase()} status-${event.status}`;

          eventButton.innerHTML =
            `
              <span class="schedule-event-dot"></span>
              <span class="schedule-event-label">${event.genre}</span>
            `;

          eventButton.addEventListener(
            "click",
            () => {

              selectedScheduleEvent =
                event;

              renderScheduleDetail();

            }
          );

          dayCell.appendChild(
            eventButton
          );

        }
      );

    } else {

      dayCell.classList.add(
        "empty"
      );

    }

    scheduleCalendarGrid.appendChild(
      dayCell
    );

  }

}

function renderScheduleDetail() {

  if (
    !scheduleDetail ||
    !selectedScheduleEvent
  ) {
    return;
  }

  const event =
    selectedScheduleEvent;

  const date =
    new Date(
      `${event.date}T00:00:00`
    );

  const dateLabel =
    `${date.getMonth() + 1}月${date.getDate()}日`;

  if (scheduleDetailOverlay) {
    scheduleDetailOverlay.hidden =
      false;
  }

  scheduleDetail.innerHTML =
    `
      <div class="schedule-detail-head">

        <div>

          <div class="schedule-detail-meta">
            ${dateLabel}
            <span class="schedule-detail-genre">
              ${event.genre}
            </span>
          </div>

          <div class="schedule-detail-title">
            ${event.title}
          </div>

        </div>

        <div class="schedule-detail-actions">

          <button
            class="schedule-delete-btn"
            type="button"
          >
            削除
          </button>

          <button
            class="schedule-close-btn"
            type="button"
            aria-label="閉じる"
          >
            ×
          </button>

        </div>

      </div>

      <div class="schedule-detail-status">

        <button
          class="schedule-status-btn default${event.status === "default" ? " active" : ""}"
          type="button"
          data-status="default"
        >
          初期
        </button>

        <button
          class="schedule-status-btn selected${event.status === "selected" ? " active" : ""}"
          type="button"
          data-status="selected"
        >
          採用
        </button>

        <button
          class="schedule-status-btn ready${event.status === "ready" ? " active" : ""}"
          type="button"
          data-status="ready"
        >
          素材準備済み
        </button>

      </div>
    `;

  scheduleDetail
    .querySelectorAll(
      ".schedule-status-btn"
    )
    .forEach(
      button => {

        button.addEventListener(
          "click",
          () => {

            event.status =
              button.dataset.status;

            saveScheduleState();

            renderScheduleCalendar();
            renderScheduleDetail();

          }
        );

      }
    );

  scheduleDetail
    .querySelector(
      ".schedule-delete-btn"
    )
    ?.addEventListener(
      "click",
      () => {

        const confirmed =
          confirm(
            "この予定を削除しますか？"
          );

        if (!confirmed) {
          return;
        }

        scheduleDeletedIds.add(
          String(event.id)
        );

        saveDeletedSchedule();

        scheduleEvents =
          scheduleEvents.filter(
            item =>
              String(item.id) !==
              String(event.id)
          );

        selectedScheduleEvent =
          null;

        if (scheduleDetailOverlay) {
          scheduleDetailOverlay.hidden =
            true;
        }

        scheduleDetail.innerHTML =
          "";

        renderScheduleCalendar();

      }
    );
  scheduleDetail
    .querySelector(
      ".schedule-close-btn"
    )
    ?.addEventListener(
      "click",
      () => {

        selectedScheduleEvent =
          null;

        if (scheduleDetailOverlay) {
          scheduleDetailOverlay.hidden =
            true;
        }

      }
    );

  scheduleDetailOverlay
    ?.addEventListener(
      "click",
      event => {

        if (
          event.target !==
          scheduleDetailOverlay
        ) {
          return;
        }

        selectedScheduleEvent =
          null;

        scheduleDetailOverlay.hidden =
          true;

      }
    );
}


schedulePrevMonth?.addEventListener(
  "click",
  () => {

    scheduleCurrentMonth -= 1;

    if (
      scheduleCurrentMonth < 0
    ) {
      scheduleCurrentMonth = 11;
      scheduleCurrentYear -= 1;
    }

    renderScheduleCalendar();

  }
);


scheduleNextMonth?.addEventListener(
  "click",
  () => {

    scheduleCurrentMonth += 1;

    if (
      scheduleCurrentMonth > 11
    ) {
      scheduleCurrentMonth = 0;
      scheduleCurrentYear += 1;
    }

    renderScheduleCalendar();

  }
);


loadScheduleEvents();
