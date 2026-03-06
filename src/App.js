import { useState, useEffect, useRef } from "react";
import { dbGet, dbSet, dbSubscribe, encodeKey, decodeKey } from "./firebase";

// ─── Song & Singer Data ───────────────────────────────────────────────────────
const SONGS_DATA = [
  { title: "Alaska", singers: ["Meghan","Sasha","Hend","Kira","Annemaria","Kate"] },
  { title: "American Idiot", singers: ["Caitlin","Rose","Kate","Kira","Tom","Bryan","Dustin F"] },
  { title: "American Pie", singers: ["Suzy","David","Matt","Tom","John","Evan","Steve","Ryan"] },
  { title: "American Tune", singers: ["Caitlin","Meghan","Sasha","Rose","Hend","Laura","Lynne","Jiyoun","Polly"] },
  { title: "Empire State / NY State of Mind", singers: ["Margalit","Caitlin","Kira","Jiyoun","Evan","Rick","Ryan","Ben"] },
  { title: "For What It's Worth", singers: ["Margalit","Sasha","Kira","Jiyoun","Kate","Rick","Dustin S","Ben"] },
  { title: "I Got a Gal in Kalamazoo", singers: ["Renee","Rose","Kim","David","Matt","Don"] },
  { title: "Kiss", singers: ["Rose","Hend","Anna-Linnea","Suzy","Bryan","Tom","Dustin F","Daniel"] },
  { title: "Mississippi Song", singers: ["Margalit","Annemaria","Kate","Kim"] },
  { title: "Ohio", singers: ["Meghan","Sasha","Lynne","Laura","Rick","Don"] },
  { title: "Party in the USA", singers: ["Meghan","Lori","Annemaria","Kira","Jiyoun","Anna-Linnea","Matt","Daniel"] },
  { title: "Rhapsody of New York", singers: ["Caitlin","Renee","Margalit","Kim","Annemaria","Lynne","Polly","Jiyoun"] },
  { title: "Rhode Island is Famous for You", singers: ["Kim","Polly","Lynne","Dustin S","Don"] },
  { title: "Sweet Home Alabama", singers: ["Renee","Lori","Anna-Linnea","Polly","Evan","Bryan","Ben"] },
  { title: "Take Five", singers: ["Kim","Dustin F"] },
  { title: "Take Me Home Country Roads", singers: ["Hend","Kim","Laura","Anna-Linnea","Matt","Steve"] },
  { title: "Texas Hold 'em", singers: ["Caitlin","Kira","Annemaria","Matt","Rick","Ben"] },
  { title: "Walking in Memphis", singers: ["Rose","Sasha","Polly","Lori","Rick","Bryan","Tom","John"] },
];
const ALL_SINGERS = [...new Set(SONGS_DATA.flatMap(s => s.singers))].sort();
const DEFAULT_REHEARSAL_COUNT = 3;
const MIN_DAYS_BETWEEN = 5;
const FINAL_WEEKEND = ["2026-05-02","2026-05-03"];

// ─── Date/Time Helpers ────────────────────────────────────────────────────────
function getAvailableSlots(dateStr) {
  const dow = new Date(dateStr + "T00:00:00").getDay();
  const isWeekend = dow === 0 || dow === 6;
  const isFW = FINAL_WEEKEND.includes(dateStr);
  const slots = [];
  if (isFW) {
    for (let h = 9; h < 21; h++) {
      slots.push(`${dateStr}T${String(h).padStart(2,"0")}:00`);
      slots.push(`${dateStr}T${String(h).padStart(2,"0")}:30`);
    }
  } else if (isWeekend) {
    for (let h = 9; h <= 20; h++) slots.push(`${dateStr}T${String(h).padStart(2,"0")}:00`);
  } else {
    for (let h = 18; h <= 21; h++) slots.push(`${dateStr}T${String(h).padStart(2,"0")}:00`);
  }
  return slots;
}
function slotDuration(s) { return FINAL_WEEKEND.includes(s.split("T")[0]) ? 30 : 60; }
function slotDate(s) { return s.split("T")[0]; }
function daysBetween(a, b) { return Math.round(Math.abs(new Date(a+"T00:00:00") - new Date(b+"T00:00:00")) / 86400000); }
function formatSlot(slotStr) {
  const [date, time] = slotStr.split("T");
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mStr = m === 0 ? "" : `:${String(m).padStart(2,"0")}`;
  const d = new Date(date + "T00:00:00");
  return `${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d.getDay()]} ${["Jan","Feb","Mar","Apr","May"][d.getMonth()]} ${d.getDate()} @ ${h12}${mStr}${period}`;
}
function formatDateHeader(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  return `${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][d.getDay()]}, ${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]} ${d.getDate()}`;
}
function getUpcomingDates() {
  const dates = [], today = new Date(), cutoff = new Date("2026-05-04");
  today.setHours(0,0,0,0);
  let cur = new Date(today);
  while (cur < cutoff) { dates.push(cur.toISOString().split("T")[0]); cur.setDate(cur.getDate()+1); }
  return dates;
}
function travelMinutes(loc1, loc2) {
  if (!loc1?.lat || !loc2?.lat) return 20;
  const R=6371, r=x=>x*Math.PI/180, dLat=r(loc2.lat-loc1.lat), dLon=r(loc2.lng-loc1.lng);
  const a=Math.sin(dLat/2)**2+Math.cos(r(loc1.lat))*Math.cos(r(loc2.lat))*Math.sin(dLon/2)**2;
  return Math.round(R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))/30*60)+5;
}

// ─── Firebase data helpers ────────────────────────────────────────────────────
// Singer availability stored per-singer: /availability/{encodedName}
async function saveSingerAvailability(name, data) {
  await dbSet(`availability/${encodeKey(name)}`, data);
}
async function loadAllAvailability() {
  const raw = await dbGet("availability");
  if (!raw) return {};
  const out = {};
  Object.entries(raw).forEach(([k, v]) => { out[decodeKey(k)] = v; });
  return out;
}
async function loadSingerAvailability(name) {
  return await dbGet(`availability/${encodeKey(name)}`);
}

// Song config: /song_locations, /rehearsal_counts, /chart_organizers
async function loadSongConfig() {
  const [locs, counts, orgs] = await Promise.all([
    dbGet("song_locations"),
    dbGet("rehearsal_counts"),
    dbGet("chart_organizers"),
  ]);
  return { locs: locs||{}, counts: counts||{}, orgs: orgs||{} };
}

// Schedule: /schedule (array stored as object with numeric keys)
async function saveSchedule(schedule) {
  // Store as plain object to avoid Firebase array quirks
  const obj = {};
  schedule.forEach((s, i) => { obj[i] = s; });
  await dbSet("schedule", obj);
}
async function loadSchedule() {
  const raw = await dbGet("schedule");
  if (!raw) return [];
  return Object.values(raw);
}

// ─── Optimizer ────────────────────────────────────────────────────────────────
function findBestSlot(song, allSlots, availability, schedule, songLocations, skippedSlots, skippedDates, singerLastSlot) {
  const locsRaw = songLocations[song.title];
  const locOptions = Array.isArray(locsRaw) && locsRaw.length ? locsRaw : (locsRaw?.label ? [locsRaw] : [null]);
  const isAvail = (singer, slot) => {
    const av = availability[singer]; if (!av) return false;
    const s = av.slots; return s?.has ? s.has(slot) : (Array.isArray(s) ? s.includes(slot) : false);
  };
  const hasConflict = (singer, slot, dur) => schedule.some(sess => {
    if (!sess.singers.includes(singer) || sess.unscheduled) return false;
    const sS=new Date(sess.slot), sE=new Date(sS.getTime()+sess.duration*60000);
    const tS=new Date(slot), tE=new Date(tS.getTime()+dur*60000);
    return tS<sE && tE>sS;
  });
  const travelOk = (singer, slot, loc) => {
    const prev = singerLastSlot[singer]; if (!prev) return true;
    const prevEnd = new Date(new Date(prev.slot).getTime()+prev.duration*60000);
    const gap = (new Date(slot)-prevEnd)/60000;
    if (gap<0) return false;
    if (gap===0) return prev.location?.label===loc?.label;
    return gap >= ((!loc||!prev.location) ? 15 : travelMinutes(prev.location, loc));
  };
  const travelCost = (singer, loc) => {
    const prev=singerLastSlot[singer];
    if (!prev||!loc||!prev.location||prev.location?.label===loc?.label) return 0;
    return travelMinutes(prev.location, loc);
  };
  let bestFull = null;
  for (const slot of allSlots) {
    if (skippedSlots?.has(slot)) continue;
    const date = slotDate(slot), dur = slotDuration(slot);
    if (skippedDates.some(pd => daysBetween(pd, date) < MIN_DAYS_BETWEEN)) continue;
    if (!song.singers.every(s => isAvail(s, slot))) continue;
    if (song.singers.some(s => hasConflict(s, slot, dur))) continue;
    for (const loc of locOptions) {
      if (song.singers.some(s => !travelOk(s, slot, loc))) continue;
      const cost = song.singers.reduce((sum,s)=>sum+travelCost(s,loc),0);
      if (!bestFull || cost < bestFull.cost) bestFull = { slot, location: loc, cost, duration: dur, partial: false, singers: [...song.singers], absent: [] };
    }
    if (bestFull?.slot === slot) break;
  }
  if (bestFull) return bestFull;
  let bestPartial = null;
  for (const slot of allSlots) {
    if (skippedSlots?.has(slot)) continue;
    const date = slotDate(slot), dur = slotDuration(slot);
    if (skippedDates.some(pd => daysBetween(pd, date) < MIN_DAYS_BETWEEN)) continue;
    for (const loc of locOptions) {
      const attending = song.singers.filter(s => isAvail(s,slot) && !hasConflict(s,slot,dur) && travelOk(s,slot,loc));
      if (!attending.length) continue;
      const cost = attending.reduce((sum,s)=>sum+travelCost(s,loc),0);
      if (!bestPartial || attending.length>bestPartial.singers.length || (attending.length===bestPartial.singers.length && cost<bestPartial.cost)) {
        bestPartial = { slot, location: loc, cost, duration: dur, partial: true, singers: attending, absent: song.singers.filter(s=>!attending.includes(s)) };
      }
    }
  }
  return bestPartial || null;
}

function runOptimizer(availability, songLocations, rehearsalCounts) {
  const schedule = [], singerLastSlot = {}, songScheduledDates = {};
  const allSlots = [...new Set(Object.values(availability).flatMap(a=>[...(a.slots||[])]))].sort();
  for (const song of SONGS_DATA) {
    const needed = rehearsalCounts[song.title] ?? DEFAULT_REHEARSAL_COUNT;
    songScheduledDates[song.title] = [];
    for (let rehearsalNum = 1; rehearsalNum <= needed; rehearsalNum++) {
      const result = findBestSlot(song, allSlots, availability, schedule, songLocations, new Set(), songScheduledDates[song.title], singerLastSlot);
      if (result) {
        const { slot, location, duration, partial, singers, absent } = result;
        schedule.push({ id: `${song.title}__${rehearsalNum}`, song: song.title, rehearsalNum, totalRehearsals: needed, location, slot, duration, singers, absent, attendingCount: singers.length, partial, status: "pending", unscheduled: false });
        singers.forEach(s => { singerLastSlot[s] = { slot, duration, location }; });
        songScheduledDates[song.title].push(slotDate(slot));
      } else {
        schedule.push({ id: `${song.title}__${rehearsalNum}`, song: song.title, rehearsalNum, totalRehearsals: needed, location: null, slot: null, duration: 60, singers: song.singers, absent: [], attendingCount: 0, partial: false, status: "unscheduled", unscheduled: true });
      }
    }
  }
  return schedule;
}

// ─── Design tokens ────────────────────────────────────────────────────────────
const cl = {
  bg:"#0f0f1a", card:"#16162a", border:"#2a2a4a",
  accent:"#c8a96e", accentL:"#e8c98e",
  text:"#e8e4da", muted:"#8a8aaa",
  ok:"#4caf82", warn:"#e8834a", info:"#7a9fd4", danger:"#d07070",
  chip:"#1e1e38",
};

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600&family=DM+Sans:wght@300;400;500&display=swap');
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'DM Sans',sans-serif;background:${cl.bg};color:${cl.text};min-height:100vh}
  ::-webkit-scrollbar{width:6px}::-webkit-scrollbar-track{background:${cl.bg}}::-webkit-scrollbar-thumb{background:${cl.border};border-radius:3px}
  .app{max-width:980px;margin:0 auto;padding:0 16px 80px}
  .header{padding:32px 0 20px;text-align:center;border-bottom:1px solid ${cl.border};margin-bottom:24px}
  .header h1{font-family:'Playfair Display',serif;font-size:2rem;color:${cl.accent};letter-spacing:.02em}
  .header p{color:${cl.muted};font-size:.85rem;margin-top:6px}
  .tabs{display:flex;gap:3px;background:${cl.card};border:1px solid ${cl.border};border-radius:12px;padding:4px;margin-bottom:24px;flex-wrap:wrap}
  .tab{flex:1;min-width:100px;padding:9px 5px;border:none;background:transparent;color:${cl.muted};font-family:'DM Sans',sans-serif;font-size:.72rem;cursor:pointer;border-radius:8px;transition:all .2s;text-align:center}
  .tab.active{background:${cl.accent};color:#0f0f1a;font-weight:600}
  .tab:hover:not(.active){color:${cl.text};background:${cl.chip}}
  .card{background:${cl.card};border:1px solid ${cl.border};border-radius:14px;padding:20px;margin-bottom:16px}
  .card-title{font-family:'Playfair Display',serif;font-size:1.1rem;color:${cl.accentL};margin-bottom:14px}
  .label{font-size:.75rem;color:${cl.muted};text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px}
  select,input[type=text]{width:100%;padding:10px 12px;background:${cl.chip};border:1px solid ${cl.border};border-radius:8px;color:${cl.text};font-family:'DM Sans',sans-serif;font-size:.9rem;outline:none;transition:border-color .2s}
  select:focus,input:focus{border-color:${cl.accent}} select option{background:#1e1e38}
  .btn{padding:9px 18px;border:none;border-radius:8px;font-family:'DM Sans',sans-serif;font-size:.88rem;font-weight:500;cursor:pointer;transition:all .2s}
  .btn-primary{background:${cl.accent};color:#0f0f1a}.btn-primary:hover{background:${cl.accentL}}.btn-primary:disabled{opacity:.45;cursor:default}
  .btn-ghost{background:transparent;border:1px solid ${cl.border};color:${cl.muted}}.btn-ghost:hover{border-color:${cl.accent};color:${cl.accent}}
  .btn-ok{background:#1a3a2a;border:1px solid ${cl.ok};color:${cl.ok}}.btn-ok:hover{background:#1f4a32}
  .btn-maybe{background:#10203a;border:1px solid ${cl.info};color:${cl.info}}.btn-maybe:hover{background:#152840}
  .btn-danger{background:#2a1010;border:1px solid #7a3030;color:${cl.danger}}.btn-danger:hover{background:#3a1515}
  .btn-sm{padding:5px 12px;font-size:.75rem}
  .slot-grid{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .slot-chip{padding:5px 10px;border-radius:6px;font-size:.75rem;cursor:pointer;border:1px solid transparent;transition:all .15s;user-select:none}
  .slot-chip.avail{background:#1a3a2a;border-color:#2a5a3a;color:#7adaaa}.slot-chip.avail:hover{background:#1f4a32}
  .slot-chip.unavail{background:${cl.chip};border-color:${cl.border};color:${cl.muted}}.slot-chip.unavail:hover{border-color:#2a5a3a;color:#7adaaa}
  .date-section{margin-bottom:20px}
  .date-header{font-size:.85rem;font-weight:500;color:${cl.accent};margin-bottom:8px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .tag{font-size:.7rem;background:#2a2010;color:#c8a030;border-radius:4px;padding:2px 7px}
  .singer-grid{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
  .singer-chip{padding:6px 13px;border-radius:20px;font-size:.82rem;cursor:pointer;border:1px solid ${cl.border};background:${cl.chip};color:${cl.muted};transition:all .2s}
  .singer-chip.selected{background:#1a2a1a;border-color:${cl.ok};color:${cl.ok}}
  .singer-chip.has-data{border-color:${cl.accent};color:${cl.accentL}}
  .week-nav{display:flex;align-items:center;gap:12px;margin-bottom:16px}
  .week-nav button{background:${cl.chip};border:1px solid ${cl.border};color:${cl.text};padding:6px 12px;border-radius:6px;cursor:pointer;font-size:.85rem}
  .week-nav button:hover{border-color:${cl.accent}}
  .week-label{font-size:.85rem;color:${cl.accent};flex:1;text-align:center}
  .notice{background:#1a2010;border:1px solid #3a5020;border-radius:8px;padding:12px 14px;font-size:.82rem;color:#a0c870;margin-bottom:16px}
  .err{background:#2a1010;border:1px solid #5a2020;border-radius:8px;padding:12px 14px;font-size:.82rem;color:#d07070;margin-bottom:16px}
  .saved-badge{display:inline-flex;align-items:center;gap:5px;font-size:.75rem;color:${cl.ok}}
  .stat-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px}
  .stat{background:${cl.chip};border:1px solid ${cl.border};border-radius:10px;padding:12px 14px;flex:1;min-width:85px}
  .stat-num{font-family:'Playfair Display',serif;font-size:1.5rem;color:${cl.accent}}
  .stat-label{font-size:.68rem;color:${cl.muted};margin-top:2px}
  .prog{background:${cl.border};border-radius:4px;height:6px;margin-top:8px}
  .prog-bar{height:6px;border-radius:4px;background:${cl.accent};transition:width .5s}
  .count-row{display:grid;grid-template-columns:1fr auto;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid ${cl.border}}
  .count-row:last-child{border-bottom:none}
  .count-controls{display:flex;align-items:center;gap:8px}
  .count-btn{width:30px;height:30px;border-radius:6px;border:1px solid ${cl.border};background:${cl.chip};color:${cl.text};font-size:1.1rem;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all .15s}
  .count-btn:hover{border-color:${cl.accent};color:${cl.accent}}
  .count-val{width:32px;text-align:center;font-size:1rem;font-weight:600;color:${cl.accentL};font-family:'Playfair Display',serif}
  .song-name{font-size:.9rem;font-weight:500}
  .song-sub{font-size:.72rem;color:${cl.muted};margin-top:2px}
  .sched-item{padding:14px 16px;border-radius:10px;margin-bottom:10px;border-left:4px solid ${cl.accent};background:${cl.chip};transition:all .25s}
  .sched-item.partial-att{border-left-color:${cl.warn}}
  .sched-item.st-accepted{border-left-color:${cl.ok};background:#0e1f14}
  .sched-item.st-maybe{border-left-color:${cl.info};background:#0e1520}
  .sched-item.st-declined{border-left-color:${cl.danger};background:#1a0e0e;opacity:.6}
  .sched-item.st-unscheduled{border-left-color:#5a2020;opacity:.55}
  .sched-song{font-size:.95rem;font-weight:500;color:${cl.accentL}}
  .sched-meta{font-size:.78rem;color:${cl.muted};margin-top:5px;line-height:1.5}
  .sched-singers{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}
  .s-tag{padding:3px 8px;background:#1a1a2e;border:1px solid ${cl.border};border-radius:4px;font-size:.72rem;color:${cl.muted}}
  .s-tag.absent{background:#2a1a1a;border-color:#5a3030;color:#aa7070;text-decoration:line-through}
  .badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:10px;font-size:.68rem;font-weight:600;margin-left:5px}
  .b-full{background:#1a3a2a;color:${cl.ok}} .b-partial{background:#3a2a10;color:${cl.warn}}
  .b-accepted{background:#1a3a2a;color:${cl.ok}} .b-maybe{background:#10203a;color:${cl.info}}
  .b-declined{background:#2a1010;color:${cl.danger}} .b-pending{background:#2a2510;color:${cl.accent}}
  .filter-row{display:flex;gap:8px;align-items:center;margin-bottom:16px;flex-wrap:wrap}
  .loc-label{font-size:.7rem;font-weight:500;min-width:80px;text-align:right}
  .org-badge{display:inline-flex;align-items:center;gap:4px;background:#1e1a2e;border:1px solid #3a3060;border-radius:12px;padding:2px 9px;font-size:.72rem;color:#a890e0}
  .response-btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
  .alt-slot-info{background:#12121e;border:1px solid ${cl.border};border-radius:7px;padding:9px 12px;margin-top:8px;font-size:.78rem;color:${cl.muted};line-height:1.5}
  .song-setup-block{padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid ${cl.border}}
  .song-setup-block:last-child{border-bottom:none}
  .spinner{display:inline-block;width:16px;height:16px;border:2px solid ${cl.border};border-top-color:${cl.accent};border-radius:50%;animation:spin .7s linear infinite;margin-right:6px}
  @keyframes spin{to{transform:rotate(360deg)}}
`;

// ─── Tab 1: Singer Availability ───────────────────────────────────────────────
function SingerAvailabilityTab() {
  const [sel, setSel] = useState(null);
  const [home, setHome] = useState("");
  const [singerSlots, setSingerSlots] = useState(new Set());
  const [savedMap, setSavedMap] = useState({});
  const [weekOff, setWeekOff] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);

  // Load which singers already have data
  useEffect(() => {
    dbGet("availability").then(raw => {
      if (raw) setSavedMap(Object.fromEntries(Object.keys(raw).map(k => [decodeKey(k), true])));
    });
  }, []);

  const pickSinger = async (name) => {
    setLoading(true);
    setSel(name);
    setSaved(false);
    const data = await loadSingerAvailability(name);
    setHome(data?.homeLocation || "");
    setSingerSlots(new Set(data?.slots || []));
    setLoading(false);
  };

  const toggle = (slot) => {
    setSingerSlots(prev => {
      const next = new Set(prev);
      next.has(slot) ? next.delete(slot) : next.add(slot);
      return next;
    });
    setSaved(false);
  };

  const allDay = (dateStr) => {
    const ds = getAvailableSlots(dateStr);
    setSingerSlots(prev => {
      const next = new Set(prev);
      const allSel = ds.every(x => next.has(x));
      if (allSel) ds.forEach(x => next.delete(x));
      else ds.forEach(x => next.add(x));
      return next;
    });
    setSaved(false);
  };

  const save = async () => {
    if (!sel) return;
    setSaving(true);
    await saveSingerAvailability(sel, { homeLocation: home, slots: [...singerSlots] });
    setSavedMap(prev => ({ ...prev, [sel]: true }));
    setSaved(true);
    setSaving(false);
  };

  const allDates = getUpcomingDates();
  const weeks = []; let wk = [];
  allDates.forEach(d => {
    const dow = new Date(d+"T00:00:00").getDay();
    if (dow === 1 && wk.length > 0) { weeks.push(wk); wk = []; }
    wk.push(d);
  });
  if (wk.length) weeks.push(wk);
  const week = weeks[weekOff] || weeks[0] || [];

  return (
    <div>
      <div className="notice">
        Select your name, enter your home location (city/neighbourhood), then click time slots when you're available. <b>Save</b> when done. <span style={{color:cl.accentL}}>Gold name = data already saved.</span>
      </div>
      <div className="card">
        <div className="card-title">Who are you?</div>
        <div className="singer-grid">
          {ALL_SINGERS.map(n => (
            <div key={n} className={`singer-chip ${sel===n?"selected":""} ${savedMap[n]?"has-data":""}`} onClick={() => pickSinger(n)}>{n}</div>
          ))}
        </div>
      </div>

      {sel && (<>
        {loading && <div className="notice"><span className="spinner"></span>Loading your data…</div>}
        {!loading && (<>
          <div className="card">
            <div className="card-title">Your Home Location</div>
            <div className="label">City or neighbourhood (used to estimate travel between rehearsals)</div>
            <input type="text" value={home} placeholder="e.g. Mill Valley, CA"
              onChange={e => { setHome(e.target.value); setSaved(false); }} />
          </div>
          <div className="card">
            <div className="card-title">Your Available Times</div>
            <div className="week-nav">
              <button onClick={() => setWeekOff(Math.max(0, weekOff-1))}>← Prev</button>
              <span className="week-label">{week.length ? `${formatDateHeader(week[0])} – ${formatDateHeader(week[week.length-1])}` : "–"}</span>
              <button onClick={() => setWeekOff(Math.min(weeks.length-1, weekOff+1))}>Next →</button>
            </div>
            {week.map(dateStr => {
              const ds = getAvailableSlots(dateStr);
              if (!ds.length) return null;
              const isFW = FINAL_WEEKEND.includes(dateStr);
              const allSel = ds.every(s => singerSlots.has(s));
              return (
                <div className="date-section" key={dateStr}>
                  <div className="date-header">
                    {formatDateHeader(dateStr)}
                    {isFW && <span className="tag">⚡ Final Weekend</span>}
                    <button className="btn btn-ghost btn-sm" onClick={() => allDay(dateStr)}>
                      {allSel ? "Deselect all" : "Select all"}
                    </button>
                  </div>
                  <div className="slot-grid">
                    {ds.map(slot => (
                      <div key={slot} className={`slot-chip ${singerSlots.has(slot)?"avail":"unavail"}`} onClick={() => toggle(slot)}>
                        {slot.split("T")[1]}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{display:"flex",gap:"12px",alignItems:"center"}}>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save My Availability"}
            </button>
            {saved && <span className="saved-badge">✓ Saved to cloud</span>}
            <span style={{fontSize:".78rem",color:cl.muted}}>{singerSlots.size} slots selected</span>
          </div>
        </>)}
      </>)}
    </div>
  );
}

// ─── Tab 2: Rehearsal Counts ──────────────────────────────────────────────────
function RehearsalCountsTab() {
  const [counts, setCounts] = useState({});
  const [saved, setSaved] = useState(false);
  useEffect(() => { dbGet("rehearsal_counts").then(d => { if (d) setCounts(d); }); }, []);
  const get = t => counts[t] ?? DEFAULT_REHEARSAL_COUNT;
  const adj = (t, delta) => { setCounts(p => ({ ...p, [t]: Math.max(1, Math.min(8, (p[t] ?? DEFAULT_REHEARSAL_COUNT) + delta)) })); setSaved(false); };
  const setAll = n => { const a = {}; SONGS_DATA.forEach(s => { a[s.title] = n; }); setCounts(a); setSaved(false); };
  const total = SONGS_DATA.reduce((sum, s) => sum + get(s.title), 0);
  return (
    <div>
      <div className="notice">Set how many rehearsals each song needs. Rehearsals are spaced at least <b>{MIN_DAYS_BETWEEN} days apart</b>.</div>
      <div className="card">
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"16px",flexWrap:"wrap",gap:"10px"}}>
          <div className="card-title" style={{margin:0}}>Rehearsals per Song</div>
          <div style={{display:"flex",gap:"6px",alignItems:"center"}}>
            <span style={{fontSize:".8rem",color:cl.muted}}>Set all:</span>
            {[1,2,3,4,5].map(n => <button key={n} className="count-btn" style={{width:"34px"}} onClick={() => setAll(n)}>{n}</button>)}
          </div>
        </div>
        {SONGS_DATA.map(s => (
          <div className="count-row" key={s.title}>
            <div><div className="song-name">{s.title}</div><div className="song-sub">{s.singers.length} singers · {s.singers.join(", ")}</div></div>
            <div className="count-controls">
              <button className="count-btn" onClick={() => adj(s.title, -1)}>−</button>
              <div className="count-val">{get(s.title)}</div>
              <button className="count-btn" onClick={() => adj(s.title, +1)}>+</button>
            </div>
          </div>
        ))}
        <div style={{marginTop:"14px",paddingTop:"12px",borderTop:`1px solid ${cl.border}`,fontSize:".82rem",color:cl.muted}}>
          Total sessions: <b style={{color:cl.accentL}}>{total}</b>
        </div>
      </div>
      <div style={{display:"flex",gap:"12px",alignItems:"center"}}>
        <button className="btn btn-primary" onClick={async () => { await dbSet("rehearsal_counts", counts); setSaved(true); }}>Save Rehearsal Counts</button>
        {saved && <span className="saved-badge">✓ Saved</span>}
      </div>
    </div>
  );
}

// ─── Tab 3: Song Setup (locations + organizers) ───────────────────────────────
function SongSetupTab() {
  const [locs, setLocs] = useState({});
  const [organizers, setOrganizers] = useState({});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    Promise.all([dbGet("song_locations"), dbGet("chart_organizers")]).then(([l, o]) => {
      if (l) {
        const m = {};
        Object.entries(l).forEach(([s, v]) => { m[s] = Array.isArray(v) ? v : (v?.label ? [{ label: v.label }] : [""]); });
        setLocs(m);
      }
      if (o) setOrganizers(o);
    });
  }, []);

  const getLocs = t => locs[t] || [""];
  const updLoc = (t, i, v) => { setLocs(p => { const a = [...(p[t]||[""])]; a[i] = v; return { ...p, [t]: a }; }); setSaved(false); };
  const addLoc = t => { setLocs(p => { const a = p[t]||[""]; return a.length >= 3 ? p : { ...p, [t]: [...a, ""] }; }); setSaved(false); };
  const remLoc = (t, i) => { setLocs(p => { const a = [...(p[t]||[""])]; a.splice(i, 1); return { ...p, [t]: a.length ? a : [""] }; }); setSaved(false); };

  const saveAll = async () => {
    const cleanedLocs = {};
    Object.entries(locs).forEach(([s, a]) => {
      const f = (Array.isArray(a) ? a : [a]).filter(l => typeof l === "string" ? l.trim() : l?.label?.trim());
      if (f.length) cleanedLocs[s] = f.map(l => ({ label: typeof l === "string" ? l.trim() : l.label }));
    });
    await Promise.all([dbSet("song_locations", cleanedLocs), dbSet("chart_organizers", organizers)]);
    setSaved(true);
  };

  const lColors = [cl.ok, cl.accent, cl.info], lLabels = ["Primary", "Alternate", "Third option"];
  return (
    <div>
      <div className="notice">Assign a <b>chart organizer</b> for each song and enter up to 3 rehearsal locations. The optimizer picks the location that minimizes travel.</div>
      <div className="card">
        <div className="card-title">Song Setup</div>
        {SONGS_DATA.map(song => {
          const dl = getLocs(song.title);
          const dla = Array.isArray(dl) ? dl : [dl];
          return (
            <div className="song-setup-block" key={song.title}>
              <div style={{marginBottom:"10px"}}><div className="song-name">{song.title}</div><div className="song-sub">{song.singers.join(", ")}</div></div>
              <div style={{display:"flex",alignItems:"center",gap:"10px",marginBottom:"10px",flexWrap:"wrap"}}>
                <span style={{fontSize:".78rem",color:cl.muted,minWidth:"110px"}}>Chart organizer:</span>
                <select value={organizers[song.title]||""} onChange={e => { setOrganizers(p => ({ ...p, [song.title]: e.target.value })); setSaved(false); }} style={{width:"auto",minWidth:"160px"}}>
                  <option value="">— assign organizer —</option>
                  {song.singers.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                {organizers[song.title] && <span className="org-badge">🎼 {organizers[song.title]}</span>}
              </div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:"6px"}}>
                <span style={{fontSize:".78rem",color:cl.muted}}>Rehearsal locations:</span>
                {dla.length < 3 && <button className="btn btn-ghost btn-sm" onClick={() => addLoc(song.title)}>+ Add location</button>}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:"6px"}}>
                {dla.map((loc, idx) => {
                  const val = typeof loc === "string" ? loc : (loc?.label || "");
                  return (
                    <div key={idx} style={{display:"flex",gap:"8px",alignItems:"center"}}>
                      <span className="loc-label" style={{color:lColors[idx]}}>{lLabels[idx]}</span>
                      <input type="text" value={val} placeholder="e.g. 123 Main St, Mill Valley" onChange={e => updLoc(song.title, idx, e.target.value)} style={{flex:1}} />
                      {dla.length > 1 && <button onClick={() => remLoc(song.title, idx)} style={{background:"none",border:"none",color:cl.muted,cursor:"pointer",fontSize:"1.1rem",padding:"0 4px",lineHeight:1}}>×</button>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{display:"flex",gap:"12px",alignItems:"center"}}>
        <button className="btn btn-primary" onClick={saveAll}>Save Song Setup</button>
        {saved && <span className="saved-badge">✓ Saved</span>}
      </div>
    </div>
  );
}

// ─── Tab 4: Generate Schedule ─────────────────────────────────────────────────
function GenerateTab({ onScheduleGenerated }) {
  const [status, setStatus] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Promise.all([loadAllAvailability(), dbGet("song_locations"), dbGet("rehearsal_counts"), dbGet("chart_organizers")])
      .then(([av, sl, rc, co]) => setData({ av: av||{}, sl: sl||{}, rc: rc||{}, co: co||{} }));
  }, []);

  const singerCount = data ? Object.keys(data.av).length : 0;
  const locCount = data ? Object.values(data.sl).filter(l => Array.isArray(l) ? l.length > 0 : l?.label).length : 0;
  const orgCount = data ? Object.values(data.co).filter(Boolean).length : 0;
  const totalSessions = data ? SONGS_DATA.reduce((sum, s) => sum + (data.rc[s.title] ?? DEFAULT_REHEARSAL_COUNT), 0) : "…";

  const generate = async () => {
    setLoading(true); setStatus(null);
    try {
      const avS = {};
      Object.entries(data.av).forEach(([singer, avd]) => { avS[singer] = { ...avd, slots: new Set(avd.slots || []) }; });
      const schedule = runOptimizer(avS, data.sl, data.rc);
      const withOrg = schedule.map(sess => ({ ...sess, organizer: data.co[sess.song] || null }));
      await saveSchedule(withOrg);
      onScheduleGenerated();
      const full = withOrg.filter(s => !s.unscheduled && !s.partial).length;
      const part = withOrg.filter(s => s.partial).length;
      const un = withOrg.filter(s => s.unscheduled).length;
      setStatus({ ok: true, msg: `Done! ${full} full-attendance, ${part} partial, ${un} unschedulable.` });
    } catch(e) { setStatus({ ok: false, msg: "Error: " + e.message }); }
    setLoading(false);
  };

  return (
    <div>
      <div className="card">
        <div className="card-title">Pre-flight Check</div>
        <div className="stat-row">
          <div className="stat"><div className="stat-num">{singerCount}/{ALL_SINGERS.length}</div><div className="stat-label">Singers with availability</div><div className="prog"><div className="prog-bar" style={{width:`${(singerCount/ALL_SINGERS.length)*100}%`}}></div></div></div>
          <div className="stat"><div className="stat-num">{locCount}/{SONGS_DATA.length}</div><div className="stat-label">Songs with locations</div><div className="prog"><div className="prog-bar" style={{width:`${(locCount/SONGS_DATA.length)*100}%`}}></div></div></div>
          <div className="stat"><div className="stat-num">{orgCount}/{SONGS_DATA.length}</div><div className="stat-label">Chart organizers</div><div className="prog"><div className="prog-bar" style={{width:`${(orgCount/SONGS_DATA.length)*100}%`}}></div></div></div>
          <div className="stat"><div className="stat-num">{totalSessions}</div><div className="stat-label">Total sessions</div></div>
        </div>
        {data && singerCount < ALL_SINGERS.length && <div className="err">⚠ {ALL_SINGERS.length - singerCount} singer(s) missing — may fall back to partial attendance.</div>}
      </div>
      <div className="card">
        <div className="card-title">Optimization Rules</div>
        <ul style={{fontSize:".82rem",color:cl.muted,lineHeight:1.9,paddingLeft:"18px"}}>
          <li>Rehearsals for each song spaced at least <b style={{color:cl.text}}>{MIN_DAYS_BETWEEN} calendar days apart</b></li>
          <li><b style={{color:cl.text}}>Pass 1:</b> Earliest slot where all singers are free — lowest-travel location chosen</li>
          <li><b style={{color:cl.text}}>Pass 2:</b> If no full slot exists, picks the slot with the most singers available</li>
          <li>Chart organizers Accept / Maybe / Decline each time in the Review tab</li>
          <li>Declined sessions are re-optimized, skipping declined slots</li>
        </ul>
      </div>
      {status && <div className={status.ok?"notice":"err"} style={{marginBottom:"16px"}}>{status.msg}</div>}
      <button className="btn btn-primary" onClick={generate} disabled={loading||!data} style={{fontSize:"1rem",padding:"14px 32px"}}>
        {loading ? "Optimizing…" : "⚙ Generate Optimal Schedule"}
      </button>
    </div>
  );
}

// ─── Tab 5: Review Schedule ───────────────────────────────────────────────────
function ReviewScheduleTab() {
  const [schedule, setScheduleState] = useState(null);
  const scheduleRef = useRef(null);
  const [avData, setAvData] = useState(null);
  const [slData, setSlData] = useState(null);
  const [filterSinger, setFilterSinger] = useState("All");
  const [filterSong, setFilterSong] = useState("All");
  const [filterStatus, setFilterStatus] = useState("All");
  const [filterOrg, setFilterOrg] = useState("All");
  const [rescheduling, setRescheduling] = useState(null);

  const setSchedule = (val) => { scheduleRef.current = val; setScheduleState(val); };

  useEffect(() => {
    Promise.all([loadSchedule(), loadAllAvailability(), dbGet("song_locations")])
      .then(([s, a, l]) => { setSchedule(s||[]); setAvData(a||{}); setSlData(l||{}); });
  }, []);

  const save = async (updated) => { await saveSchedule(updated); setSchedule([...updated]); };

  const respond = (id, newStatus) => {
    const current = scheduleRef.current || [];
    const updated = current.map(s => s.id === id ? { ...s, status: newStatus } : s);
    saveSchedule(updated);
    setSchedule(updated);
  };

  const reschedule = async (sessId) => {
    setRescheduling(sessId);
    const current = scheduleRef.current || [];
    const sess = current.find(s => s.id === sessId);
    if (!sess) { setRescheduling(null); return; }
    const song = SONGS_DATA.find(s => s.title === sess.song);
    if (!song) { setRescheduling(null); return; }
    const skippedSlots = new Set();
    if (sess.slot) skippedSlots.add(sess.slot);
    (sess.declinedSlots||[]).forEach(s => skippedSlots.add(s));
    const skippedDates = current.filter(s => s.song===sess.song && s.rehearsalNum!==sess.rehearsalNum && s.slot && !s.unscheduled).map(s => slotDate(s.slot));
    const singerLastSlot = {};
    const others = current.filter(s => s.id!==sessId && s.slot && !s.unscheduled && s.status!=="declined").sort((a,b) => a.slot<b.slot?-1:1);
    others.forEach(s2 => { s2.singers.forEach(s => { singerLastSlot[s] = { slot:s2.slot, duration:s2.duration, location:s2.location }; }); });
    const avS = {};
    Object.entries(avData).forEach(([singer, avd]) => { avS[singer] = { ...avd, slots: new Set(avd.slots||[]) }; });
    const conflictBase = current.filter(s => s.id!==sessId && s.slot && !s.unscheduled && s.status!=="declined");
    const allSlots = [...new Set(Object.values(avS).flatMap(a => [...(a.slots||[])]))].sort();
    const result = findBestSlot(song, allSlots, avS, conflictBase, slData, skippedSlots, skippedDates, singerLastSlot);
    const prevDeclined = [...(sess.declinedSlots||[])];
    if (sess.slot) prevDeclined.push(sess.slot);
    const updated = current.map(s => {
      if (s.id !== sessId) return s;
      if (result) return { ...s, slot:result.slot, location:result.location, duration:result.duration, singers:result.singers, absent:result.absent, attendingCount:result.singers.length, partial:result.partial, status:"pending", declinedSlots:prevDeclined, unscheduled:false };
      return { ...s, slot:null, unscheduled:true, status:"unscheduled", declinedSlots:prevDeclined };
    });
    await save(updated);
    setRescheduling(null);
  };

  if (!schedule) return <div style={{color:cl.muted,padding:"20px"}}><span className="spinner"></span>Loading schedule…</div>;
  if (!schedule.length) return <div className="card"><p style={{color:cl.muted}}>No schedule yet — go to Generate Schedule first.</p></div>;

  const scheduled = schedule.filter(s => !s.unscheduled);
  const unscheduled = schedule.filter(s => s.unscheduled);
  const sCounts = { accepted:0, maybe:0, declined:0, pending:0 };
  scheduled.forEach(s => { const st = s.status||"pending"; if (sCounts[st]!==undefined) sCounts[st]++; });
  const allOrgs = [...new Set(schedule.map(s => s.organizer).filter(Boolean))].sort();

  let filtered = scheduled;
  if (filterSinger !== "All") filtered = filtered.filter(s => s.singers.includes(filterSinger)||(s.absent||[]).includes(filterSinger));
  if (filterSong !== "All") filtered = filtered.filter(s => s.song === filterSong);
  if (filterStatus !== "All") filtered = filtered.filter(s => (s.status||"pending") === filterStatus);
  if (filterOrg !== "All") filtered = filtered.filter(s => s.organizer === filterOrg);

  const sorted = [...filtered].sort((a,b) => (!a.slot?1:!b.slot?-1:a.slot<b.slot?-1:1));
  const byDate = {};
  sorted.forEach(sess => { const date = sess.slot ? slotDate(sess.slot) : "__unsched"; if (!byDate[date]) byDate[date]=[]; byDate[date].push(sess); });

  const stLabel = { accepted:"✓ Accepted", maybe:"~ Maybe", declined:"✕ Declined", pending:"· Pending" };
  const stClass = { accepted:"st-accepted", maybe:"st-maybe", declined:"st-declined", pending:"" };
  const bClass  = { accepted:"b-accepted", maybe:"b-maybe", declined:"b-declined", pending:"b-pending" };

  return (
    <div>
      <div className="stat-row">
        <div className="stat"><div className="stat-num" style={{color:cl.ok}}>{sCounts.accepted}</div><div className="stat-label">Accepted</div></div>
        <div className="stat"><div className="stat-num" style={{color:cl.info}}>{sCounts.maybe}</div><div className="stat-label">Maybe</div></div>
        <div className="stat"><div className="stat-num" style={{color:cl.danger}}>{sCounts.declined}</div><div className="stat-label">Declined</div></div>
        <div className="stat"><div className="stat-num" style={{color:cl.accent}}>{sCounts.pending}</div><div className="stat-label">Pending</div></div>
        <div className="stat"><div className="stat-num" style={{color:"#666"}}>{unscheduled.length}</div><div className="stat-label">Unschedulable</div></div>
      </div>
      <div className="filter-row">
        <span style={{fontSize:".8rem",color:cl.muted}}>Filter:</span>
        {allOrgs.length > 0 && <select value={filterOrg} onChange={e=>setFilterOrg(e.target.value)} style={{width:"auto",minWidth:"150px"}}>
          <option value="All">All organizers</option>
          {allOrgs.map(o => <option key={o} value={o}>🎼 {o}'s songs</option>)}
        </select>}
        <select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} style={{width:"auto",minWidth:"120px"}}>
          <option value="All">All statuses</option>
          <option value="pending">Pending</option><option value="accepted">Accepted</option><option value="maybe">Maybe</option><option value="declined">Declined</option>
        </select>
        <select value={filterSong} onChange={e=>setFilterSong(e.target.value)} style={{width:"auto",minWidth:"170px"}}>
          <option value="All">All songs</option>
          {SONGS_DATA.map(s => <option key={s.title} value={s.title}>{s.title}</option>)}
        </select>
        <select value={filterSinger} onChange={e=>setFilterSinger(e.target.value)} style={{width:"auto",minWidth:"130px"}}>
          <option value="All">All singers</option>
          {ALL_SINGERS.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {Object.entries(byDate).map(([date, sessions]) => {
        const isUn = date === "__unsched";
        return (
          <div key={date} className="date-section">
            <div className="date-header" style={{fontSize:".9rem",fontWeight:600}}>
              {isUn ? <span style={{color:cl.danger}}>⚠ No slot found</span> : formatDateHeader(date)}
              {!isUn && FINAL_WEEKEND.includes(date) && <span className="tag">Final Weekend</span>}
              <span style={{fontSize:".75rem",color:cl.muted,marginLeft:"auto"}}>{sessions.length} session{sessions.length!==1?"s":""}</span>
            </div>
            {sessions.map(sess => {
              const st = sess.status||"pending", isR = rescheduling===sess.id;
              const totalSgrs = sess.singers.length + (sess.absent?.length||0);
              return (
                <div key={sess.id} className={`sched-item ${sess.partial&&!sess.unscheduled?"partial-att":""} ${stClass[st]||""}`}>
                  <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:"8px",flexWrap:"wrap"}}>
                    <div style={{display:"flex",alignItems:"center",gap:"4px",flexWrap:"wrap"}}>
                      <span className="sched-song">{sess.song}</span>
                      <span className={`badge ${sess.partial?"b-partial":"b-full"}`}>Rehearsal {sess.rehearsalNum}/{sess.totalRehearsals}</span>
                      {sess.partial && <span className="badge b-partial">⚠ {sess.attendingCount}/{totalSgrs} present</span>}
                      <span className={`badge ${bClass[st]||"b-pending"}`}>{stLabel[st]||st}</span>
                    </div>
                    {sess.organizer && <span className="org-badge">🎼 {sess.organizer}</span>}
                  </div>
                  {sess.slot && <div className="sched-meta">🕐 {formatSlot(sess.slot)} · {sess.duration} min{sess.location?.label&&` · 📍 ${sess.location.label}`}</div>}
                  <div className="sched-singers">
                    {sess.singers.map(s => <span key={s} className="s-tag">{s}</span>)}
                    {sess.absent?.map(s => <span key={s} className="s-tag absent">{s}</span>)}
                  </div>
                  {!sess.unscheduled && sess.slot && (
                    <div className="response-btns">
                      <button className={`btn btn-sm ${st==="accepted"?"btn-ok":"btn-ghost"}`} onClick={()=>respond(sess.id,"accepted")}>✓ Accept</button>
                      <button className={`btn btn-sm ${st==="maybe"?"btn-maybe":"btn-ghost"}`} onClick={()=>respond(sess.id,"maybe")}>~ Maybe</button>
                      <button className={`btn btn-sm ${st==="declined"?"btn-danger":"btn-ghost"}`} onClick={()=>respond(sess.id,"declined")}>✕ Decline</button>
                      {st==="declined" && <button className="btn btn-sm btn-primary" onClick={()=>reschedule(sess.id)} disabled={isR}>{isR?"Searching…":"↺ Find New Time"}</button>}
                      {st!=="pending" && <button className="btn btn-sm btn-ghost" style={{opacity:.5}} onClick={()=>respond(sess.id,"pending")}>↩ Reset</button>}
                    </div>
                  )}
                  {sess.declinedSlots?.length > 0 && (
                    <div className="alt-slot-info">
                      <span style={{color:cl.text,fontWeight:500}}>Previously declined: </span>
                      {sess.declinedSlots.map(s => formatSlot(s)).join(" · ")}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}

      {unscheduled.filter(s => filterSong==="All"||s.song===filterSong).length > 0 && (
        <div style={{marginTop:"24px"}}>
          <div style={{color:cl.danger,fontSize:".85rem",fontWeight:600,marginBottom:"10px"}}>⚠ Could not schedule</div>
          {unscheduled.filter(s => filterSong==="All"||s.song===filterSong).map(sess => (
            <div key={sess.id} className="sched-item st-unscheduled">
              <div style={{display:"flex",justifyContent:"space-between",flexWrap:"wrap",gap:"6px"}}>
                <div><span className="sched-song">{sess.song}</span><span style={{color:cl.muted,fontSize:".8rem"}}> — Rehearsal {sess.rehearsalNum}/{sess.totalRehearsals}</span></div>
                {sess.organizer && <span className="org-badge">🎼 {sess.organizer}</span>}
              </div>
              <div className="sched-meta">No available slot found (respecting {MIN_DAYS_BETWEEN}-day spacing rule)</div>
              <div className="sched-singers">{sess.singers.map(s => <span key={s} className="s-tag">{s}</span>)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── App Shell ────────────────────────────────────────────────────────────────
const TABS = ["Singer Availability","Rehearsal Counts","Song Setup","Generate Schedule","Review Schedule"];

export default function App() {
  const [activeTab, setActiveTab] = useState(0);
  const [schedKey, setSchedKey] = useState(0);
  return (
    <>
      <style>{css}</style>
      <div className="app">
        <div className="header">
          <h1>PEV Jazz &amp; Pop 2026</h1>
          <p>Small Group Rehearsal Scheduler · May 2026</p>
        </div>
        <div className="tabs">
          {TABS.map((tab, i) => (
            <button key={i} className={`tab ${activeTab===i?"active":""}`} onClick={() => setActiveTab(i)}>{tab}</button>
          ))}
        </div>
        {activeTab===0 && <SingerAvailabilityTab />}
        {activeTab===1 && <RehearsalCountsTab />}
        {activeTab===2 && <SongSetupTab />}
        {activeTab===3 && <GenerateTab onScheduleGenerated={() => { setSchedKey(k=>k+1); setActiveTab(4); }} />}
        {activeTab===4 && <ReviewScheduleTab key={schedKey} />}
      </div>
    </>
  );
}
