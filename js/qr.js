/*
 * QR Code 工具：產生（qrcode-generator）與掃描（jsQR）
 * 兩個函式庫放在 js/vendor/，不需要 npm 或建置工具。
 * QR Code 內容只有隨機識別代碼，不含姓名、電話等個人資料。
 */
var QR = (function () {
  'use strict';

  function build(text) {
    var q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q;
  }

  // 產生可縮放的 SVG 字串（畫面與列印用）
  function svg(text) {
    return build(text).createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }

  // 產生 PNG Blob（下載圖片用，可存入手機相簿）；caption 可放姓名與編號，以換行分隔
  function png(text, size, caption, callback) {
    var q = build(text);
    var n = q.getModuleCount();
    var margin = 2;
    var cell = Math.max(1, Math.floor(size / (n + margin * 2)));
    var px = (n + margin * 2) * cell;
    var lines = caption ? caption.split('\n') : [];
    var textH = lines.length ? Math.round(px * 0.09) * lines.length + 40 : 0;
    var canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = px + textH;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (q.isDark(r, c)) ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
      }
    }
    ctx.textAlign = 'center';
    lines.forEach(function (line, i) {
      ctx.font = (i === 0 ? 'bold ' + Math.round(px * 0.09) : Math.round(px * 0.06)) + 'px sans-serif';
      ctx.fillText(line, px / 2, px + Math.round(px * 0.09) * (i + 1) + (i ? 4 : 0));
    });
    canvas.toBlob(callback, 'image/png');
  }

  // 隨機識別代碼（UUID v4）
  function newToken() {
    var c = window.crypto;
    if (c && c.randomUUID) return c.randomUUID();
    var b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  }

  function decodeImageData(img) {
    var res = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
    return res ? res.data : null;
  }

  // 相機掃描：onResult(text) 每次掃到 QR 就呼叫；回傳 { stop() }
  function startScanner(video, onResult, onError) {
    var stream = null, running = true, last = '', lastAt = 0;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d', { willReadFrequently: true });

    function tick() {
      if (!running) return;
      if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth) {
        // 縮小影像可加快辨識，手機上較不卡
        var scale = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        var text = decodeImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
        var t = Date.now();
        // 同一個代碼 3 秒內不重複通知
        if (text && (text !== last || t - lastAt > 3000)) {
          last = text; lastAt = t;
          onResult(text);
        }
      }
      requestAnimationFrame(tick);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onError('此瀏覽器無法使用相機（需要 HTTPS 或 localhost）');
      return { stop: function () {} };
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(function (s) {
        if (!running) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        video.srcObject = s;
        video.setAttribute('playsinline', 'true');
        return video.play().then(tick);
      })
      .catch(function () { onError('無法開啟相機，請允許瀏覽器使用相機權限'); });

    return {
      stop: function () {
        running = false;
        if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
        video.srcObject = null;
      }
    };
  }

  // 由圖片檔辨識 QR（相機無法使用時的備用方式）
  function scanFile(file, callback) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      callback(decodeImageData(ctx.getImageData(0, 0, canvas.width, canvas.height)));
    };
    img.onerror = function () { URL.revokeObjectURL(url); callback(null); };
    img.src = url;
  }

  return { svg: svg, png: png, newToken: newToken, startScanner: startScanner, scanFile: scanFile };
})();
