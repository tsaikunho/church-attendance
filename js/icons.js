// 教會風格線條圖示（細線、圓角、可隨文字顏色變化）
// 使用方式：ICONS.xxx 為 SVG 字串，以 innerHTML 插入；尺寸由外層 font-size 決定
const wrap = (body) =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`

var ICONS = {
  // QR Code（QR 報到）
  qr: wrap(`
    <path d="M3.5 3.5h7v7h-7zM13.5 3.5h7v7h-7zM3.5 13.5h7v7h-7z"/>
    <path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM18 14h2.5M14 18h2.5"/>`),

  // 十字架（品牌標誌）：細線十字、兩端小圓點，帶一點裝飾感
  cross: wrap(`
    <path d="M12 2.5v19"/>
    <path d="M7.5 8.5h9"/>
    <circle cx="12" cy="8.5" r="0.9" fill="currentColor" stroke="none"/>
    <circle cx="12" cy="2.5" r="0.7" fill="currentColor" stroke="none"/>
    <path d="M8.5 21.5h7"/>`),

  // 教堂（總覽）：尖頂、拱門、頂端十字
  church: wrap(`
    <path d="M12 1.5v3.5M10.25 3.25h3.5"/>
    <path d="M7 22V12.5L12 8.5l5 4V22"/>
    <path d="M10 22v-4.5a2 2 0 0 1 4 0V22"/>
    <path d="M3.5 22h17"/>`),

  // 會友（兩人）
  people: wrap(`
    <circle cx="9" cy="8" r="3.2"/>
    <path d="M3 20.5c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6"/>
    <circle cx="17" cy="9" r="2.4"/>
    <path d="M16.6 14.8c2.5.2 4.4 2.1 4.4 5"/>`),

  // 聖經（團契／小組）
  bible: wrap(`
    <path d="M12 7.2C10.1 5.7 7.6 5.2 4 5.5v13c3.6-.3 6.1.2 8 1.7 1.9-1.5 4.4-2 8-1.7v-13c-3.6-.3-6.1.2-8 1.7z"/>
    <path d="M12 7.2v13"/>
    <path d="M12 2.2v2.6M10.9 3.5h2.2"/>`),

  // 月曆（聚會）：頂部雙環、中央小十字
  calendar: wrap(`
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/>
    <path d="M3.5 10h17M8 3v4M16 3v4"/>
    <path d="M12 12.5v5M9.8 14.8h4.4"/>`),

  // 教會鐘（出席點名）
  bell: wrap(`
    <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/>
    <path d="M10 21a2 2 0 0 0 4 0"/>
    <path d="M12 2.8v2"/>`),

  // 燭台與燭光（統計報表）：三根蠟燭，中間較高
  candles: wrap(`
    <path d="M5 20.5h14"/>
    <path d="M7 20.5v-7M12 20.5V9.5M17 20.5v-9"/>
    <path d="M7 11.5c0-1.2-.8-1.8-.8-2.8a.8.8 0 0 1 1.6 0c0 1-.8 1.6-.8 2.8z"/>
    <path d="M12 7.5c0-1.4-1-2.2-1-3.4a1 1 0 0 1 2 0c0 1.2-1 2-1 3.4z"/>
    <path d="M17 11.5c0-1.2-.8-1.8-.8-2.8a.8.8 0 0 1 1.6 0c0 1-.8 1.6-.8 2.8z"/>`),

  plus: wrap(`<path d="M12 5v14M5 12h14"/>`),

  arrow: wrap(`<path d="M4.5 12h14.5M13 6l6 6-6 6"/>`),

  search: wrap(`
    <circle cx="11" cy="11" r="6.5"/>
    <path d="M20 20l-4.3-4.3"/>`),

  info: wrap(`
    <circle cx="12" cy="12" r="9"/>
    <path d="M12 11v5.5"/>
    <circle cx="12" cy="7.8" r="0.6" fill="currentColor"/>`),

  // 百分比／出席率：細圓環加斜線（與統計卡對應）
  percent: wrap(`
    <path d="M19 5L5 19"/>
    <circle cx="7" cy="7" r="2.4"/>
    <circle cx="17" cy="17" r="2.4"/>`)
}
