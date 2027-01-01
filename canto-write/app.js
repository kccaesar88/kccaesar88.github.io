(function () {
  "use strict";

  var STORAGE_KEY = "cantowrite.composed_text";
  var HANDWRITING_URL = "https://place-route-api-leungkinlap-6773.vercel.app/api/handwriting";
  var SYMBOLS = ["，", "。", "、", "？", "！", "：", "；", "「", "」", "『", "』", "（", "）", "《", "》", "……", "——", "·"];
  var LETTER_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

  var editor = document.getElementById("editor");
  var statusText = document.getElementById("statusText");
  var partialText = document.getElementById("partialText");
  var candidateScroll = document.getElementById("candidateScroll");
  var candidateRow = document.getElementById("candidateRow");
  var speechPanel = document.getElementById("speechPanel");
  var handwritingPanel = document.getElementById("handwritingPanel");
  var englishPanel = document.getElementById("englishPanel");
  var speechButton = document.getElementById("speechButton");
  var modeSpeech = document.getElementById("modeSpeech");
  var modeHandwriting = document.getElementById("modeHandwriting");
  var modeEnglish = document.getElementById("modeEnglish");
  var pad = document.getElementById("handwritingPad");
  var englishKeyboard = document.getElementById("englishKeyboard");
  var symbolRow = document.getElementById("symbolRow");

  var mode = "speech";
  var englishShift = false;
  var listening = false;
  var speechAlternatives = [];
  var handwritingCandidates = [];
  var lastSpeechStart = -1;
  var lastSpeechEnd = -1;
  var recognizeTimer = 0;
  var recognizeTicket = 0;
  var recognition = null;
  var strokes = [];
  var currentStroke = null;
  var drawing = false;

  function setStatus(text) {
    statusText.textContent = text || "";
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, editor.value);
    } catch (err) {}
  }

  function restore() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (typeof saved === "string") editor.value = saved;
    } catch (err) {}
  }

  function selectionRange() {
    var start = editor.selectionStart;
    var end = editor.selectionEnd;
    if (typeof start !== "number" || typeof end !== "number") {
      start = editor.value.length;
      end = start;
    }
    return { start: Math.min(start, end), end: Math.max(start, end) };
  }

  function insertRaw(text) {
    var range = selectionRange();
    var value = editor.value;
    editor.value = value.slice(0, range.start) + text + value.slice(range.end);
    var caret = range.start + text.length;
    editor.setSelectionRange(caret, caret);
    lastSpeechStart = -1;
    lastSpeechEnd = -1;
    persist();
  }

  function insertSpeech(text) {
    var range = selectionRange();
    var value = editor.value;
    editor.value = value.slice(0, range.start) + text + value.slice(range.end);
    lastSpeechStart = range.start;
    lastSpeechEnd = range.start + text.length;
    editor.setSelectionRange(lastSpeechEnd, lastSpeechEnd);
    persist();
  }

  function replaceLastSpeech(text) {
    if (lastSpeechStart >= 0 && lastSpeechEnd >= lastSpeechStart && lastSpeechEnd <= editor.value.length) {
      editor.value = editor.value.slice(0, lastSpeechStart) + text + editor.value.slice(lastSpeechEnd);
      lastSpeechEnd = lastSpeechStart + text.length;
      editor.setSelectionRange(lastSpeechEnd, lastSpeechEnd);
      persist();
      return;
    }
    insertSpeech(text);
  }

  function deleteText() {
    var range = selectionRange();
    var value = editor.value;
    if (range.start !== range.end) {
      editor.value = value.slice(0, range.start) + value.slice(range.end);
      editor.setSelectionRange(range.start, range.start);
    } else if (range.start > 0) {
      var before = value.slice(0, range.start);
      var chars = Array.from(before);
      chars.pop();
      var next = chars.join("");
      editor.value = next + value.slice(range.start);
      editor.setSelectionRange(next.length, next.length);
    }
    lastSpeechStart = -1;
    lastSpeechEnd = -1;
    persist();
  }

  function textToCopyOrShare() {
    var range = selectionRange();
    if (range.start !== range.end) return editor.value.slice(range.start, range.end);
    return editor.value;
  }

  function copyPlain(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.left = "-9999px";
      document.body.appendChild(helper);
      helper.select();
      try {
        var ok = document.execCommand("copy");
        document.body.removeChild(helper);
        if (ok) resolve();
        else reject(new Error("copy failed"));
      } catch (err) {
        document.body.removeChild(helper);
        reject(err);
      }
    });
  }

  function copyText() {
    var text = textToCopyOrShare();
    if (!text) {
      setStatus("冇文字可以複製");
      return;
    }
    copyPlain(text).then(function () {
      setStatus("已複製");
    }).catch(function () {
      setStatus("複製唔到，請再試。");
    });
  }

  function shareText() {
    var text = textToCopyOrShare();
    if (!text) {
      setStatus("冇文字可以分享");
      return;
    }
    if (navigator.share) {
      navigator.share({ text: text, title: "廣東話文字" }).then(function () {
        setStatus("已分享");
      }).catch(function (err) {
        if (err && err.name === "AbortError") return;
        copyPlain(text).then(function () {
          setStatus("呢部瀏覽器未完成分享，已改為複製文字。");
        }).catch(function () {
          setStatus("分享唔到，請改用複製文字。");
        });
      });
      return;
    }
    copyPlain(text).then(function () {
      setStatus("呢部瀏覽器未支援分享，已改為複製文字。");
    }).catch(function () {
      setStatus("分享唔到，請改用複製文字。");
    });
  }

  function clearPad() {
    window.clearTimeout(recognizeTimer);
    recognizeTicket += 1;
    strokes = [];
    currentStroke = null;
    drawing = false;
    handwritingCandidates = [];
    drawPad();
    renderCandidates();
  }

  function clearAll() {
    stopSpeech(true);
    editor.value = "";
    speechAlternatives = [];
    handwritingCandidates = [];
    lastSpeechStart = -1;
    lastSpeechEnd = -1;
    partialText.textContent = "";
    clearPad();
    persist();
    setStatus("已清除");
  }

  function renderCandidates() {
    var list = [];
    if (mode === "handwriting") list = handwritingCandidates;
    else if (mode === "speech") list = speechAlternatives;
    candidateRow.innerHTML = "";
    if (!list.length) {
      candidateScroll.hidden = true;
      return;
    }
    candidateScroll.hidden = false;
    list.forEach(function (text, index) {
      var chip = document.createElement("button");
      chip.type = "button";
      chip.className = "candidate" + (index === 0 ? " first" : "");
      chip.textContent = text;
      chip.addEventListener("click", function () {
        if (mode === "handwriting") commitHandwriting(text);
        else replaceLastSpeech(text);
      });
      candidateRow.appendChild(chip);
    });
  }

  function commitHandwriting(text) {
    insertRaw(text);
    clearPad();
    setStatus("喺手寫板寫字，撳候選字就會入文稿");
  }

  function setMode(next) {
    stopSpeech(true);
    mode = next;
    speechPanel.hidden = mode !== "speech";
    handwritingPanel.hidden = mode !== "handwriting";
    englishPanel.hidden = mode !== "english";
    modeSpeech.setAttribute("aria-selected", mode === "speech" ? "true" : "false");
    modeHandwriting.setAttribute("aria-selected", mode === "handwriting" ? "true" : "false");
    modeEnglish.setAttribute("aria-selected", mode === "english" ? "true" : "false");
    partialText.textContent = "";
    if (mode === "handwriting") {
      speechAlternatives = [];
      setStatus("喺手寫板寫字，撳候選字就會入文稿");
      requestAnimationFrame(resizePad);
    } else if (mode === "english") {
      handwritingCandidates = [];
      speechAlternatives = [];
      setStatus("撳英文字母，字母會直接入文稿");
      buildEnglishKeyboard();
    } else {
      handwritingCandidates = [];
      setStatus(speechSupported() ? "撳「開始講廣東話」，講完之後文字會入文稿" : "呢部瀏覽器暫時未能用語音辨識廣東話。請檢查網絡，或者改用手寫。");
    }
    renderCandidates();
  }

  function buildEnglishKeyboard() {
    englishKeyboard.innerHTML = "";
    LETTER_ROWS.forEach(function (row) {
      var line = document.createElement("div");
      line.className = "key-row";
      Array.from(row).forEach(function (letter) {
        var key = document.createElement("button");
        key.type = "button";
        key.className = "key";
        key.textContent = englishShift ? letter.toUpperCase() : letter;
        key.addEventListener("click", function () {
          insertRaw(englishShift ? letter.toUpperCase() : letter);
        });
        line.appendChild(key);
      });
      englishKeyboard.appendChild(line);
    });
    var controls = document.createElement("div");
    controls.className = "key-row";
    var shift = document.createElement("button");
    shift.type = "button";
    shift.className = "key special" + (englishShift ? " shift-on" : "");
    shift.textContent = "大楷";
    shift.setAttribute("aria-pressed", englishShift ? "true" : "false");
    shift.addEventListener("click", function () {
      englishShift = !englishShift;
      buildEnglishKeyboard();
    });
    var space = document.createElement("button");
    space.type = "button";
    space.className = "key special";
    space.textContent = "空白";
    space.addEventListener("click", function () { insertRaw(" "); });
    var del = document.createElement("button");
    del.type = "button";
    del.className = "key special";
    del.textContent = "刪除";
    del.addEventListener("click", deleteText);
    controls.appendChild(shift);
    controls.appendChild(space);
    controls.appendChild(del);
    englishKeyboard.appendChild(controls);
  }

  function buildSymbols() {
    symbolRow.innerHTML = "";
    SYMBOLS.forEach(function (symbol) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "symbol";
      btn.textContent = symbol;
      btn.setAttribute("aria-label", symbol);
      btn.addEventListener("click", function () {
        insertRaw(symbol);
        editor.focus();
      });
      symbolRow.appendChild(btn);
    });
  }

  function speechSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function speechMessage(code) {
    if (code === "not-allowed" || code === "service-not-allowed") {
      return "要用咪高峰先可以語音輸入，請允許錄音權限。";
    }
    if (code === "network") return "語音辨識需要網絡，請檢查連線之後再試。";
    if (code === "no-speech" || code === "no-match") return "聽唔清楚，請再講一次。";
    return "呢部瀏覽器暫時未能用語音辨識廣東話。請檢查網絡，或者改用手寫。";
  }

  function usableTranscript(text) {
    var value = String(text || "").trim();
    if (!value || value.toLowerCase() === "null") return "";
    return value;
  }

  function stopSpeech(cancel) {
    if (!recognition) {
      listening = false;
      speechButton.textContent = "開始講廣東話";
      speechButton.classList.remove("listening");
      return;
    }
    try {
      if (cancel) recognition.abort();
      else recognition.stop();
    } catch (err) {}
    listening = false;
    speechButton.textContent = "開始講廣東話";
    speechButton.classList.remove("listening");
  }

  function startSpeech() {
    var Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      setStatus(speechMessage("unavailable"));
      return;
    }
    speechAlternatives = [];
    renderCandidates();
    partialText.textContent = "";
    recognition = new Ctor();
    recognition.lang = "zh-HK";
    recognition.interimResults = true;
    recognition.maxAlternatives = 5;
    recognition.continuous = false;
    recognition.onstart = function () {
      listening = true;
      speechButton.textContent = "停止";
      speechButton.classList.add("listening");
      setStatus("聽緊，請講廣東話…");
    };
    recognition.onresult = function (event) {
      var interim = "";
      var finals = [];
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var result = event.results[i];
        if (result.isFinal) {
          for (var a = 0; a < result.length; a++) {
            var piece = usableTranscript(result[a] && result[a].transcript);
            if (piece && finals.indexOf(piece) === -1) finals.push(piece);
          }
        } else if (result[0]) {
          interim += result[0].transcript || "";
        }
      }
      if (interim) partialText.textContent = interim;
      if (finals.length) {
        partialText.textContent = "";
        insertSpeech(finals[0]);
        speechAlternatives = finals.slice(1);
        renderCandidates();
        setStatus("已加入語音文字");
      }
    };
    recognition.onerror = function (event) {
      partialText.textContent = "";
      setStatus(speechMessage(event && event.error));
    };
    recognition.onend = function () {
      listening = false;
      speechButton.textContent = "開始講廣東話";
      speechButton.classList.remove("listening");
    };
    try {
      recognition.start();
    } catch (err) {
      setStatus(speechMessage("unavailable"));
    }
  }

  function toggleSpeech() {
    if (listening) stopSpeech(false);
    else startSpeech();
  }

  function padPoint(event) {
    var rect = pad.getBoundingClientRect();
    var scaleX = pad.width / rect.width;
    var scaleY = pad.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
      t: Date.now()
    };
  }

  function resizePad() {
    var rect = pad.getBoundingClientRect();
    var ratio = window.devicePixelRatio || 1;
    var width = Math.max(1, Math.round(rect.width * ratio));
    var height = Math.max(1, Math.round(rect.height * ratio));
    if (pad.width !== width || pad.height !== height) {
      pad.width = width;
      pad.height = height;
    }
    drawPad();
  }

  function drawPad() {
    var ctx = pad.getContext("2d");
    ctx.clearRect(0, 0, pad.width, pad.height);
    ctx.fillStyle = "#fffdf8";
    ctx.fillRect(0, 0, pad.width, pad.height);
    ctx.strokeStyle = "#d7cbb8";
    ctx.lineWidth = Math.max(1, (window.devicePixelRatio || 1));
    ctx.beginPath();
    ctx.moveTo(16, pad.height / 2);
    ctx.lineTo(pad.width - 16, pad.height / 2);
    ctx.moveTo(pad.width / 2, 16);
    ctx.lineTo(pad.width / 2, pad.height - 16);
    ctx.stroke();
    ctx.strokeStyle = "#1b3a4b";
    ctx.lineWidth = 6 * (window.devicePixelRatio || 1);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    strokes.concat(currentStroke ? [currentStroke] : []).forEach(function (stroke) {
      if (!stroke.length) return;
      ctx.beginPath();
      ctx.moveTo(stroke[0][0], stroke[0][1]);
      for (var i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i][0], stroke[i][1]);
      ctx.stroke();
    });
  }

  function scheduleRecognize() {
    window.clearTimeout(recognizeTimer);
    recognizeTimer = window.setTimeout(recognizeHandwriting, 650);
  }

  function recognizeHandwriting() {
    if (mode !== "handwriting") return;
    if (!strokes.length) return;
    var ticket = ++recognizeTicket;
    setStatus("辨識緊…");
    var ink = strokes.map(function (stroke) {
      var xs = [];
      var ys = [];
      var ts = [];
      stroke.forEach(function (point, index) {
        xs.push(Math.round(point[0]));
        ys.push(Math.round(point[1]));
        ts.push(typeof point[2] === "number" ? point[2] : index * 16);
      });
      return [xs, ys, ts];
    });
    fetch(HANDWRITING_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ink: ink, width: pad.width, height: pad.height })
    }).then(function (res) {
      if (!res.ok) throw new Error("recognize failed");
      return res.json();
    }).then(function (data) {
      if (ticket !== recognizeTicket) return;
      var candidates = Array.isArray(data && data.candidates) ? data.candidates : [];
      handwritingCandidates = candidates.filter(function (item) {
        return typeof item === "string" && item.trim();
      }).slice(0, 12);
      renderCandidates();
      setStatus(handwritingCandidates.length ? "喺手寫板寫字，撳候選字就會入文稿" : "認唔到，請再寫一次");
    }).catch(function () {
      if (ticket !== recognizeTicket) return;
      setStatus("手寫辨識失敗，請檢查網絡再試");
    });
  }

  function onPadPointerDown(event) {
    if (mode !== "handwriting") return;
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    drawing = true;
    window.clearTimeout(recognizeTimer);
    var point = padPoint(event);
    currentStroke = [[point.x, point.y, point.t]];
    drawPad();
  }

  function onPadPointerMove(event) {
    if (!drawing || !currentStroke) return;
    event.preventDefault();
    var point = padPoint(event);
    currentStroke.push([point.x, point.y, point.t]);
    drawPad();
  }

  function onPadPointerUp(event) {
    if (!drawing) return;
    event.preventDefault();
    if (currentStroke && currentStroke.length) strokes.push(currentStroke);
    currentStroke = null;
    drawing = false;
    drawPad();
    scheduleRecognize();
  }

  restore();
  buildSymbols();
  buildEnglishKeyboard();
  setMode("speech");

  editor.addEventListener("input", persist);
  editor.addEventListener("focus", function () {
    editor.setAttribute("inputmode", "none");
  });

  document.getElementById("copyButton").addEventListener("click", copyText);
  document.getElementById("shareButton").addEventListener("click", shareText);
  document.getElementById("deleteButton").addEventListener("click", deleteText);
  document.getElementById("clearAllButton").addEventListener("click", clearAll);
  document.getElementById("clearPadButton").addEventListener("click", function () {
    clearPad();
    setStatus("喺手寫板寫字，撳候選字就會入文稿");
  });
  document.getElementById("recognizeButton").addEventListener("click", recognizeHandwriting);
  modeSpeech.addEventListener("click", function () { setMode("speech"); });
  modeHandwriting.addEventListener("click", function () { setMode("handwriting"); });
  modeEnglish.addEventListener("click", function () { setMode("english"); });
  speechButton.addEventListener("click", toggleSpeech);

  pad.addEventListener("pointerdown", onPadPointerDown);
  pad.addEventListener("pointermove", onPadPointerMove);
  pad.addEventListener("pointerup", onPadPointerUp);
  pad.addEventListener("pointercancel", onPadPointerUp);

  window.addEventListener("resize", function () {
    if (mode === "handwriting") resizePad();
  });
  window.addEventListener("pagehide", persist);

  window.CantoWrite = {
    insertRaw: insertRaw,
    setMode: setMode,
    recognizeHandwriting: recognizeHandwriting,
    getStrokes: function () { return strokes; },
    setStrokes: function (next) {
      strokes = next || [];
      drawPad();
    }
  };
})();
