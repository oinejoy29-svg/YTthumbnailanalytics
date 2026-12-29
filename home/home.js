/* =========================
   HOME
========================= */

"use strict";


/* =========================
   HOME DATA
========================= */

let HOME_DATA = null;
let HOME_ANALYTICS_DATA = null;
let homeQuickSubscriberChart = null;


/* =========================
   HOME INITIALIZE
========================= */

document.addEventListener("DOMContentLoaded", () => {
  initHome();
});


async function initHome() {

  try {

    const response =
      await fetch("./data.json");

    if(!response.ok){
      throw new Error(
        `data.json: ${response.status}`
      );
    }

    HOME_DATA =
      await response.json();

    try {

      const analyticsResponse =
        await fetch(
          "./analytics/analytics_data.json",
          {
            cache:"no-store"
          }
        );

      if(analyticsResponse.ok){

        HOME_ANALYTICS_DATA =
          await analyticsResponse.json();

      }

    }
    catch(error){

      console.error(
        "HOME analytics load failed:",
        error
      );

    }

    renderHomeSummary();
    renderHomeTrending();
    renderHomeMilestone();
    renderHomeQuickAnalytics();
    setupHomeQuickAnalytics();
    setupHomeSubscriberControls();

  }
  catch(error){

    console.error(
      "HOME data load failed:",
      error
    );

    renderHomeSummary();

  }

}


/* =========================
   CHANNEL SUMMARY
========================= */

const HOME_SUBSCRIBER_ADJUSTMENTS_KEY = "joyCurrentSubscriberAdjustments";
const HOME_MANUAL_SUBSCRIBER_COUNT_KEY = "joyManualCurrentSubscriberCount";
const HOME_LEGACY_SUBSCRIBER_OVERRIDE_KEY = "joyCurrentSubscriberOverride";

function getHomeTodayJST(){
  return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
}
function getHomeSubscriberAdjustmentMap(rawCurrent){
  let adjustments = {};
  try {
    const saved = localStorage.getItem(HOME_SUBSCRIBER_ADJUSTMENTS_KEY);
    if(saved) adjustments = JSON.parse(saved) || {};
    else {
      const legacy = localStorage.getItem(HOME_LEGACY_SUBSCRIBER_OVERRIDE_KEY);
      if(legacy !== null && Number.isFinite(Number(legacy))){
        const delta = Number(legacy) - Number(rawCurrent || 0);
        if(delta) adjustments[getHomeTodayJST()] = delta;
        localStorage.setItem(HOME_SUBSCRIBER_ADJUSTMENTS_KEY,JSON.stringify(adjustments));
        localStorage.removeItem(HOME_LEGACY_SUBSCRIBER_OVERRIDE_KEY);
      }
    }
  } catch(error){ console.warn("Subscriber adjustments unavailable:",error); }
  return adjustments;
}
function getHomeCurrentSubscriberCount(){
  const rows = Array.isArray(HOME_DATA?.subscribers) ? HOME_DATA.subscribers : [];
  const raw = Number(HOME_DATA?.currentSubscriberCount ?? rows.at(-1)?.count ?? 0);
  try {
    const manual = localStorage.getItem(HOME_MANUAL_SUBSCRIBER_COUNT_KEY);
    if(manual !== null && Number.isFinite(Number(manual))) return Number(manual);

    const adjustments = getHomeSubscriberAdjustmentMap(raw);
    if(Object.keys(adjustments).length){
      const migrated = raw + Object.values(adjustments).reduce((sum,value)=>sum+(Number(value)||0),0);
      localStorage.setItem(HOME_MANUAL_SUBSCRIBER_COUNT_KEY,String(migrated));
      return migrated;
    }
  } catch(error){ console.warn("Manual subscriber count unavailable:",error); }
  return raw;
}
function recordHomeSubscriberAdjustment(step){
  const rows = Array.isArray(HOME_DATA?.subscribers) ? HOME_DATA.subscribers : [];
  const raw = Number(HOME_DATA?.currentSubscriberCount ?? rows.at(-1)?.count ?? 0);
  const next = getHomeCurrentSubscriberCount() + Number(step);
  localStorage.setItem(HOME_MANUAL_SUBSCRIBER_COUNT_KEY,String(next));

  const adjustments = getHomeSubscriberAdjustmentMap(raw);
  const date = getHomeTodayJST();
  adjustments[date] = (Number(adjustments[date])||0) + Number(step);
  if(adjustments[date] === 0) delete adjustments[date];
  localStorage.setItem(HOME_SUBSCRIBER_ADJUSTMENTS_KEY,JSON.stringify(adjustments));
}
function getHomeAdjustedSubscriberRows(rows){
  const raw = Number(HOME_DATA?.currentSubscriberCount ?? rows.at(-1)?.count ?? 0);
  const adjustments = getHomeSubscriberAdjustmentMap(raw);
  let cumulative = 0;
  const adjusted = rows.map(row=>{
    cumulative = Object.entries(adjustments).filter(([date])=>date<=row.date).reduce((sum,[,value])=>sum+(Number(value)||0),0);
    return {...row,count:Number(row.count)+cumulative};
  });
  const today = getHomeTodayJST();
  const manualCurrent = getHomeCurrentSubscriberCount();
  const todayRow = adjusted.find(row=>row.date===today);
  if(todayRow) todayRow.count = manualCurrent;
  else if(adjustments[today] || !adjusted.length || adjusted.at(-1).date < today){
    adjusted.push({date:today,count:manualCurrent});
  }
  return adjusted;
}

function setupHomeSubscriberControls(){
  const container = document.getElementById("homeSummaryGrid");
  if(!container || container.dataset.subscriberControlsReady === "true") return;
  container.dataset.subscriberControlsReady = "true";
  container.addEventListener("click", event => {
    const button = event.target.closest("[data-subscriber-step]");
    if(!button) return;
    const step = Number(button.dataset.subscriberStep);
    if(getHomeCurrentSubscriberCount() + step < 0) return;
    recordHomeSubscriberAdjustment(step);
    renderHomeSummary();
    renderHomeQuickAnalytics();
    window.dispatchEvent(new CustomEvent("joySubscriberCountChanged"));
  });
}

function renderHomeSummary(){

  const container =
    document.getElementById(
      "homeSummaryGrid"
    );

  if(!container){
    return;
  }


  const subscribers =
    Array.isArray(
      HOME_DATA?.subscribers
    )
      ? HOME_DATA.subscribers
      : [];

  const videos =
    Array.isArray(
      HOME_DATA?.videos
    )
      ? HOME_DATA.videos
      : [];


  const latestSubscriber = getHomeCurrentSubscriberCount();


  const videoCount =
    videos.length;


  const validViewCounts =
    videos
      .map(
        video =>
          Number(
            video?.viewCount
          )
      )
      .filter(
        value =>
          Number.isFinite(value)
      );


  const totalViews =
    validViewCounts.length
      ? validViewCounts.reduce(
          (sum, value) =>
            sum + value,
          0
        )
      : null;


  const cards = [

    {
      label:"現在の登録者数",
      value:
        Number.isFinite(
          Number(latestSubscriber)
        )
          ? Number(
              latestSubscriber
            ).toLocaleString("ja-JP")
          : "—",
      unit:"人"
    },

    {
      label:"動画本数",
      value:
        Number.isFinite(
          Number(videoCount)
        )
          ? Number(
              videoCount
            ).toLocaleString("ja-JP")
          : "—",
      unit:"本"
    },

    {
      label:"総再生回数",
      value:
        totalViews !== null
          ? totalViews
              .toLocaleString("ja-JP")
          : "—",
      unit:"回"
    }

  ];


  container.innerHTML =
    cards
      .map(
        card => `
          <article class="home-summary-card${card.label === "現在の登録者数" ? " home-summary-subscriber" : ""}">
            <span class="home-summary-label">${card.label}</span>
            ${card.label === "現在の登録者数"
              ? `<div class="home-subscriber-controls" aria-label="登録者数を1人ずつ調整">
                  <button type="button" class="home-subscriber-step" data-subscriber-step="-1" aria-label="登録者数を1人減らす">‹</button>
                  <strong class="home-subscriber-count">${card.value}<small>人</small></strong>
                  <button type="button" class="home-subscriber-step" data-subscriber-step="1" aria-label="登録者数を1人増やす">›</button>
                </div>`
              : `<div class="home-summary-value"><strong>${card.value}</strong><span>${card.unit}</span></div>`}
          </article>
        `
      )
      .join("");

}
/* =========================
   TRENDING NOW
========================= */

function renderHomeTrending(){

  const section =
    document.getElementById(
      "homeTrending"
    );

  const container =
    document.getElementById(
      "homeTrendingContent"
    );

  if(
    !section ||
    !container
  ){
    return;
  }

  const analyticsVideos =
    HOME_ANALYTICS_DATA?.videos;

  if(
    !analyticsVideos ||
    typeof analyticsVideos !== "object"
  ){
    section.hidden = true;
    return;
  }

  const candidates = [];

  Object.entries(
    analyticsVideos
  ).forEach(
    ([videoId, video]) => {

      const daily =
        Array.isArray(video?.daily)
          ? video.daily
          : [];

      /*
        直近1日と、その前7日間を比較する。
        8日分そろわない動画は判定対象外。
      */
      if(daily.length < 8){
        return;
      }

      const latestViews =
        getValidHomeNumber(
          daily[daily.length - 1]?.views
        );

      const previousSevenDays =
        daily
          .slice(-8, -1)
          .map(row =>
            getValidHomeNumber(row?.views)
          );

      if(
        latestViews === null ||
        previousSevenDays.some(value => value === null)
      ){
        return;
      }

      const previousAverage =
        previousSevenDays.reduce(
          (sum, value) => sum + value,
          0
        ) / previousSevenDays.length;

      /*
        比較元が0回だと増加率を定義できないため除外。
      */
      if(previousAverage <= 0){
        return;
      }

      const growthRate =
        ((latestViews - previousAverage) / previousAverage) * 100;

      /*
        直前7日平均より100%以上増加した動画を候補にする。
      */
      if(growthRate < 100){
        return;
      }

      const rootVideo =
        Array.isArray(HOME_DATA?.videos)
          ? HOME_DATA.videos.find(
              item => String(item.id) === String(videoId)
            )
          : null;

      const currentViews =
        getValidHomeNumber(
          rootVideo?.viewCount
        );

      candidates.push({

        id: videoId,

        title:
          rootVideo?.title ||
          video?.title ||
          videoId,

        thumbnail:
          rootVideo?.thumbnail ||
          video?.thumbnail ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,

        currentViews,

        latestViews,

        previousAverage,

        growthRate

      });

    }
  );

  if(!candidates.length){

    section.hidden = true;
    container.innerHTML = "";

    return;

  }

  /*
    増加率が最も高い動画を1本表示。
  */
  candidates.sort(
    (a,b) =>
      b.growthRate - a.growthRate
  );

  const trending =
    candidates[0];

  section.hidden = false;

  container.innerHTML = `
    <article class="home-trending-card">

      <img
        class="home-trending-thumbnail"
        src="${escapeHomeHtml(trending.thumbnail)}"
        alt=""
      >

      <div class="home-trending-info">

        <h3>
          ${escapeHomeHtml(trending.title)}
        </h3>

        <div class="home-trending-views">
          ${trending.currentViews !== null
            ? trending.currentViews.toLocaleString("ja-JP")
            : "—"
          } 回
        </div>

        <div class="home-trending-growth">
          直近1日：${trending.latestViews.toLocaleString("ja-JP")} 回
        </div>

        <div class="home-trending-ratio">
          前7日平均比 +${trending.growthRate.toFixed(1)}%
        </div>

      </div>

    </article>
  `;

}

function getValidHomeNumber(value){

  if(
    value === null ||
    value === undefined ||
    value === ""
  ){
    return null;
  }

  const number =
    Number(value);

  return Number.isFinite(number)
    ? number
    : null;

}


function escapeHomeHtml(value){

  return String(
    value ?? ""
  )
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");

}

/* =========================
   NEXT MILESTONE
========================= */

function renderHomeMilestone(){

  const section =
    document.getElementById(
      "homeMilestones"
    );

  const container =
    document.getElementById(
      "homeMilestoneContent"
    );

  if(
    !section ||
    !container
  ){
    return;
  }


  const videos =
    Array.isArray(
      HOME_DATA?.videos
    )
      ? HOME_DATA.videos
      : [];


  const analyticsVideos =
    HOME_ANALYTICS_DATA?.videos;


  if(
    !videos.length ||
    !analyticsVideos ||
    typeof analyticsVideos !== "object"
  ){

    section.hidden = true;
    container.innerHTML = "";

    return;

  }


  const candidates = [];


  videos.forEach(video => {

    const currentViews =
      getValidHomeNumber(
        video?.viewCount
      );


    if(
      currentViews === null ||
      currentViews < 0
    ){
      return;
    }


    const analytics =
      analyticsVideos[
        video.id
      ];


    const daily =
      Array.isArray(
        analytics?.daily
      )
        ? analytics.daily
        : [];


    /*
      最近の伸びを見るため、
      最大で直近3日分を使用
    */

    const recentViews =
      daily
        .slice(-3)
        .map(
          row =>
            getValidHomeNumber(
              row?.views
            )
        )
        .filter(
          value =>
            value !== null
        );


    if(!recentViews.length){
      return;
    }


    const recentAverage =
      recentViews.reduce(
        (sum, value) =>
          sum + value,
        0
      ) /
      recentViews.length;


    if(recentAverage <= 0){
      return;
    }


    /*
      次の5,000回刻み
    */

    const target =
      (
        Math.floor(
          currentViews / 5000
        ) + 1
      ) * 5000;


    const remaining =
      target -
      currentViews;


    const estimatedDays =
      remaining /
      recentAverage;


    /*
      約5日以内に到達見込みの
      動画だけ候補にする
    */

    if(
      estimatedDays > 5
    ){
      return;
    }


    candidates.push({

      id:
        video.id,

      title:
        video.title ||
        analytics?.title ||
        video.id,

      thumbnail:
        video.thumbnail ||
        analytics?.thumbnail ||
        `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,

      currentViews,

      target,

      remaining,

      estimatedDays

    });

  });


  if(!candidates.length){

    section.hidden = true;
    container.innerHTML = "";

    return;

  }


  /*
    到達が近い動画を優先
  */

  candidates.sort(
    (a,b) =>
      a.estimatedDays -
      b.estimatedDays
  );


  const milestone =
    candidates[0];


  const progress =
    Math.max(
      0,
      Math.min(
        100,
        (
          milestone.currentViews /
          milestone.target
        ) * 100
      )
    );


  section.hidden = false;


  container.innerHTML = `
    <article class="home-milestone-card">

      <img
        class="home-milestone-thumbnail"
        src="${escapeHomeHtml(milestone.thumbnail)}"
        alt=""
      >

      <div class="home-milestone-info">

        <h3>
          ${escapeHomeHtml(milestone.title)}
        </h3>

        <div class="home-milestone-count">
          ${milestone.currentViews.toLocaleString("ja-JP")}
          /
          ${milestone.target.toLocaleString("ja-JP")}
        </div>

        <div class="home-milestone-progress-head">
          <span></span>

          <span class="home-milestone-remaining">
            あと ${milestone.remaining.toLocaleString("ja-JP")} 回
          </span>
        </div>

        <div
          class="home-milestone-progress"
          aria-label="マイルストーン進捗 ${progress.toFixed(0)}%"
        >
          <div
            class="home-milestone-progress-bar"
            style="width:${progress}%"
          ></div>
        </div>

      </div>

    </article>
  `;

}
/* =========================
   QUICK ANALYTICS
========================= */

function setupHomeQuickAnalytics(){

  const select =
    document.getElementById(
      "homeQuickRange"
    );

  if(!select){
    return;
  }

  select.onchange =
    renderHomeQuickAnalytics;

}


function renderHomeQuickAnalytics(){

  const canvas =
    document.getElementById(
      "homeQuickSubscriberChart"
    );

  const countElement =
    document.getElementById(
      "homeQuickSubscriberCount"
    );

  const rangeSelect =
    document.getElementById(
      "homeQuickRange"
    );

  if(
    !canvas ||
    !countElement
  ){
    return;
  }


  const subscribers =
    Array.isArray(
      HOME_DATA?.subscribers
    )
      ? [...HOME_DATA.subscribers]
      : [];


  subscribers.sort(
    (a,b) =>
      String(a.date)
        .localeCompare(
          String(b.date)
        )
  );


  const validRows =
    subscribers.filter(row => {

      if(
        !row?.date ||
        row?.count === null ||
        row?.count === undefined
      ){
        return false;
      }

      return Number.isFinite(
        Number(row.count)
      );

    });


  if(!validRows.length){

    countElement.textContent =
      "—";

    if(homeQuickSubscriberChart){

      homeQuickSubscriberChart.destroy();
      homeQuickSubscriberChart = null;

    }

    return;

  }


  const latest =
    validRows[
      validRows.length - 1
    ];


  countElement.textContent =
    `${getHomeCurrentSubscriberCount().toLocaleString("ja-JP")} 人`;


  const range =
    rangeSelect?.value ||
    "90";


  let displayRows =
    validRows;


  if(range !== "all"){

    const days =
      Number(range);

    const latestDate =
      new Date(
        `${latest.date}T00:00:00`
      );

    const startDate =
      new Date(latestDate);

    startDate.setDate(
      latestDate.getDate() -
      (days - 1)
    );


    displayRows =
      validRows.filter(row => {

        const date =
          new Date(
            `${row.date}T00:00:00`
          );

        return date >= startDate;

      });

  }


  const labels =
    displayRows.map(row => {

      const parts =
        String(row.date)
          .split("-");

      if(parts.length < 3){
        return row.date;
      }

      return `${
        Number(parts[1])
      }/${
        Number(parts[2])
      }`;

    });


  const adjustedRows = getHomeAdjustedSubscriberRows(validRows);
  const rowByDate = new Map(adjustedRows.map(row => [row.date,row.count]));
  const chartRows = getHomeAdjustedSubscriberRows(displayRows);
  const values = chartRows.map(row => Number(row.count));
  if(chartRows.length !== displayRows.length){
    displayRows = chartRows;
    labels.push(...chartRows.slice(labels.length).map(row => {
      const parts = String(row.date).split("-");
      return `${Number(parts[1])}/${Number(parts[2])}`;
    }));
  }


  if(homeQuickSubscriberChart){

    homeQuickSubscriberChart.destroy();

  }


  homeQuickSubscriberChart =
    new Chart(
      canvas,
      {

        type:"line",

        data:{
          labels,

          datasets:[
            {
              label:"Subscribers",
              data:values,
              borderColor:"#f2c94c",
              backgroundColor:"#f2c94c",
              pointBackgroundColor:"#f2c94c",
              pointBorderColor:"#f2c94c",
              pointBorderWidth:0,
              borderWidth:3,
              pointRadius:1.5,
              pointHoverRadius:5,
              tension:.28,
              fill:false
            }
          ]
        },

        options:{

          responsive:true,
          maintainAspectRatio:false,

          interaction:{
            mode:"index",
            intersect:false
          },

          plugins:{
            legend:{
              display:false
            }
          },

          scales:{

            x:{
              grid:{
                display:false
              },

              ticks:{
                maxTicksLimit:7,
                maxRotation:0
              }
            },

            y:{
              beginAtZero:false,

              ticks:{
                callback:
                  value =>
                    Number(value)
                      .toLocaleString(
                        "ja-JP"
                      )
              }
            }

          }

        }

      }
    );

}
