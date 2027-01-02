const homeView = document.getElementById("home-view");
const resultView = document.getElementById("result-view");
const placeInput = document.getElementById("place-input");
const voiceBtn = document.getElementById("voice-btn");
const handwritingBtn = document.getElementById("handwriting-btn");
const searchBtn = document.getElementById("search-btn");
const clearBtn = document.getElementById("clear-btn");
const statusEl = document.getElementById("status");
const handwritingPanel = document.getElementById("handwriting-panel");
const candidatesEl = document.getElementById("candidates");
const pad = document.getElementById("handwriting-pad");
const undoStrokeBtn = document.getElementById("undo-stroke-btn");
const clearPadBtn = document.getElementById("clear-pad-btn");
const closePadBtn = document.getElementById("close-pad-btn");
const backBtn = document.getElementById("back-btn");
const placeNameEl = document.getElementById("place-name");
const addressEl = document.getElementById("result-address");
const latEl = document.getElementById("result-lat");
const lngEl = document.getElementById("result-lng");
const sourceEl = document.getElementById("result-source");
const alternativesSection = document.getElementById("alternatives-section");
const alternativesEl = document.getElementById("alternatives");
const amapLink = document.getElementById("amap-link");
const googleLink = document.getElementById("google-link");
const modeButtons = Array.from(document.querySelectorAll(".mode-btn"));

const state = {
  mode: "drive",
  current: null,
  alternatives: [],
  strokes: [],
  drawing: false,
  currentStroke: null,
  recognizeTimer: 0,
};

function setStatus(message) {
  if (!message) {
    statusEl.hidden = true;
    statusEl.textContent = "";
    return;
  }
  statusEl.hidden = false;
  statusEl.textContent = message;
}

function showHome() {
  resultView.hidden = true;
  homeView.hidden = false;
}

function showResult() {
  homeView.hidden = true;
  resultView.hidden = false;
  window.scrollTo(0, 0);
}

function formatCoord(value) {
  return Number(value).toFixed(6);
}

function amapMode(mode) {
  if (mode === "walk") return { t: 2, web: "walk" };
  if (mode === "transit") return { t: 1, web: "bus" };
  return { t: 0, web: "car" };
}

function buildAmapUrls(place, mode) {
  const lat = formatCoord(place.lat);
  const lng = formatCoord(place.lng);
  const travel = amapMode(mode);
  const dname = `${lat},${lng}`;
  const routeQuery =
    "sourceApplication=hk.placeroute.app" +
    `&dlat=${encodeURIComponent(lat)}` +
    `&dlon=${encodeURIComponent(lng)}` +
    `&dname=${encodeURIComponent(dname)}` +
    "&dev=1" +
    `&t=${travel.t}`;
  const nativeUrl = "amapuri://route/plan/?" + routeQuery;
  const androidUrl = "androidamap://route/plan/?" + routeQuery;
  const iosUrl = "iosamap://path?" + routeQuery;
  const webUrl =
    "https://uri.amap.com/navigation" +
    `?to=${lng},${lat}` +
    `&mode=${travel.web}` +
    "&coordinate=wgs84" +
    "&callnative=1" +
    "&src=hk.placeroute.app";
  return { nativeUrl, androidUrl, iosUrl, webUrl, lat, lng };
}


function isIOS() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

function isAndroid() {
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return true;
  const platform = navigator.userAgentData && navigator.userAgentData.platform;
  if (platform && /Android/i.test(platform)) return true;
  return false;
}

function appLaunchUrl(urls) {
  if (isAndroid()) return urls.androidUrl;
  if (isIOS()) return urls.iosUrl;
  if (navigator.maxTouchPoints > 1) return urls.androidUrl;
  return urls.webUrl;
}

function googleTravelMode(mode) {
  if (mode === "walk") return "walking";
  if (mode === "transit") return "transit";
  return "driving";
}

function buildGoogleMapsUrl(place, mode) {
  const lat = formatCoord(place.lat);
  const lng = formatCoord(place.lng);
  return (
    "https://www.google.com/maps/dir/?api=1" +
    `&destination=${lat},${lng}` +
    `&travelmode=${googleTravelMode(mode)}`
  );
}

function updateAmapLink() {
  if (!state.current) {
    amapLink.href = "#";
    googleLink.href = "#";
    return;
  }
  const urls = buildAmapUrls(state.current, state.mode);
  amapLink.href = appLaunchUrl(urls);
  amapLink.dataset.native = urls.nativeUrl;
  amapLink.dataset.lat = urls.lat;
  amapLink.dataset.lng = urls.lng;
  googleLink.href = buildGoogleMapsUrl(state.current, state.mode);
  googleLink.dataset.lat = urls.lat;
  googleLink.dataset.lng = urls.lng;
}

function renderPlace(place) {
  state.current = place;
  const name = place.name || "";
  if (name && name !== place.address) {
    placeNameEl.hidden = false;
    placeNameEl.textContent = name;
  } else {
    placeNameEl.hidden = true;
    placeNameEl.textContent = "";
  }
  addressEl.textContent = place.address;
  latEl.textContent = formatCoord(place.lat);
  lngEl.textContent = formatCoord(place.lng);
  sourceEl.textContent =
    place.source === "als" ? "資料來源：香港地址查詢" : "資料來源：Google 地圖地址查詢";
  updateAmapLink();
}

function renderAlternatives(alternatives) {
  state.alternatives = alternatives || [];
  alternativesEl.replaceChildren();
  if (!state.alternatives.length) {
    alternativesSection.hidden = true;
    return;
  }
  alternativesSection.hidden = false;
  state.alternatives.forEach((place, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "alternative";
    button.textContent = place.address || place.name;
    button.addEventListener("click", () => {
      const previous = state.current;
      const nextAlternatives = state.alternatives.filter((_, itemIndex) => itemIndex !== index);
      if (previous) nextAlternatives.unshift(previous);
      renderPlace(place);
      renderAlternatives(nextAlternatives);
    });
    alternativesEl.appendChild(button);
  });
}

function setMode(mode) {
  state.mode = mode;
  modeButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.mode === mode);
  });
  updateAmapLink();
}

async function searchPlace() {
  const query = placeInput.value.trim();
  if (!query) {
    setStatus("請先輸入地點。");
    placeInput.focus();
    return;
  }

  searchBtn.disabled = true;
  setStatus("搵緊…");
  try {
    const response = await fetch(`https://place-route-api-leungkinlap-6773.vercel.app/api/search?q=${encodeURIComponent(query)}`);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (payload.error === "not_found") {
        setStatus("搵唔到呢個地點，請改一改再試。");
      } else if (payload.error === "rate_limited") {
        setStatus("查詢太密，請稍後再試。");
      } else {
        setStatus("暫時查唔到地址，請稍後再試。");
      }
      return;
    }

    setMode("drive");
    renderPlace(payload.primary);
    renderAlternatives(payload.alternatives || []);
    setStatus("");
    showResult();
  } catch {
    setStatus("暫時查唔到地址，請稍後再試。");
  } finally {
    searchBtn.disabled = false;
  }
}

function clearAll() {
  placeInput.value = "";
  setStatus("");
  closeHandwriting();
  state.current = null;
  state.alternatives = [];
  setMode("drive");
  showHome();
  placeInput.focus();
}

function speechRecognitionAvailable() {
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

function startVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    setStatus("呢部機用語音輸入唔到，可以打字或者手寫。");
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "zh-HK";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  setStatus("請講地點…");

  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript?.trim();
    if (!transcript) {
      setStatus("聽唔清楚，請再試，或者改用打字。");
      return;
    }
    placeInput.value = transcript;
    setStatus(`聽到：${transcript}\n可以改完再撳「搵呢個地點」。`);
  };
  recognition.onerror = () => {
    setStatus("語音輸入唔成功，可以打字或者手寫。");
  };
  recognition.onend = () => {
    if (statusEl.textContent === "請講地點…") {
      setStatus("未聽到地點，可以再試，或者打字、手寫。");
    }
  };

  try {
    recognition.start();
  } catch {
    setStatus("語音輸入唔成功，可以打字或者手寫。");
  }
}

function padContext() {
  return pad.getContext("2d");
}

function resizePad() {
  const size = Math.max(280, Math.floor(pad.clientWidth || 320));
  if (pad.width !== size || pad.height !== size) {
    pad.width = size;
    pad.height = size;
  }
  redrawPad();
}

function redrawPad() {
  const ctx = padContext();
  ctx.clearRect(0, 0, pad.width, pad.height);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#1c1c1c";
  ctx.lineWidth = Math.max(4, pad.width / 70);
  for (const stroke of state.strokes) {
    if (!stroke.x.length) continue;
    ctx.beginPath();
    ctx.moveTo(stroke.x[0], stroke.y[0]);
    for (let i = 1; i < stroke.x.length; i += 1) {
      ctx.lineTo(stroke.x[i], stroke.y[i]);
    }
    ctx.stroke();
  }
}

function pointerPosition(event) {
  const rect = pad.getBoundingClientRect();
  const scaleX = pad.width / rect.width;
  const scaleY = pad.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function renderCandidates(candidates) {
  candidatesEl.replaceChildren();
  candidates.forEach((candidate) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "candidate";
    button.textContent = candidate;
    button.addEventListener("click", () => {
      placeInput.value += candidate;
      clearPad();
      placeInput.focus();
    });
    candidatesEl.appendChild(button);
  });
}

async function recognizePad() {
  if (!state.strokes.length) {
    renderCandidates([]);
    return;
  }
  const ink = state.strokes.map((stroke) => [stroke.x, stroke.y]);
  try {
    const response = await fetch("https://place-route-api-leungkinlap-6773.vercel.app/api/handwriting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ink,
        width: pad.width,
        height: pad.height,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      renderCandidates([]);
      return;
    }
    renderCandidates(payload.candidates || []);
  } catch {
    renderCandidates([]);
  }
}

function scheduleRecognize() {
  window.clearTimeout(state.recognizeTimer);
  state.recognizeTimer = window.setTimeout(recognizePad, 180);
}

function clearPad() {
  state.strokes = [];
  state.currentStroke = null;
  state.drawing = false;
  renderCandidates([]);
  redrawPad();
}

function openHandwriting() {
  handwritingPanel.hidden = false;
  resizePad();
  pad.scrollIntoView({ block: "nearest" });
}

function closeHandwriting() {
  handwritingPanel.hidden = true;
  clearPad();
}

function startStroke(event) {
  event.preventDefault();
  pad.setPointerCapture(event.pointerId);
  const point = pointerPosition(event);
  state.drawing = true;
  state.currentStroke = { x: [point.x], y: [point.y] };
  state.strokes.push(state.currentStroke);
  redrawPad();
}

function moveStroke(event) {
  if (!state.drawing || !state.currentStroke) return;
  event.preventDefault();
  const point = pointerPosition(event);
  state.currentStroke.x.push(point.x);
  state.currentStroke.y.push(point.y);
  redrawPad();
}

function endStroke(event) {
  if (!state.drawing) return;
  event.preventDefault();
  state.drawing = false;
  state.currentStroke = null;
  scheduleRecognize();
}

function openAmap(event) {
  if (!state.current) {
    event.preventDefault();
    return;
  }
  const urls = buildAmapUrls(state.current, state.mode);
  const target = appLaunchUrl(urls);
  amapLink.href = target;
  if (target.indexOf("https://") === 0) return;
  event.preventDefault();
  window.location.href = target;
}

function openGoogleMaps(event) {
  if (!state.current) {
    event.preventDefault();
    return;
  }
  googleLink.href = buildGoogleMapsUrl(state.current, state.mode);
}

voiceBtn.addEventListener("click", startVoice);
handwritingBtn.addEventListener("click", () => {
  if (handwritingPanel.hidden) openHandwriting();
  else closeHandwriting();
});
searchBtn.addEventListener("click", searchPlace);
clearBtn.addEventListener("click", clearAll);
backBtn.addEventListener("click", showHome);
undoStrokeBtn.addEventListener("click", () => {
  state.strokes.pop();
  redrawPad();
  scheduleRecognize();
});
clearPadBtn.addEventListener("click", clearPad);
closePadBtn.addEventListener("click", closeHandwriting);
placeInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    searchPlace();
  }
});
modeButtons.forEach((button) => {
  button.addEventListener("click", () => setMode(button.dataset.mode));
});
amapLink.addEventListener("click", openAmap);
googleLink.addEventListener("click", openGoogleMaps);

pad.addEventListener("pointerdown", startStroke);
pad.addEventListener("pointermove", moveStroke);
pad.addEventListener("pointerup", endStroke);
pad.addEventListener("pointercancel", endStroke);
window.addEventListener("resize", () => {
  if (!handwritingPanel.hidden) resizePad();
});

if (!speechRecognitionAvailable()) {
  voiceBtn.dataset.unavailable = "true";
}

setMode("drive");
