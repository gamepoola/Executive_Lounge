/* Executive Breakfast Check-in (PWA)
   - Package fixed: Executive Lounge Breakfast
   - Load multiple XLSX
   - Room not found => alert "ไม่สามารถรับประทานอาหารที่นี่ได้"
   - Room + Name OR Room + Pax supported
   - Pax input for check-in amount
   - Enter OR Check-in button
   - Export with date+time suffix to prevent overwrite
*/

const LS_KEY = "executive_breakfast_pwa_v3";
const FIXED_PACKAGE = "Executive"; // display only

const $ = (id) => document.getElementById(id);

const fileInput = $("fileInput");
const clearFilesBtn = $("clearFilesBtn");
const roomInput = $("roomInput");
const paxInput = $("paxInput");
const checkinBtn = $("checkinBtn");

const exportBtn = $("exportBtn");
const exportCsvBtn = $("exportCsvBtn");
const resetCheckinsBtn = $("resetCheckinsBtn");

const statRooms = $("statRooms");
const statGuests = $("statGuests");
const statChecked = $("statChecked");
const statRemain = $("statRemain");

const dataStatus = $("dataStatus");
const logBox = $("logBox");

const roomStatusBox = $("roomStatusBox");
const roomStatusBadge = $("roomStatusBadge");
const roomStatusText = $("roomStatusText");
const roomStatusCount = $("roomStatusCount");

const modalBack = $("modalBack");
const modalTitle = $("modalTitle");
const modalBody = $("modalBody");
const modalClose = $("modalClose");

const pwaStatus = $("pwaStatus");

let state = {
  // rooms: { "A105": { room:"A105", guests:Set<string>, totalGuests:number, checkedIn:number, lastTs:string|null } }
  rooms: {},
  // log: array of {ts, room, package, action, delta, checkedIn, totalGuests}
  log: []
};

// ---------- Utilities ----------
function nowLocalISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function fileStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function normalizeRoom(v) {
  if (v === undefined || v === null) return "";
  return String(v).trim().replace(/\s+/g, "").toUpperCase();
}

function isLikelyRoom(v) {
  const r = normalizeRoom(v);
  return /^([A-D]\d{2,4}|LD\d{2,4})$/.test(r);
}

function safeText(v) {
  if (v === undefined || v === null) return "";
  return String(v).replace(/\s+/g, " ").trim();
}

function toInt(v, fallback = 0) {
  const n = Number(String(v).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

function beepBad() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "square";
    o.frequency.value = 180;
    g.gain.value = 0.08;
    o.connect(g); g.connect(ctx.destination);
    o.start();
    setTimeout(() => { o.stop(); ctx.close(); }, 160);
  } catch (_) {}
}

function openModal(title, bodyHtml) {
  modalTitle.textContent = title;
  modalBody.innerHTML = bodyHtml;
  modalBack.style.display = "grid";
}
function closeModal() {
  modalBack.style.display = "none";
}
modalClose.addEventListener("click", closeModal);
modalBack.addEventListener("click", (e) => { if (e.target === modalBack) closeModal(); });

function saveState() {
  const compact = {
    rooms: Object.fromEntries(Object.entries(state.rooms).map(([k, v]) => {
      return [k, {
        room: v.room,
        guests: Array.from(v.guests || []),
        totalGuests: v.totalGuests || 0,
        checkedIn: v.checkedIn || 0,
        lastTs: v.lastTs || null
      }];
    })),
    log: state.log
  };
  localStorage.setItem(LS_KEY, JSON.stringify(compact));
}

function loadState() {
  const raw = localStorage.getItem(LS_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    state.rooms = {};
    for (const [k, v] of Object.entries(parsed.rooms || {})) {
      state.rooms[k] = {
        room: v.room,
        guests: new Set(v.guests || []),
        totalGuests: Number(v.totalGuests || 0),
        checkedIn: Number(v.checkedIn || 0),
        lastTs: v.lastTs || null
      };
    }
    state.log = Array.isArray(parsed.log) ? parsed.log : [];
  } catch (_) {}
}

function updateStats() {
  const roomsCount = Object.keys(state.rooms).length;
  let guestsTotal = 0;
  let checked = 0;
  for (const r of Object.values(state.rooms)) {
    guestsTotal += (r.totalGuests || 0);
    checked += Math.min(r.checkedIn || 0, r.totalGuests || 0);
  }
  statRooms.textContent = roomsCount;
  statGuests.textContent = guestsTotal;
  statChecked.textContent = checked;
  statRemain.textContent = Math.max(guestsTotal - checked, 0);

  dataStatus.textContent = roomsCount ? "พร้อมใช้งาน" : "ยังไม่ได้โหลดไฟล์";
}

function renderLog() {
  if (!state.log.length) {
    logBox.innerHTML = `<div class="sub" style="padding:10px">ยังไม่มีรายการ</div>`;
    return;
  }
  const last = state.log.slice().reverse().slice(0, 80);
  logBox.innerHTML = last.map(item => {
    const actionText = item.action === "CHECKIN" ? `Check-in +${item.delta}` : item.action;
    return `
      <div class="log-item">
        <div>
          <div><b>${item.room}</b> <span class="tag">[${FIXED_PACKAGE}]</span> • ${actionText}</div>
          <div class="sub">${item.ts}</div>
        </div>
        <div class="pill"> ${item.checkedIn}/${item.totalGuests} </div>
      </div>
    `;
  }).join("");
}

function setRoomStatus(room) {
  const r = state.rooms[room];
  if (!r) {
    roomStatusBox.style.display = "flex";
    roomStatusBadge.classList.add("bad");
    roomStatusBadge.textContent = "ไม่พบห้อง";
    roomStatusText.textContent = `ห้อง ${room} ไม่มีในรายการที่โหลด`;
    roomStatusCount.textContent = "0/0";
    return;
  }
  roomStatusBox.style.display = "flex";
  roomStatusBadge.classList.remove("bad");
  const remain = Math.max((r.totalGuests||0) - (r.checkedIn||0), 0);
  roomStatusBadge.textContent = remain === 0 && (r.totalGuests||0) > 0 ? "ครบแล้ว" : "ยังไม่ครบ";
  roomStatusText.textContent = `ห้อง ${room} • เหลือ ${remain} คน`;
  roomStatusCount.textContent = `${Math.min(r.checkedIn||0, r.totalGuests||0)}/${r.totalGuests||0}`;
}

// ---------- XLSX Parsing ----------
function findHeaderIndex(headers, candidates) {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9ก-๙]/g, "");
  const H = headers.map(h => norm(h));
  for (let i = 0; i < H.length; i++) {
    for (const c of candidates) {
      if (H[i] === norm(c)) return i;
      if (H[i].includes(norm(c))) return i;
    }
  }
  return -1;
}

function readSheetRows(sheet) {
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" });
  if (!aoa || aoa.length === 0) return null;

  // find first header-like row
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(15, aoa.length); i++) {
    const nonEmpty = aoa[i].filter(x => String(x).trim() !== "").length;
    if (nonEmpty >= 2) { headerRowIdx = i; break; }
  }

  const headers = aoa[headerRowIdx].map(h => String(h || "").trim());
  const rows = aoa.slice(headerRowIdx + 1);
  return { headers, rows };
}

function guessRoomIndex(headers, rows) {
  // If header matching fails, guess which column looks like rooms.
  const colCount = Math.max(...rows.slice(0, 30).map(r => r.length), headers.length);
  const score = new Array(colCount).fill(0);

  for (const row of rows.slice(0, 60)) {
    for (let c = 0; c < colCount; c++) {
      if (isLikelyRoom(row[c])) score[c] += 1;
    }
  }
  let best = -1, bestScore = 0;
  for (let c = 0; c < score.length; c++) {
    if (score[c] > bestScore) { bestScore = score[c]; best = c; }
  }
  return bestScore >= 3 ? best : -1; // need some confidence
}

async function loadXlsxFiles(files) {
  if (!files || !files.length) return;

  if (!window.XLSX) {
    openModal("โหลดไม่สำเร็จ", `ยังโหลดไลบรารี XLSX ไม่ทัน ลองรีเฟรชหน้าเว็บอีกครั้ง`);
    return;
  }

  let addedRooms = 0;
  let addedGuests = 0;
  let usedPaxColumn = 0;

  for (const f of files) {
    const buf = await f.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });

    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      const parsed = readSheetRows(sheet);
      if (!parsed) continue;

      const { headers, rows } = parsed;

      let roomIdx = findHeaderIndex(headers, [
        "room", "roomno", "roomnumber", "เลขห้อง", "ห้อง", "room no", "rm", "rmno"
      ]);

      // guest/name column (optional)
      const guestIdx = findHeaderIndex(headers, [
        "guest", "guestname", "fullname", "name", "ชื่อ", "ชื่อลูกค้า", "guest name", "full name"
      ]);

      // pax column (optional)
      const paxIdx = findHeaderIndex(headers, [
        "pax", "adult", "adults", "noofguest", "guests", "จำนวนคน", "จำนวนท่าน", "คน"
      ]);

      if (roomIdx < 0) {
        roomIdx = guessRoomIndex(headers, rows);
      }
      if (roomIdx < 0) continue;

      for (const row of rows) {
        const roomVal = normalizeRoom(row[roomIdx]);
        if (!roomVal) continue;
        if (!isLikelyRoom(roomVal)) continue;

        if (!state.rooms[roomVal]) {
          state.rooms[roomVal] = {
            room: roomVal,
            guests: new Set(),
            totalGuests: 0,
            checkedIn: 0,
            lastTs: null
          };
          addedRooms++;
        }

        // If there is pax column with value, use as totalGuests (max)
        if (paxIdx >= 0) {
          const pax = toInt(row[paxIdx], 0);
          if (pax > 0) {
            usedPaxColumn += 1;
            state.rooms[roomVal].totalGuests = Math.max(state.rooms[roomVal].totalGuests || 0, pax);
          }
        }

        // Else collect guest names to derive totalGuests
        if (guestIdx >= 0) {
          const guestVal = safeText(row[guestIdx]);
          if (guestVal) {
            const before = state.rooms[roomVal].guests.size;
            state.rooms[roomVal].guests.add(guestVal);
            const after = state.rooms[roomVal].guests.size;
            if (after > before) addedGuests += 1;
          }
        }
      }
    }
  }

  // If totalGuests still 0, use guests count
  for (const r of Object.values(state.rooms)) {
    if (!r.totalGuests || r.totalGuests === 0) {
      r.totalGuests = r.guests.size;
    }
    // clamp checkedIn
    r.checkedIn = Math.min(r.checkedIn, r.totalGuests);
  }

  saveState();
  updateStats();
  renderLog();

  openModal(
    "โหลดไฟล์สำเร็จ",
    `เพิ่มห้องใหม่ <span class="okText">${addedRooms}</span> ห้อง • เพิ่มรายชื่อใหม่ <span class="okText">${addedGuests}</span> รายการ` +
    (usedPaxColumn ? `<br/><span class="sub">พบคอลัมน์ PAX และนำมาใช้บางแถว (${usedPaxColumn})</span>` : ``)
  );

  // focus for fast typing
  setTimeout(()=>roomInput.focus(), 200);
}

// ---------- Check-in logic ----------
function checkIn(roomRaw, paxRaw) {
  const room = normalizeRoom(roomRaw);
  if (!room) return;

  const pax = Math.max(1, toInt(paxRaw, 1));
  const record = state.rooms[room];

  if (!record) {
    beepBad();
    setRoomStatus(room);
    openModal("ไม่ผ่านการตรวจสอบ", `<div class="dangerText" style="font-size:18px">ไม่สามารถรับประทานอาหารที่นี่ได้</div><div class="sub" style="margin-top:6px">ห้อง <b>${room}</b> ไม่มีอยู่ในเอกสารที่โหลด</div>`);
    return;
  }

  const total = record.totalGuests || 0;
  const remaining = Math.max(total - (record.checkedIn || 0), 0);

  if (total > 0 && remaining === 0) {
    setRoomStatus(room);
    openModal("เช็คอินครบแล้ว", `ห้อง <b>${room}</b> เช็คอินครบ <b>${record.checkedIn}/${total}</b> แล้ว`);
    return;
  }

  const add = (total > 0) ? Math.min(pax, remaining) : pax;
  record.checkedIn = (record.checkedIn || 0) + add;
  if (total > 0) record.checkedIn = Math.min(record.checkedIn, total);
  record.lastTs = nowLocalISO();

  state.log.push({
    ts: record.lastTs,
    room,
    package: FIXED_PACKAGE,
    action: "CHECKIN",
    delta: add,
    checkedIn: record.checkedIn,
    totalGuests: total
  });

  saveState();
  updateStats();
  renderLog();
  setRoomStatus(room);

  const names = Array.from(record.guests || []);
  const list = names.length
    ? `<div class="sub" style="margin-top:8px">รายชื่อ (ตัวอย่าง):</div>
       <ul style="margin:6px 0 0 18px; color:#cfe2ff">
         ${names.slice(0, 10).map(n => `<li>${n}</li>`).join("")}
         ${names.length>10?`<li>…อีก ${names.length-10} รายชื่อ</li>`:""}
       </ul>`
    : "";

  const note = (add < pax && total > 0)
    ? `<div class="sub" style="margin-top:8px">หมายเหตุ: กรอก PAX = ${pax} แต่เหลือ ${remaining} → ระบบนับให้ครบ (เพิ่ม ${add})</div>`
    : "";

  openModal(
    "เช็คอินสำเร็จ",
    `ห้อง <b>${room}</b> • <b>${FIXED_PACKAGE}</b><br/>
     สถานะ: <b>${record.checkedIn}/${total}</b>${note}${list}`
  );
}

// ---------- Export ----------
function exportXlsx() {
  const rows = [];
  const roomsSorted = Object.keys(state.rooms).sort((a,b) => a.localeCompare(b, "en"));
  for (const room of roomsSorted) {
    const r = state.rooms[room];
    rows.push({
      Room: room,
      Package: FIXED_PACKAGE,
      TotalGuests: r.totalGuests,
      CheckedIn: r.checkedIn,
      Remaining: Math.max((r.totalGuests || 0) - (r.checkedIn || 0), 0),
      LastCheckIn: r.lastTs || ""
    });
  }

  const logRows = state.log.map(x => ({
    Timestamp: x.ts,
    Room: x.room,
    Package: FIXED_PACKAGE,
    Action: x.action,
    Delta: x.delta ?? "",
    CheckedIn: x.checkedIn,
    TotalGuests: x.totalGuests
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Summary");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logRows), "Log");

  XLSX.writeFile(wb, `executive_breakfast_checkins_${fileStamp()}.xlsx`);
}

function exportCsv() {
  const roomsSorted = Object.keys(state.rooms).sort((a,b) => a.localeCompare(b, "en"));
  const header = ["Room","Package","TotalGuests","CheckedIn","Remaining","LastCheckIn"].join(",");
  const lines = [header];

  for (const room of roomsSorted) {
    const r = state.rooms[room];
    const line = [
      room,
      FIXED_PACKAGE,
      r.totalGuests || 0,
      r.checkedIn || 0,
      Math.max((r.totalGuests||0)-(r.checkedIn||0),0),
      (r.lastTs || "").replace(/,/g, " ")
    ].join(",");
    lines.push(line);
  }

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `executive_breakfast_checkins_${fileStamp()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// ---------- UI actions ----------
function triggerCheckin() {
  const room = roomInput.value;
  const pax = paxInput.value;
  roomInput.value = "";
  paxInput.value = paxInput.value || "1";
  checkIn(room, pax);
  // keep focus for fast input
  setTimeout(()=>roomInput.focus(), 150);
}

fileInput.addEventListener("change", async () => {
  await loadXlsxFiles(Array.from(fileInput.files || []));
  fileInput.value = "";
});

clearFilesBtn.addEventListener("click", () => {
  state.rooms = {};
  state.log = [];
  saveState();
  updateStats();
  renderLog();
  roomStatusBox.style.display = "none";
  openModal("ล้างข้อมูลแล้ว", "ล้างห้อง/รายชื่อ/Log ทั้งหมดเรียบร้อย");
});

roomInput.addEventListener("input", () => {
  const r = normalizeRoom(roomInput.value);
  if (r && isLikelyRoom(r)) setRoomStatus(r);
  else roomStatusBox.style.display = "none";
});

roomInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    triggerCheckin();
  }
});

paxInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    triggerCheckin();
  }
});

checkinBtn.addEventListener("click", triggerCheckin);

exportBtn.addEventListener("click", exportXlsx);
exportCsvBtn.addEventListener("click", exportCsv);

resetCheckinsBtn.addEventListener("click", () => {
  for (const r of Object.values(state.rooms)) {
    r.checkedIn = 0;
    r.lastTs = null;
  }
  state.log.push({
    ts: nowLocalISO(),
    room: "-",
    package: FIXED_PACKAGE,
    action: "RESET_CHECKINS",
    delta: "",
    checkedIn: 0,
    totalGuests: 0
  });
  saveState();
  updateStats();
  renderLog();
  roomStatusBox.style.display = "none";
  openModal("รีเซ็ตแล้ว", "รีเซ็ตเฉพาะจำนวน Check-in (รายชื่อ/ห้องยังอยู่)");
});

// ---------- PWA / Service Worker ----------
async function setupPWA() {
  try {
    if ("serviceWorker" in navigator) {
      await navigator.serviceWorker.register("./sw.js");
      pwaStatus.innerHTML = `PWA: <b>พร้อมใช้งาน</b>`;
    } else {
      pwaStatus.innerHTML = `PWA: <b>อุปกรณ์ไม่รองรับ</b>`;
    }
  } catch (_) {
    pwaStatus.innerHTML = `PWA: <b>ลงทะเบียนไม่สำเร็จ</b>`;
  }
}

// ---------- Init ----------
(function init(){
  loadState();
  updateStats();
  renderLog();
  setupPWA();
  setTimeout(()=>roomInput.focus(), 250);
})();
