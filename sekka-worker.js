// سكة — Cloudflare Worker
// الإعداد: اربط D1 باسم DB، ثم أضف مفاتيح الذكاء الاصطناعي كـ Secrets (انظر README-DEPLOY.txt).
// لا تضع مفاتيح API داخل هذا الملف أو داخل واجهة المتصفح.

const PER_VISITOR = 20; // الحد اليومي لعمليات الذكاء الاصطناعي لكل زائر
const PER_DAY = 60; // إجمالي عمليات الذكاء الاصطناعي في اليوم (يحمي حصة Tavily المجانية)
const PER_REQUESTS = 5; // طلبات صيانة لكل زائر في اليوم
const WA = "201067816535";
const SW_JS = `
const CACHE = "sekka-v2";
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.add("/offline")).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/") || u.pathname.startsWith("/admin")) return;
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r).then(m => m || caches.match("/offline"))));
  }
});
self.addEventListener("notificationclick", e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window" }).then(cs => { for (const c of cs) { if ("focus" in c) { c.navigate("/garage"); return c.focus(); } } return self.clients.openWindow("/garage"); })); });
`;
const OFFLINE_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b6b4f"><title>سكة | لا يوجد اتصال</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f7f5;color:#172820;font:17px/1.9 system-ui,Arial;padding:20px}main{max-width:460px;background:#fff;border-radius:20px;padding:26px;box-shadow:0 10px 30px #0001;text-align:center}h1{margin:0 0 6px;color:#0b6b4f}a.b{display:inline-block;margin:6px;padding:10px 18px;border-radius:30px;background:#0b6b4f;color:#fff;text-decoration:none;font-weight:700}p.s{font-size:14px;color:#52645b}@media(prefers-color-scheme:dark){body{background:#0b1612;color:#e8f2ec}main{background:#12231c}a.b{background:#2fc88b;color:#04150e}p.s{color:#9fb5a9}}</style></head><body><main><h1>مفيش اتصال بالإنترنت</h1><p>الصفحة دي محتاجة إنترنت. أرقام الطوارئ شغالة من غير نت:</p><p><a class="b" href="tel:123">الإسعاف 123</a><a class="b" href="tel:122">الشرطة 122</a></p><p class="s">لما الاتصال يرجع، اضغط تحديث. الصفحات اللي زرتها قبل كده بتتفتح من الذاكرة.</p><a class="b" href="/" onclick="location.reload();return false">إعادة المحاولة</a></main></body></html>`;
// لو الكتالوج مفيهوش محركات لموديل معين، بنعرض سعات شائعة ليختار منها الزائر أقرب واحدة (مش بيانات مؤكدة للموديل).
const GENERIC_ENGINES = ["1.0 لتر","1.2 لتر","1.3 لتر","1.4 لتر","1.5 لتر","1.6 لتر","1.8 لتر","2.0 لتر","2.4 لتر","2.5 لتر","3.0 لتر أو أكتر","ديزل","هايبرد","كهرباء"];
const DTC_SEED = [["P0011", "توقيت عمود الكامات متقدم (بنك 1)", "Camshaft Position A - Timing Over-Advanced (Bank 1)", "المحرك", "متوسط"], ["P0016", "عدم توافق عمود الكرنك مع عمود الكامات", "Crankshaft/Camshaft Position Correlation (Bank 1 Sensor A)", "المحرك", "عالي"], ["P0087", "ضغط سكة الوقود منخفض", "Fuel Rail/System Pressure - Too Low", "الوقود", "عالي"], ["P0100", "دائرة حساس تدفق الهواء MAF", "Mass or Volume Air Flow Circuit", "الحساسات", "متوسط"], ["P0101", "أداء حساس تدفق الهواء MAF خارج النطاق", "Mass or Volume Air Flow Circuit Range/Performance", "الحساسات", "متوسط"], ["P0102", "إشارة حساس MAF منخفضة", "Mass or Volume Air Flow Circuit Low Input", "الحساسات", "متوسط"], ["P0103", "إشارة حساس MAF عالية", "Mass or Volume Air Flow Circuit High Input", "الحساسات", "متوسط"], ["P0110", "دائرة حساس حرارة هواء السحب", "Intake Air Temperature Circuit", "الحساسات", "منخفض"], ["P0113", "إشارة حساس حرارة هواء السحب عالية", "Intake Air Temperature Circuit High Input", "الحساسات", "منخفض"], ["P0115", "دائرة حساس حرارة مياه التبريد", "Engine Coolant Temperature Circuit", "التبريد", "متوسط"], ["P0117", "إشارة حساس حرارة المياه منخفضة", "Engine Coolant Temperature Circuit Low Input", "التبريد", "متوسط"], ["P0118", "إشارة حساس حرارة المياه عالية", "Engine Coolant Temperature Circuit High Input", "التبريد", "متوسط"], ["P0120", "دائرة حساس وضع الدواسة/الخانق", "Throttle/Pedal Position Sensor/Switch A Circuit", "الحساسات", "متوسط"], ["P0128", "ترموستات المياه - حرارة أقل من المعتاد", "Coolant Thermostat (Coolant Temperature Below Thermostat Regulating Temperature)", "التبريد", "متوسط"], ["P0130", "دائرة حساس الأكسجين (بنك 1 حساس 1)", "O2 Sensor Circuit (Bank 1 Sensor 1)", "العادم", "متوسط"], ["P0133", "استجابة بطيئة لحساس الأكسجين (بنك 1 حساس 1)", "O2 Sensor Circuit Slow Response (Bank 1 Sensor 1)", "العادم", "متوسط"], ["P0135", "سخان حساس الأكسجين (بنك 1 حساس 1)", "O2 Sensor Heater Circuit (Bank 1 Sensor 1)", "العادم", "متوسط"], ["P0171", "خليط الوقود فقير (بنك 1)", "System Too Lean (Bank 1)", "الوقود", "متوسط"], ["P0172", "خليط الوقود غني (بنك 1)", "System Too Rich (Bank 1)", "الوقود", "متوسط"], ["P0174", "خليط الوقود فقير (بنك 2)", "System Too Lean (Bank 2)", "الوقود", "متوسط"], ["P0175", "خليط الوقود غني (بنك 2)", "System Too Rich (Bank 2)", "الوقود", "متوسط"], ["P0200", "دائرة البخاخات", "Injector Circuit", "الوقود", "متوسط"], ["P0217", "سخونة زائدة في المحرك", "Engine Coolant Over Temperature Condition", "التبريد", "عالي"], ["P0230", "دائرة التحكم الأساسية في طلمبة البنزين", "Fuel Pump Primary Circuit", "الوقود", "عالي"], ["P0234", "ضغط الشاحن التوربيني أعلى من المطلوب", "Turbocharger/Supercharger Overboost Condition", "الشاحن", "عالي"], ["P0299", "ضغط الشاحن التوربيني أقل من المطلوب", "Turbocharger/Supercharger Underboost", "الشاحن", "متوسط"], ["P0300", "حرق غير منتظم / مسفاير عشوائي", "Random/Multiple Cylinder Misfire Detected", "الإشعال", "عالي"], ["P0301", "مسفاير في السلندر 1", "Cylinder 1 Misfire Detected", "الإشعال", "عالي"], ["P0302", "مسفاير في السلندر 2", "Cylinder 2 Misfire Detected", "الإشعال", "عالي"], ["P0303", "مسفاير في السلندر 3", "Cylinder 3 Misfire Detected", "الإشعال", "عالي"], ["P0304", "مسفاير في السلندر 4", "Cylinder 4 Misfire Detected", "الإشعال", "عالي"], ["P0325", "دائرة حساس الدقة (Knock)", "Knock Sensor 1 Circuit (Bank 1)", "الحساسات", "متوسط"], ["P0335", "دائرة حساس عمود الكرنك", "Crankshaft Position Sensor A Circuit", "الحساسات", "عالي"], ["P0340", "دائرة حساس عمود الكامات", "Camshaft Position Sensor A Circuit (Bank 1)", "الحساسات", "عالي"], ["P0401", "تدفق غاز EGR غير كافٍ", "Exhaust Gas Recirculation Flow Insufficient Detected", "العادم", "متوسط"], ["P0420", "كفاءة الكتاليزر أقل من الحد (بنك 1)", "Catalyst System Efficiency Below Threshold (Bank 1)", "العادم", "متوسط"], ["P0430", "كفاءة الكتاليزر أقل من الحد (بنك 2)", "Catalyst System Efficiency Below Threshold (Bank 2)", "العادم", "متوسط"], ["P0441", "تدفق تطهير نظام EVAP غير صحيح", "Evaporative Emission System Incorrect Purge Flow", "الوقود", "منخفض"], ["P0442", "تسريب صغير في نظام EVAP", "Evaporative Emission System Leak Detected (Small Leak)", "الوقود", "منخفض"], ["P0455", "تسريب كبير في نظام EVAP", "Evaporative Emission System Leak Detected (Large Leak)", "الوقود", "منخفض"], ["P0456", "تسريب صغير جداً في نظام EVAP", "Evaporative Emission System Leak Detected (Very Small Leak)", "الوقود", "منخفض"], ["P0480", "دائرة التحكم في مروحة التبريد 1", "Cooling Fan 1 Control Circuit", "التبريد", "عالي"], ["P0500", "دائرة حساس سرعة السيارة", "Vehicle Speed Sensor A", "الحساسات", "متوسط"], ["P0505", "نظام التحكم في السرعة الهادئة (Idle)", "Idle Control System", "المحرك", "متوسط"], ["P0507", "سرعة الهادئة أعلى من المتوقع", "Idle Control System RPM Higher Than Expected", "المحرك", "متوسط"], ["P0524", "ضغط زيت المحرك منخفض", "Engine Oil Pressure Too Low", "التزييت", "عالي"], ["P0562", "جهد النظام الكهربائي منخفض", "System Voltage Low", "الكهرباء", "متوسط"], ["P0563", "جهد النظام الكهربائي مرتفع", "System Voltage High", "الكهرباء", "متوسط"], ["P0601", "خطأ في ذاكرة وحدة التحكم ECM", "Internal Control Module Memory Check Sum Error", "الكهرباء", "عالي"], ["P0715", "دائرة حساس سرعة مدخل الفتيس", "Input/Turbine Speed Sensor A Circuit", "ناقل الحركة", "متوسط"], ["P0720", "دائرة حساس سرعة مخرج الفتيس", "Output Speed Sensor Circuit", "ناقل الحركة", "متوسط"], ["P0730", "نسبة تروس غير صحيحة", "Incorrect Gear Ratio", "ناقل الحركة", "عالي"], ["P0741", "أداء قفل عزم المحول TCC", "Torque Converter Clutch Circuit Performance or Stuck Off", "ناقل الحركة", "متوسط"], ["U0100", "فقد الاتصال مع وحدة التحكم في المحرك", "Lost Communication With ECM/PCM A", "الاتصالات", "عالي"], ["U0121", "فقد الاتصال مع وحدة ABS", "Lost Communication With Anti-Lock Brake System (ABS) Control Module", "الاتصالات", "عالي"]];
const DTC_MANUAL = "إدخال يدوي من لوحة الإدارة";
const DTC_SOURCE = "SAE J2012 / ISO 15031-6 (الأكواد العامة)";
let _dtcSeeded = false;
function dtcKind(c) {
  c = String(c || "").toUpperCase();
  const t = c[0], d = c[1], n = parseInt(c.slice(2, 3), 16);
  if (!/^[PBCU][0-3][0-9A-F]{3}$/.test(c)) return "";
  if (d === "0") return "generic";
  if (d === "2" && t === "P") return "generic";
  if (d === "3" && t === "P" && n >= 4) return "generic";
  return "manufacturer";
}
async function ensureDtcSeed(DB) {
  if (_dtcSeeded) return;
  try {
    let src = await DB.prepare("SELECT id FROM data_sources WHERE name=? LIMIT 1").bind(DTC_SOURCE).first();
    if (!src) {
      await DB.prepare("INSERT INTO data_sources(name,publisher,url,license,notes) VALUES (?,?,?,?,?)").bind(DTC_SOURCE, "SAE International / ISO", "", "", "أسماء الأكواد العامة القياسية. الأسباب الفعلية تختلف حسب السيارة.").run();
      src = await DB.prepare("SELECT id FROM data_sources WHERE name=? LIMIT 1").bind(DTC_SOURCE).first();
    }
    const stmts = DTC_SEED.map(r => DB.prepare("INSERT INTO dtc_codes(code,make,model,system,title,symptoms,severity,source_id) SELECT ?,'','',?,?,'',?,? WHERE NOT EXISTS (SELECT 1 FROM dtc_codes WHERE code=? AND make='')").bind(r[0], r[3], r[1] + " — " + r[2], r[4], src.id, r[0]));
    await DB.batch(stmts);
    _dtcSeeded = true;
  } catch (e) { console.log("dtc seed", String(e)); }
}
const ICON192 = "iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAPgUlEQVR4AeydCVQT1xrHk5CwiCIgIuICLtWK+nCvG9WW2spBpVarVVFat2qpCir63ECoCq5QLRbE2iJH+2iftLZ1t7VKVaxVUUR89YioKMiOyBog71I8LcTJZOZmMpk783FCMnO/5d77/34nsyUThbW/DzxAAWwFFDL4AwUMUAAAMkA8CJXJACCgwCAFACCD5INgAAgYMEgBAMgg+SAYGyCQDhRoUAAAalAB/rEVAICwpYPABgUAoAYV4B9bAQAIWzoIbFAAAGpQAf6xFQCAsKWDwAYF+AeooVf4F40CAJBoSmmaiQBAptFdNL0CQKIppWkmAgCZRnfR9AoAiaaUppkIAGQa3UXTK0EAiUZzUU0EABJVOfmfDADEv+ai6hEAElU5+Z8MAMS/5qLqEQASVTn5nwwAxL/moupRCgCJqmBCmwwAJLSKEDYeAIiwggltuACQ0CpC2HgAIMIKJrThAkBCqwhh4wGACCuY0IYLANFUBEz6FQCA9GsEHjQKAEA04oBJvwIAkH6NwINGAQCIRhww6VcAANKvEXjQKAAA0YgDJv0KAED6NWLvIaEIAIhdsS1U8oFdzb0HWM0cZY0eaAGtokZ2WUTkDQAxLKbmjb6WUX72Z4Kd9sxvGzbFPsDLFj3QAlpFjZF+9siBYS4xuQFA+qvp7qJK+Nhx84w2Hr2sLFQUiqHGV3tZIYcvFjggZ/0ZReRBIYeIZsfBVLz6WcXMa+vW0ZxJrn6uFsgZbdeYOIvDBwDSWUeFXLbIy2bDe/bmSrlOpxcMyBlt1/zfaiWTaV4wirABANJZVO+BLd4fhTjQ6UBjmP2azcQh1jQOojEBQNSl7OtivmZia2obs9bVE+1XjRvxkqMzM/dGL/KeASCKmpkpZKGTbVXohcLItEkh10zzqLgWHH15za7JA0cyDSPNDwCiqBg6IHdpq6IwsGxSa/Ke1d7o1b7TVx8sv7E+xm/4GKXCjGUOobsDQBQVGj+Qs92XEnVyYwddHZyip/unh8UuHD3OQskBnY1pTf4MAGmXoKUlOtdsod2Ku15Rd0cjq/07uoOtw9bJc6+s/czNufPfjUQvAEDa5XO2U6JDce1W3HVET019rla0q0O7c0Hb0BZNq53EVQBIu2rOdhzvpqjrC7X7kMksVeZoi7bPbylaeNFKUAsApF0sZ3uuAdJQANTY65TBr/66fEtrK8N3uRrzmeAZANIW3dyMxXln7WCqdY3mn32gF+19Orge9g8hd7caANKuacGzeu0mw9bNFDb0CQa59vjP/FUKOZG1IHLQ9PUw0FpYVmdgBq1wpVwPQMh/jNuAPTMXowXiHgCQdsn+zFHX1HJ4HVRhqeio3QfV+ntDRq8bN53KIug2AEi7PIVl9Vcyq7VbcdetzXqaMXgHaky/cuyUV7r0bFwm5RkAoqjUf1PKKVqxmmxVHqzitk+Zz8rf5M4AEEUJfr1VdeUeB29CVmbdWirdKTrQ3dSvU7dJA/i88qp7KMwsABC1TpuSiitrDDock8tUThY4+zRhPrMIuuYKAFEDlJVftyGphNrGrNXJcoa5womZbzMvlzaOC0d7N2sS8AoApLM4x1MrD/72TKeZ1mBvPsZGOZjWhc748esT6MxCsgFAdNXY/lNp8DdFrI7qa+tluXkjbc3G0eXVZ0MX7fs4u+jzEoQdANJThiNXK+fE5N/KrtHj95c5NavaLzrPe0fisPDAzPycv9own7z6DsGM5DcMANKv961s9czP8lYeKDyXUVmtptizRo3JGZXIYU5Mwe1HapTxdu7DkZuXnc64hpbxHl59BuEF8hwFADEUXH46rSowvui1sNz5e/LRdi3qWAl6oAW0ihoD4ouQQ9NcT6sqJn++4dK9200bmS8Pdu3RxhrzOyHMezHA83koAPRcCIYv1WrNlcwatF1LOFuOHmgBraJGyvDa+rpJuz/JLS2mtNI3yuVyIrZiABB9HQ21llSWbzz6NV4W945d8AL5jAKAjK72l+dPZhcXYHRj31L/ZXyMtNyGAEDc6kmd7XDqRWoDbSvsA9HKIyXj0bTfMabbxhregTBkE2NI+uP7GNOyh6MwDNVEGfKsugpjXiIFCEMJyYe0srDC0KBOQ3HSEiOPUUNgJ9qo8j5P3qeD6/MlNi/3C56wcTeNLwDEh+6TsO7OkVUIAPFRHaH30dHOwfeV1zFGCQBhiCa2EHRFYq9foNLMDGNiWbAJw1BNZCEbfPxGdu+NNyl4B8LTTTxRE9yHLnnjbbz5VKvVKZkZeLF8RvG4E83ntATQ13uDR331wTLsgRy6+ltZVSV2OG+BAJBRpI6augDt+pgr8e9Etu/8CaOMjOukABDHiro5d/5j7a65HmMNyXs3PyclE/OTaIb0ixELAGGIRh2ikCuWvzX5/ModLzt1ovZg3Lo3+RhjXxM7AkDcFKBfp26XVketH++rMlMamLG2ru5AyhkDk/AWDgAZKnUb61YxvouSV2zr1Z6b+2ZuOfFtUUWZocPiKx4AwlfaQqlaOuadtNBY36Ge6IQhfqImkdcfZoYfS2zSIPRFEgASpIbThoy+HvJ5mM8sG8sWXA2wvLpq+t4IjUbDVUIe8gBArEVGZ5Z/X/1p3KwAdJGLdTBtwNJv9twvzKN1EZwRAGJRkt7OLof9Q44HbHRz5v57x8dv/nHg0i8sRiMMVwCIUR26Ojjtnx2UsirKs1d/RgEsnZ48LZ4bH8kySBDuAJCeMrSzsftsuv+14N3vDBjB1Z6yVpeInrFRa0oqObstmozHPwBIp9h2LVpunPh+emjs+8PHmCmMJVRmfo7HluV38h7rHIewDcbSRdiz1jO6VpZWa7ynpYftWeL5tlF/iuBG9r1RW4Mel+i8lb2egQrALGqA2OtrpTJf9uak9NA9q7ymcnh8TjmQ5Ds3PbevLK7AvIcVZU7+GwGg55qbK5WLXp+QHhYXOmEmD9+nSbp6fvyukEp1zfPuiX0BgGRKhdk8Dy/0rhP+zmzHVq2NXcrqWvXqpC9n7dtaW8/xLfGNPXLK/FIHCB1bXQuOjpz6YfvW9pQCcdt4O/fh8PDAnb8c5jatCbNJF6D+nbudC9q2f3ZQFwece6myrRm6QIG4GRYe+L8n2WxjhewvRYA62zsmzFmRvGL7AJfu/NTm5qOs0dtWoC2Xuo7up5/4GQy3vUgLIHR8jnZ0UoN3T+w/nFsddWVDB1mBibHDIgKv3L+jy4fodgkB5DvUM219LDrUQgdcemrGhRltsxIu/uweujAu+Rha5iKlEHNIAqCXHJ1PL42I8V3kwNc9vy7ezRgesXThgV1F5cR8NAwPT5EDhN5sQsbPuLR659CuL+MJxDbqVs6DSZ9/MiZyVdqje2xjSfQXM0Cv9uh7bd3uoLfeRRjxUJuc0iL/g9GvbFpyIv0KD90JpAtxAmShVO2a9tHRxZ+4tHHkQei8slJ0hNV3/YL4C6dEvLtDqaQIAerTwfXiqqgPRrxJOWFuGwuePV37fXzv4HnoHE8V+dclMMQRG0DoIAudHuzRrgOGFqxCCsvLQn5I6LVubtTp70RwSYvV3Js6iwcgtNlK/HA1Os1j7D2e0spyhI7bunnbTx7SRqeptNJYFglAdi1angoM9zbyL9w8raqIOJb48rq5CJ3yGpz7ZooPKjEA1Mmu7dmgrUa9LoFwQdD0Dp6/4cjXZSTcNIM3UokHCB1nnVm+uWvb9kaSDG2k0A4y2mChzRa6LmGkXshNSzZA7WzsTgRscjLOJzGqa9UxZ48gdNAhOtplJrfGRh05wQCh/Z4TARs5/3Yfkhudy/nmj3P/Wr9w+bdx+c9KUQs8dClAKkAKueLQwnXdHZ11TQy7/XLWn+gy1uyvdjwqwfmJHex+CQ0kFaAtk+cM6dKTW9Hv5udMj4t4bdsKE1zG4nYmPGYjEqB3B3ksGOXNoUoVNdWhPx4YtGHRD9dTOEwrhVTkAeTm3DlmxmIOa3M07XL/MP+tJ74V38cFOVRJVyryAEqYvcJChX/zyqZCZBcX+ESvnxK7EXZ3msrCapkwgOZ5ePV06shqhrqck67+1j/so58zUnU5QDsTBUgCqLWVdch4XyazovdBp5XnJ3w6a982dJKQ3hOsehUgCaDFnj62Laz1ToneISPnwdBNAQcvEXMXS/rpmNxKDECWKnO0/TJQr+9TLwzeuPheQa6BeQQUbuqhEAOQ37A3DPzKeuLlszO/2GpqwcXWPxkAyeXyxZ5vG6J9XPKxOfGR6BqFIUkg9kUFyADIo3tvdNX9xdEzbIk+82NgYixDZ3BjpQAZAI3tO5jVrJo6/3Tj0spDXzRtgWUOFSADIB/3YXhzzi8rXZCwEy8WopgoQABAjq1ssbdfc/dHEnrzSibFE4KPQgiDoB+De6eu9A66rMl3bsKJZl3iyDgyiBmgmLNHOFIJ0uhUgASAOuK8A+U9LYHPZugsO3cGAgDC2wE6kvY7nPXhjhOdmQgACO92u+mP7+ucNBi4U4AEgKxwLqACQNxBQpeJAIAcrFvRzUCH7Ua2JG7Po2P2/DUTABDGF2uePC0uJfO3S/irPHZPzQMJAAjjvST1YWbzacKasRQgAKDr7GlIfXjXWIJB3uYKEADQlxdOVqvVzYdNt1ZTq46/cJrOA2zcKUAAQPcL88KPJzKfcthPBx8UEfbLo8xnJzRPAgBCkkWeSrrF7LxORs6DnT+L55co0NwF/iADoLr6+hl7N+s9tXPzUdbU2E31mnqBiy6m4ZEBEFL8Tt7jERFLd5xKouQDEbb95KGRm5dlwgfmkVg8PlgAxOOoqLuqra8LPrx/WHjg2u/j0aUudH7ocUnhj9dT0OrQ8CUhPyQgB+pIaDWaAiQB1CgC2pBFnf4Obaq6/Nuvx9o50+Ii0GpGzsNGKzzzrAB5APEsEHRHrwAARK8PWPUoAADpEQjM9AoAQPT6gFWPAgCQHoHATK8AHwDRjwCsRCsAABFdPtMPHgAyfQ2IHgEARHT5TD94AMj0NSB6BAAQ0eUz/eABINPXgOgRCBogopWVyOABIIkU2ljTBICMpaxE8gJAEim0saYJABlLWYnkBYAkUmhjTRMAMpayEskrToAkUjwhTBMAEkIVCB4DAERw8YQwdABICFUgeAwAEMHFE8LQASAhVIHgMQBABBdPCEMHgJpVAVbYKgAAsVUM/JspAAA1kwNW2CoAALFVDPybKQAANZMDVtgqAACxVQz8mykAADWTA1bYKgAAsVWM2l+yrQCQZEvPzcQBIG50lGwWAEiypedm4gAQNzpKNgsAJNnSczNxAIgbHSWbBQAycelJ7/7/AAAA///7BoM1AAAABklEQVQDAKsCUn2JtRNTAAAAAElFTkSuQmCC", ICON512 = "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";
const b64bytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
const MANIFEST = JSON.stringify({ name: "سكة — صيانة وتشخيص السيارات", short_name: "سكة", start_url: "/", id: "/", scope: "/", categories: ["automotive", "utilities"], shortcuts: [{ name: "اطلب خدمة", url: "/request" }, { name: "أكواد الأعطال", url: "/dtc" }, { name: "الميكانيكي الذكي", url: "/ai" }, { name: "جراجي", url: "/garage" }], display: "standalone", dir: "rtl", lang: "ar", background_color: "#0b1612", theme_color: "#0b6b4f", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" }] });
const LOGO_SVG = '<svg class="logo" viewBox="0 0 48 48" width="38" height="38" role="img" aria-label="سكة"><rect width="48" height="48" rx="12" fill="#0b6b4f"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#0b6b4f" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1 4.5"/><circle cx="27" cy="11" r="4.5" fill="#d8f36a"/></svg>';

const HTML = String.raw`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<script>try{var __t=localStorage.getItem("sekka-theme")||(matchMedia("(prefers-color-scheme:dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",__t)}catch(e){}</script><meta name="theme-color" content="#0b6b4f"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png">
<meta name="description" content="سكة — اطلب صيانة سيارتك، ابحث عن بيانات سيارتك، واسأل الميكانيكي الذكي.">
<title>سكة | طريقك للصيانة الصح</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light;--bg:#f4f7f5;--card:#fff;--ink:#142820;--muted:#52645b;--line:#dce6e0;--green:#087451;--green2:#075b40;--lime:#d8f36a;--soft:#eaf4ee;--shadow:0 12px 34px #183d2b0d}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.75 "IBM Plex Sans Arabic",Tahoma,sans-serif}
button,input,select,textarea{font:inherit}button,a{-webkit-tap-highlight-color:transparent}a{color:inherit}.shell{width:min(1120px,calc(100% - 32px));margin:auto}
header{position:sticky;top:0;z-index:10;background:#f4f7f5ed;backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.head{min-height:72px;display:flex;align-items:center;justify-content:space-between;gap:18px}.brand{display:flex;align-items:center;gap:10px;font:900 25px Cairo,sans-serif;text-decoration:none}.brandmark{width:38px;height:38px;border-radius:13px;background:var(--lime);display:grid;place-items:center;color:#173323;font-size:23px}
.grid4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}.chip{font:inherit;font-size:14px;font-weight:600;padding:8px 14px;border-radius:30px;border:1px solid var(--line);background:var(--card);color:var(--muted);cursor:pointer}.chip.on{background:var(--green);color:#fff;border-color:var(--green)}.logo{display:block;flex:none;border-radius:12px}.heroart{display:block;width:100%;max-width:340px;margin:16px auto 8px}.perks{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:6px 0 30px}.perk{display:flex;gap:11px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:13px 14px}.perk svg{flex:none;width:30px;height:30px;stroke:var(--green)}.perk b{font-size:14px}.perk small{display:block;color:var(--muted);font-size:12px}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.step{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:18px}.step i{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--green);color:#fff;font:800 17px Cairo;font-style:normal;margin-bottom:10px}.step b{display:block;font:700 17px Cairo}.step p{margin:4px 0 0;color:var(--muted);font-size:14px}.brandline{display:flex;align-items:center;gap:10px;font:800 22px system-ui,sans-serif}.brandline a{display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit}@media(max-width:900px){.perks{grid-template-columns:1fr 1fr}}@media(max-width:620px){.perks,.steps{grid-template-columns:1fr}}.page-inner{padding-top:26px}a.service{display:block;text-decoration:none;color:inherit}a.service .go{display:block;margin-top:8px;color:var(--green);font-weight:700;font-size:14px}#partnerList .btn{margin:10px 6px 0 0;padding:8px 14px;display:inline-block;text-decoration:none}button.svc{width:100%;border:1px solid transparent;font:inherit;color:inherit;text-align:right;cursor:pointer}button.svc:hover{border-color:var(--green)}button.svc .go{display:block;margin-top:8px;color:var(--green);font-weight:700;font-size:14px}nav a.cta{background:var(--green);color:#fff}nav a.cta:hover{background:var(--green);color:#fff}@media(max-width:900px){.grid4{grid-template-columns:1fr 1fr}}@media(max-width:520px){.grid4{grid-template-columns:1fr}}
nav{display:flex;gap:7px;overflow:auto;scrollbar-width:none;padding:8px 0}nav a{white-space:nowrap;text-decoration:none;color:var(--muted);padding:7px 12px;border-radius:30px;font-size:14px;font-weight:600}nav a:hover,nav a.active{background:var(--soft);color:var(--green)}
.hero{padding:54px 0 34px;display:grid;grid-template-columns:1.08fr .92fr;gap:32px;align-items:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;background:var(--soft);color:var(--green);border-radius:30px;padding:6px 13px;font-size:13px;font-weight:700}
h1,h2,h3{font-family:Cairo,Tahoma,sans-serif;line-height:1.4}h1{font-size:clamp(34px,5vw,58px);margin:16px 0 12px;font-weight:900;letter-spacing:-1px}h1 span{color:var(--green)}.lead{font-size:18px;color:var(--muted);max-width:570px;margin:0}
.hero-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:24px}.btn{border:0;border-radius:13px;background:var(--green);color:#fff;padding:12px 18px;font-weight:700;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;cursor:pointer;transition:.18s}.btn:hover{background:var(--green2);transform:translateY(-1px)}.btn.secondary{background:#fff;color:var(--ink);border:1px solid var(--line)}.btn:disabled{opacity:.55;cursor:wait;transform:none}
.hero-card{background:var(--green);color:#fff;border-radius:26px;padding:26px;box-shadow:var(--shadow);position:relative;overflow:hidden}.hero-card:after{content:"";position:absolute;width:210px;height:210px;border:34px solid #ffffff13;border-radius:50%;left:-70px;bottom:-120px}.hero-card h2{font-size:24px;margin:0 0 8px}.hero-card p{color:#d8e9e0;margin:0 0 18px}.statgrid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.stat{background:#ffffff14;border:1px solid #ffffff20;border-radius:15px;padding:13px}.stat b{display:block;font:800 23px Cairo}.stat small{color:#fff}
section{padding:28px 0;scroll-margin-top:105px}.section-title{display:flex;justify-content:space-between;align-items:end;gap:15px;margin-bottom:16px}.section-title h2{font-size:27px;margin:0}.section-title p{margin:0;color:var(--muted);font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:21px;box-shadow:var(--shadow)}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:13px}
label{display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:700;color:var(--ink)}input,select,textarea{width:100%;border:1px solid var(--line);border-radius:12px;padding:11px 12px;background:#fbfdfb;color:var(--ink);outline:none;min-height:46px}textarea{resize:vertical}input:focus,select:focus,textarea:focus{border-color:var(--green);box-shadow:0 0 0 3px #08745118}
form{display:grid;gap:13px}.form-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.hint,.status{font-size:13px;color:var(--muted)}.status{min-height:22px}.status.error{color:#b42318}.status.ok{color:var(--green)}
.pill{display:inline-block;background:var(--soft);color:var(--green);border-radius:30px;padding:4px 10px;font-size:12px;font-weight:700}
.chips,.chat-quick{display:flex;flex-wrap:wrap;gap:8px}.chip{border:1px solid var(--line,#cfd8d3);background:#fff;color:inherit;border-radius:999px;padding:6px 12px;font:inherit;font-size:.9rem;cursor:pointer}.chip:hover{border-color:#0b7a45}.chat-log{display:flex;flex-direction:column;gap:10px;max-height:56vh;min-height:180px;overflow-y:auto;padding:12px 4px;margin:10px 0}.msg{max-width:88%;padding:10px 14px;border-radius:16px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}.msg.bot{align-self:flex-start;background:#eef4f0;color:#13261c;border-end-start-radius:4px}.msg.me{align-self:flex-end;background:#0b7a45;color:#fff;border-end-end-radius:4px}.msg.typing{opacity:.7}.msg a{color:inherit;text-decoration:underline;margin-inline-end:10px}.chat-form{display:flex;gap:8px;align-items:flex-end;margin-top:12px}.chat-form textarea{flex:1;min-width:0}.btn.secondary{background:transparent;color:inherit;border:1px solid #cfd8d3}.vehicle-fields{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.vehicle-fields .wide{grid-column:1/-1}.results{display:grid;gap:8px;margin-top:12px}.result{padding:12px;border:1px solid var(--line);border-radius:12px;background:#fbfdfb}
.service{padding:17px;border-radius:16px;background:var(--soft);min-height:120px}.service b{display:block;font:700 17px Cairo;margin:7px 0 3px}.service p{font-size:13px;color:var(--muted);margin:0}
.notice{background:#fff8df;border:1px solid #f0df9d;padding:13px 16px;border-radius:14px;color:#59491c}
footer{margin-top:36px;background:#142820;color:#dce9e2;padding:30px 0}.foot{display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}.foot p{margin:4px 0;color:#b7c9bf;font-size:13px}
.fab{position:fixed;bottom:18px;left:18px;z-index:9;border-radius:99px;background:#0b7a45;color:#fff;padding:12px 17px;text-decoration:none;font-weight:800;box-shadow:0 8px 24px #0003}
[hidden]{display:none!important}
@media(max-width:760px){.hero{grid-template-columns:1fr;padding-top:34px}.hero-card{order:-1}.grid2,.grid3{grid-template-columns:1fr}.head{align-items:flex-start;flex-direction:column;gap:0;padding-top:8px}.head nav{width:100%}.section-title{align-items:flex-start;flex-direction:column}.vehicle-fields{grid-template-columns:1fr}.vehicle-fields .wide{grid-column:auto}.shell{width:min(100% - 24px,1120px)}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto;transition:none!important}}
.gtools{display:grid;gap:10px;margin-top:12px}.grow{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:#fbfdfb}.grow span{min-width:0;overflow-wrap:anywhere}.grow button{background:none;border:0;color:var(--muted);cursor:pointer}.btnrow{display:flex;gap:8px;flex-wrap:wrap}details.result summary{cursor:pointer}

body{background:radial-gradient(900px 420px at 85% -80px,#d8f36a33,transparent 70%),radial-gradient(700px 380px at 5% 0,#08745118,transparent 70%),var(--bg)}
header{box-shadow:0 6px 24px #183d2b0f}
nav a.cta{background:var(--green);color:#fff}nav a.cta:hover{background:var(--green2);color:#fff}
.hero-card{background-color:#087451;background-image:linear-gradient(150deg,#0a8a5d,#064a35);box-shadow:0 24px 50px #08745138}
.btn{box-shadow:0 8px 20px #08745130}.btn.secondary{box-shadow:none}
.card,.perk,.service{transition:transform .2s,box-shadow .2s,border-color .2s}.card:hover{box-shadow:0 18px 44px #183d2b17}.perk:hover,.service:hover{transform:translateY(-3px);border-color:#9fc9b4}
.section-title h2{position:relative;padding-inline-start:14px}.section-title h2:before{content:"";position:absolute;inset-inline-start:0;top:.3em;bottom:.3em;width:5px;border-radius:4px;background:linear-gradient(var(--green),var(--lime))}
footer{background-color:#142820;background-image:linear-gradient(160deg,#142820,#0c1a14);margin-top:48px;padding:38px 0}
.social{display:inline-flex;align-items:center;gap:8px;background:#ffffff14;border:1px solid #ffffff26;border-radius:30px;padding:8px 14px;color:#fff;text-decoration:none;font-weight:700;font-size:14px;margin:6px 0}.social:hover{background:#ffffff26}
.fab{display:flex;align-items:center;gap:8px}
.statstrip{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:4px 0 8px}.sbox{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;text-align:center;box-shadow:var(--shadow)}.sbox b{display:block;font:900 30px Cairo;color:var(--green)}.sbox span{font-size:13px;color:var(--muted)}
.themebtn{border:1px solid var(--line);background:var(--card);color:var(--ink);width:38px;height:38px;border-radius:50%;cursor:pointer;flex:none;font-size:17px;line-height:1}
.dtcrow{border:1px solid var(--line);border-radius:14px;padding:13px;background:var(--card);display:grid;gap:7px}.dtcrow .top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.dtcode{font:800 20px Cairo;letter-spacing:1px;direction:ltr}.tag{font-size:12px;font-weight:700;border-radius:30px;padding:3px 10px;background:var(--soft);color:var(--green)}.tag.high{background:#fde7e4;color:#9b1c10}.tag.mid{background:#fff3cf;color:#6b4e00}.tag.warn{background:#e8eefc;color:#1d3f8f}
.flow-head{display:grid;gap:10px;margin-bottom:18px;padding:14px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(135deg,var(--soft),var(--card))}.flow-meta{display:flex;justify-content:space-between;gap:10px;align-items:center}.flow-meta span{font-size:12px;color:var(--muted);font-weight:700}.flow-track{height:7px;background:var(--line);border-radius:20px;overflow:hidden}.flow-track i{display:block;height:100%;background:linear-gradient(90deg,var(--green),var(--lime));border-radius:20px;transition:width .25s}.flow-actions{display:flex;gap:8px;flex-wrap:wrap}.flow-actions .btn{padding:6px 12px;font-size:12px}.flowq{font:700 19px Cairo;margin:0 0 12px}.flowopts{display:grid;gap:8px}.flowopts button{text-align:start;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:12px;padding:12px 14px;cursor:pointer;font:inherit}.flowopts button:hover{border-color:var(--green);background:var(--soft)}.flowres ul{margin:8px 0;padding-inline-start:22px}.flowres li{margin:4px 0}
#printArea{display:none}
@media print{body>*{display:none!important}body{background:#fff!important}body.printing #printWrap{display:block!important}#printWrap{color:#000;font:14px/1.7 Tahoma,sans-serif;direction:rtl;padding:10px}#printWrap h1{font-size:22px}#printWrap .pi{border:1px solid #999;border-radius:8px;padding:10px;margin:10px 0;page-break-inside:avoid}}
:root[data-theme=dark]{color-scheme:dark;--bg:#0b1612;--card:#12231c;--ink:#e8f2ec;--muted:#9fb5a9;--line:#244035;--soft:#173226;--shadow:0 14px 36px #0007;--green:#2fc88b;--green2:#25a974}
:root[data-theme=dark] body{background:radial-gradient(900px 420px at 85% -80px,#2fc88b22,transparent 70%),var(--bg)}
:root[data-theme=dark] header{background:#0b1612ee}
:root[data-theme=dark] input,:root[data-theme=dark] select,:root[data-theme=dark] textarea{background:#0e1c16;color:var(--ink)}
:root[data-theme=dark] .btn,:root[data-theme=dark] nav a.cta,:root[data-theme=dark] .chip.on{color:#04150e}
:root[data-theme=dark] .btn.secondary{background:var(--card);color:var(--ink)}
:root[data-theme=dark] .chip{background:var(--card);color:var(--ink)}
:root[data-theme=dark] .msg.bot{background:var(--soft);color:var(--ink)}
:root[data-theme=dark] .grow{background:var(--card)}
:root[data-theme=dark] .hero h1 span,:root[data-theme=dark] .sbox b{color:var(--green)}
:root[data-theme=dark] .tag.high{background:#4a1a15;color:#ffb4a8}:root[data-theme=dark] .tag.mid{background:#4a3a0a;color:#ffd978}:root[data-theme=dark] .tag.warn{background:#1a2a55;color:#b9ccff}
:root[data-theme=dark] .notice{background:#3a3010;color:#f1e2a5;border-color:#5b4b18}
.skel{background:linear-gradient(90deg,var(--soft),var(--card),var(--soft));background-size:200% 100%;animation:sk 1.2s infinite linear}@keyframes sk{to{background-position:-200% 0}}
@media(max-width:760px){.statstrip{grid-template-columns:1fr 1fr}}@media(min-width:761px){nav{gap:3px}nav a{padding:7px 8px;font-size:13.5px}}
@media(prefers-reduced-motion:no-preference){.hero>div,.hero-card{animation:rise .7s both}.hero-card{animation-delay:.12s}@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}}

/* Larger, clearer navigation search control on touch screens. */
nav a.search-nav{width:auto;min-width:66px;height:42px;padding:0 12px;display:inline-flex!important;align-items:center;justify-content:center;gap:6px;border:1px solid var(--line);border-radius:22px;background:var(--card);font-size:14px;font-weight:800;color:var(--green)}
nav a.search-nav:first-letter{font-size:22px}
nav a.search-nav span{font-size:13px}
#langBtn{min-width:48px;height:42px;font-size:14px!important;padding:0 12px!important;cursor:pointer;touch-action:manipulation}
@media(max-width:700px){nav{gap:8px;padding:9px 0}nav a.search-nav{min-width:76px;height:46px;padding:0 14px;font-size:15px}nav a.search-nav span{font-size:14px}#langBtn{min-width:54px;height:46px;font-size:15px!important}}

/* Keep the global utility controls beside the SEKKA brand in the sticky header. */
.head{justify-content:flex-start;gap:14px}
.head-tools{display:flex;align-items:center;gap:7px;flex:0 0 auto}
.head-tool{height:42px;min-width:44px;padding:0 11px;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid var(--line);border-radius:22px;background:var(--card);color:var(--green);font-size:15px;font-weight:850;text-decoration:none;cursor:pointer;touch-action:manipulation}
.head-tool.search-nav{min-width:70px;font-size:23px}
.head-tool.search-nav span{font-size:13px}
.head-tool:focus-visible{outline:3px solid var(--green);outline-offset:2px}
.head>nav{margin-inline-start:auto;min-width:0}
@media(max-width:900px){.head{flex-wrap:wrap;gap:8px;padding:8px 0}.head-tools{order:2}.head>nav{order:3;width:100%;overflow-x:auto;white-space:nowrap;justify-content:flex-start;padding:4px 0 8px;scrollbar-width:thin}.head-tool{height:40px;min-width:42px}}
@media(max-width:480px){.head{min-height:unset}.brand{font-size:22px}.head-tools{margin-inline-start:auto;gap:5px}.head-tool{height:39px;min-width:40px;padding:0 9px}.head-tool.search-nav{min-width:58px}.head-tool.search-nav span{font-size:12px}}


/* SEKKA Premium UI system — structural layout, hierarchy, interaction and responsive behavior */
:root{
  --bg:#f3f6f8;--card:#ffffff;--ink:#142638;--muted:#617386;--line:#dce5ec;
  --green:#087b62;--green2:#05634f;--lime:#c9ee72;--soft:#e8f4ef;
  --shadow:0 12px 34px rgba(17,42,62,.07);
  --premium-navy:#102538;--premium-blue:#1b4965;
}
html{scroll-padding-top:120px}
body{
  color:var(--ink);
  background:
    radial-gradient(ellipse at 88% -12%,rgba(32,129,111,.12),transparent 36rem),
    radial-gradient(ellipse at 0% 25%,rgba(201,238,114,.12),transparent 30rem),
    var(--bg);
  letter-spacing:.005em;
}
.shell{width:min(1280px,calc(100% - 48px))}
header{
  background:rgba(249,252,253,.92);
  border-bottom:1px solid rgba(191,207,218,.72);
  box-shadow:0 8px 28px rgba(16,37,56,.055);
}
.head{min-height:76px;gap:18px}
.brand{font-size:27px;letter-spacing:-.6px;white-space:nowrap}
.brandmark{box-shadow:0 5px 14px rgba(8,123,98,.2)}
.head-tools{gap:8px}
.head-tool{
  min-height:44px;border-radius:13px;padding-inline:13px;
  background:#fff;color:#126b58;border-color:#d8e4e8;
  box-shadow:0 3px 10px rgba(16,37,56,.045);
  transition:transform .18s,border-color .18s,box-shadow .18s;
}
.head-tool:hover{transform:translateY(-2px);border-color:#8bbdaf;box-shadow:0 8px 18px rgba(16,37,56,.09)}
.head-tool.search-nav{min-width:84px;font-size:22px;border-radius:13px}
.head>nav{gap:4px}
nav a{padding:9px 12px;border-radius:11px;font-size:13.5px;transition:background .18s,color .18s}
nav a:hover,nav a.active{background:#e7f2ee;color:#07664f}
nav a.cta{border-radius:11px;padding-inline:16px;box-shadow:0 6px 15px rgba(8,123,98,.18)}
.hero{
  min-height:440px;padding:58px 0 42px;gap:clamp(28px,5vw,72px);
  grid-template-columns:minmax(0,1.12fr) minmax(320px,.88fr);
}
.hero>div:first-child{max-width:690px}
.eyebrow{padding:7px 14px;border:1px solid rgba(8,123,98,.12);letter-spacing:.02em}
h1{font-size:clamp(38px,5.2vw,66px);line-height:1.18;letter-spacing:-1.5px;margin:20px 0 18px}
.lead{font-size:clamp(16px,1.5vw,19px);line-height:1.9;max-width:620px}
.hero-actions{gap:12px;margin-top:30px}
.btn{min-height:48px;padding:12px 20px;border-radius:13px;box-shadow:0 8px 20px rgba(8,123,98,.18)}
.btn.secondary{background:rgba(255,255,255,.85);border-color:#d7e3e9}
.hero-card{
  min-height:290px;padding:30px;border:1px solid rgba(255,255,255,.2);
  border-radius:26px;background:linear-gradient(145deg,#123c50 0%,#087b62 72%,#0b9470 100%);
  box-shadow:0 24px 60px rgba(12,67,76,.2);
}
.hero-card h2{font-size:clamp(22px,2.2vw,30px);line-height:1.35}
.hero-card p{line-height:1.8;color:#e0f0e9}
.statgrid{gap:12px}
.stat{padding:16px;border-radius:16px;background:rgba(255,255,255,.1);backdrop-filter:blur(8px)}
.stat b{font-size:26px}
section{padding:38px 0;scroll-margin-top:125px}
.section-title{margin-bottom:22px}
.section-title h2{font-size:clamp(23px,2.4vw,31px);letter-spacing:-.3px}
.section-title p{line-height:1.7}
.statstrip{gap:14px;margin:12px 0 18px}
.sbox{
  min-height:112px;padding:18px;border-radius:18px;text-align:start;
  display:flex;flex-direction:column;justify-content:center;gap:4px;
  border-color:#e0e8ed;box-shadow:0 8px 24px rgba(16,37,56,.045);
}
.sbox b{font-size:32px;line-height:1.2}
.sbox span{font-weight:600}
.card{
  padding:clamp(18px,2.2vw,26px);border-radius:20px;
  border-color:#e0e8ed;box-shadow:0 8px 26px rgba(16,37,56,.045);
}
.grid2,.grid3,.grid4{gap:16px}
.service{
  min-height:148px;padding:20px;border-radius:18px;
  background:linear-gradient(145deg,#f0f7f4,#e8f2ee);
  border:1px solid #deebe5;
}
.service b{font-size:18px;margin:10px 0 6px}
.service p{line-height:1.7}
.perk{min-height:76px;border-radius:16px;border-color:#e1e9ed;box-shadow:0 5px 18px rgba(16,37,56,.035)}
.step{border-radius:18px;padding:22px;border-color:#e0e8ed;box-shadow:0 6px 20px rgba(16,37,56,.035)}
.step i{width:38px;height:38px;box-shadow:0 5px 12px rgba(8,123,98,.18)}
input,select,textarea{
  min-height:48px;border-radius:12px;border-color:#d8e3e9;background:#fbfdfe;
  transition:border-color .16s,box-shadow .16s,background .16s;
}
input:focus,select:focus,textarea:focus{border-color:#16866d;box-shadow:0 0 0 4px rgba(8,123,98,.11);background:#fff}
label{gap:8px;font-size:13.5px}
.chat-log{max-height:60vh;padding:14px 8px;border:1px solid #e1e9ed;border-radius:16px;background:#f8fbfc}
.msg{padding:12px 16px;border-radius:16px}
.msg.bot{background:#eaf2ef}
.msg.me{background:#087b62}
.chat-form{gap:10px}
.dtcrow,.result{border-radius:15px;border-color:#e0e8ed;padding:15px}
.flow-head{padding:18px;border-radius:18px}
.flowopts button{min-height:48px;border-radius:13px;padding:13px 16px}
.notice{border-radius:14px;line-height:1.8}
footer{background:linear-gradient(145deg,#102538,#123d42);padding:44px 0}
.fab{border-radius:14px;padding:13px 18px;box-shadow:0 12px 28px rgba(8,45,43,.25)}
a:focus-visible,button:focus-visible{outline:3px solid #8acdb8;outline-offset:3px}
::selection{background:#c9ee72;color:#102538}
@media(min-width:1100px){
  .head{min-height:82px}
  .hero{padding-top:68px;padding-bottom:52px}
  .hero-card{padding:34px}
  .perks{gap:14px}
}
@media(max-width:900px){
  .shell{width:min(100% - 32px,1280px)}
  .head{align-items:center;flex-direction:row;flex-wrap:wrap;padding:10px 0;gap:10px}
  .head>nav{order:3;width:100%;margin-inline-start:0;padding:7px 0 5px}
  .head-tools{order:2;margin-inline-start:auto}
  .hero{grid-template-columns:1fr;gap:24px;padding:34px 0}
  .hero-card{order:0;min-height:unset}
  .hero>div:first-child{order:1}
}
@media(max-width:620px){
  .shell{width:calc(100% - 24px)}
  .head{gap:8px}
  .brand{font-size:22px;gap:8px}
  .brand .logo{width:34px;height:34px}
  .head-tools{gap:5px}
  .head-tool{height:40px;min-height:40px;min-width:40px;padding-inline:9px;font-size:13px}
  .head-tool.search-nav{min-width:65px;font-size:20px}
  .head-tool.search-nav span{font-size:12px}
  .head>nav{gap:5px}
  nav a{font-size:12.5px;padding:8px 10px}
  .hero{padding:24px 0 20px}
  h1{font-size:clamp(34px,10vw,46px);letter-spacing:-.8px}
  .lead{font-size:16px}
  .hero-card{padding:22px;border-radius:20px}
  .hero-card h2{font-size:22px}
  .stat{padding:12px}
  .stat b{font-size:22px}
  section{padding:28px 0}
  .section-title{gap:8px}
  .section-title h2{font-size:23px}
  .statstrip{gap:9px}
  .sbox{min-height:96px;padding:13px;border-radius:15px}
  .sbox b{font-size:26px}
  .sbox span{font-size:12px}
  .card{padding:16px;border-radius:17px}
  .grid2,.grid3,.grid4,.vehicle-fields{grid-template-columns:1fr}
  .vehicle-fields .wide{grid-column:auto}
  .chat-form{align-items:stretch}
  .chat-form .btn{min-width:76px;padding-inline:12px}
  .fab{bottom:12px;left:12px;padding:11px 14px;font-size:13px}
}
@media(prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;scroll-behavior:auto!important;transition-duration:.01ms!important}
}
:root[data-theme=dark]{
  --bg:#091923;--card:#102633;--ink:#e9f2f5;--muted:#a7bbc5;--line:#29414d;
  --green:#48c6a0;--green2:#27a982;--soft:#173a3b;
  --shadow:0 14px 36px rgba(0,0,0,.24);
}
:root[data-theme=dark] body{
  background:radial-gradient(ellipse at 88% -12%,rgba(39,169,130,.16),transparent 36rem),#091923;
}
:root[data-theme=dark] header{background:rgba(9,25,35,.94);border-color:#29414d}
:root[data-theme=dark] .head-tool,:root[data-theme=dark] .btn.secondary{background:#102633;color:#d9eee8;border-color:#294b54}
:root[data-theme=dark] nav a:hover,:root[data-theme=dark] nav a.active{background:#173a3b;color:#70dfbd}
:root[data-theme=dark] .service{background:linear-gradient(145deg,#132f36,#102633);border-color:#294b54}
:root[data-theme=dark] .perk,:root[data-theme=dark] .step,:root[data-theme=dark] .sbox,:root[data-theme=dark] .card{border-color:#29414d}
:root[data-theme=dark] input,:root[data-theme=dark] select,:root[data-theme=dark] textarea{background:#0b202b;border-color:#29414d;color:var(--ink)}
:root[data-theme=dark] input:focus,:root[data-theme=dark] select:focus,:root[data-theme=dark] textarea:focus{background:#102633}
:root[data-theme=dark] .chat-log{background:#0b202b;border-color:#29414d}
:root[data-theme=dark] .msg.bot{background:#173a3b;color:#e9f2f5}
:root[data-theme=dark] .flow-head{background:linear-gradient(135deg,#173a3b,#102633)}
:root[data-theme=dark] .dtcrow,:root[data-theme=dark] .result{background:#102633;border-color:#29414d}
:root[data-theme=dark] .notice{background:#3a3219;color:#f2df9c;border-color:#665426}

</style>
</head>
<body>
<header><div class="shell head"><a class="brand" href="/"><svg class="logo" viewBox="0 0 48 48" width="38" height="38" role="img" aria-label="سكة"><rect width="48" height="48" rx="12" fill="#0b6b4f"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#0b6b4f" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1 4.5"/><circle cx="27" cy="11" r="4.5" fill="#d8f36a"/></svg> سِكّة</a><div class="head-tools" aria-label="أدوات الموقع"><a class="head-tool search-nav" href="/search" aria-label="بحث" title="بحث">⌕<span>بحث</span></a><button type="button" class="head-tool" id="langBtn" aria-label="تغيير اللغة" title="العربية / English">English</button><button type="button" class="head-tool" id="themeBtn" aria-label="تبديل السطوع" title="تبديل الوضع الفاتح والداكن">◐</button></div>
<nav aria-label="التنقل"><a href="#home" class="active">الرئيسية</a><a href="#services">الخدمات</a><a href="#catalog">بيانات السيارات</a><a href="#ai">الميكانيكي الذكي</a><a href="#garage">جراجي</a><a href="#emergency">طوارئ</a><a href="#guide">دليل الأعطال</a><a href="#tools">حاسبات</a><a href="#request" class="cta">اطلب خدمة</a></nav></div></header>
<main class="shell">
<div class="hero" id="home"><div><span class="eyebrow">● مساعدك في طريق الصيانة</span><h1>عربيتك محتاجة صيانة؟<br><span>خليك في السكة الصح.</span></h1><p class="lead">حدد بيانات سيارتك، اعرف معلوماتها الأساسية، وابعت طلبك بسهولة. سكة بتسهّل التواصل بينك وبين الورشة.</p><div class="hero-actions"><a class="btn" href="/services">شوف الخدمات ←</a><a class="btn secondary" href="/catalog">ابحث عن سيارتك</a></div></div>
<aside class="hero-card"><span class="pill" style="background:#ffffff20;color:white">سكة لصيانة السيارات</span><svg class="heroart" viewBox="0 0 320 130" aria-hidden="true"><circle cx="262" cy="30" r="20" fill="#ffffff22"/><circle cx="262" cy="30" r="11" fill="#d8f36a"/><rect y="108" width="320" height="22" rx="4" fill="#06553c"/><path d="M0 119h320" stroke="#ffffff55" stroke-width="2" stroke-dasharray="16 14"/><path d="M26 98V82c0-9 6-13 15-15l38-6 21-21c4-4 8-5 14-5h86c7 0 12 2 17 7l22 20 42 6c10 2 15 8 15 18v12z" fill="#d8f36a"/><path d="M102 60l17-17h44v17zM173 43h25c3 0 5 1 7 3l16 14h-48z" fill="#0b3d2c" opacity=".88"/><rect x="278" y="76" width="14" height="8" rx="3" fill="#fff6b0"/><circle cx="84" cy="100" r="18" fill="#142820"/><circle cx="84" cy="100" r="8" fill="#cfd8d3"/><circle cx="236" cy="100" r="18" fill="#142820"/><circle cx="236" cy="100" r="8" fill="#cfd8d3"/></svg><h2>كل اللي يخص عربيتك في مكان واحد</h2><p>كتالوج سيارات قابل للتحديث، طلبات صيانة، ومساعد أولي لفهم الأعطال.</p><div class="statgrid"><div class="stat"><b>24/7</b><small>تصفح الخدمات</small></div><div class="stat"><b>بسهولة</b><small>اختيار بيانات السيارة</small></div></div></aside></div>

<section id="partners" hidden><div class="section-title"><div><span class="eyebrow">موصى به</span><h2>ورش وموردين</h2></div><p>إعلانات مدفوعة. سكة مش مسؤولة عن جودة الخدمة، اتأكد قبل ما تتعامل.</p></div><div class="grid3" id="partnerList"></div></section>

<div class="perks"><div class="perk"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><div><b>طلبك في دقيقة</b><small>املا الفورم وخلاص</small></div></div><div class="perk"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg><div><b>من غير تسجيل</b><small>مفيش حساب ولا اشتراك</small></div></div><div class="perk"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg><div><b>تواصل على واتساب</b><small>تفاصيل طلبك بضغطة</small></div></div><div class="perk"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="8" width="14" height="10" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg><div><b>مساعد ذكي</b><small>اسأل عن أي عطل</small></div></div></div>
<section id="services"><div class="section-title"><div><span class="eyebrow">خدمات سكة</span><h2>نساعدك في إيه؟</h2></div><p>اختار الخدمة وابعت طلبك، وهنتواصل معاك.</p></div><div class="chips" id="svcChips"><button type="button" class="chip on" data-cat="all">الكل</button><button type="button" class="chip" data-cat="repair">صيانة وإصلاح</button><button type="button" class="chip" data-cat="look">عناية ومظهر</button><button type="button" class="chip" data-cat="road">طوارئ ونقل</button><button type="button" class="chip" data-cat="parts">قطع وإكسسوارات</button><button type="button" class="chip" data-cat="deal">بيع وأوراق</button></div>
<div class="grid4" id="svcGrid">
<button type="button" class="service svc" data-cat="repair" data-svc="ميكانيكا">🔧<b>ميكانيكا وكهرباء</b><p>فحص وإصلاح أعطال المحرك والكهرباء.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="تكييف">❄️<b>تكييف</b><p>صيانة وشحن وإصلاح تكييف العربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="فرامل وتوجيه">🛑<b>فرامل وتوجيه</b><p>فحص وتغيير الفرامل ومنظومة التوجيه.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="ناقل الحركة">🔩<b>ناقل الحركة</b><p>صيانة وإصلاح الفتيس (أوتوماتيك ومانيوال).</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="رادياتير وتبريد">🌡️<b>رادياتير وتبريد</b><p>تسريب، سخونة، وصيانة نظام التبريد.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="شكمان وعادم">💨<b>شكمان وعادم</b><p>إصلاح وتغيير الشكمان والعادم.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="زيت وصيانة دورية">🛢️<b>زيت وصيانة دورية</b><p>تغيير زيت وفلاتر وفحص دوري.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="بطارية">🔋<b>بطاريات</b><p>فحص وتغيير بطارية العربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="عفشة وكاوتش">🛞<b>عفشة وكاوتش</b><p>تعليق، ميزان، وتغيير كاوتش.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="فحص كمبيوتر وفحص قبل الشراء">💻<b>فحص كمبيوتر وقبل الشراء</b><p>فحص أعطال بالجهاز وفحص عربية مستعملة.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="repair" data-svc="تعديلات وأداء">🏎️<b>تعديلات وأداء</b><p>تعديلات الأداء والتيونينج.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="look" data-svc="سمكرة ودهان">🎨<b>سمكرة ودهان</b><p>إصلاح الصدمات والدهان.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="look" data-svc="غسيل وتلميع">🧼<b>غسيل وتلميع</b><p>غسيل وتنظيف داخلي وتلميع.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="look" data-svc="تظليل وحماية">🕶️<b>تظليل وحماية</b><p>تظليل وأفلام حماية ونانو.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="look" data-svc="تنجيد وفرش">🪑<b>تنجيد وفرش</b><p>تنجيد وتغيير فرش العربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="look" data-svc="زجاج">🪟<b>زجاج</b><p>إصلاح أو تغيير زجاج العربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="road" data-svc="ونش أو عطل على الطريق">🚨<b>ونش وطوارئ</b><p>عطل على الطريق أو محتاج سحب.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="road" data-svc="نقل وشحن سيارات">🚚<b>نقل وشحن سيارات</b><p>نقل عربية لمسافات بين المحافظات.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="road" data-svc="سائق وتوصيل">🚖<b>سائق وتوصيل</b><p>سائق خاص أو توصيل بعربيتك.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="road" data-svc="تأجير سيارات">🔑<b>تأجير سيارات</b><p>احجز عربية للإيجار.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="parts" data-svc="طلب قطعة غيار">⚙️<b>قطع غيار</b><p>اطلب قطعة بالموديل والسنة.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="parts" data-svc="إكسسوارات وتركيب">🔊<b>إكسسوارات وتركيب</b><p>ستيريو وكاميرات وحساسات ركن.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="parts" data-svc="إنذار وتتبع">📡<b>إنذار وتتبع</b><p>أجهزة إنذار وتتبع GPS.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="parts" data-svc="زيوت ومستلزمات">🧴<b>زيوت ومستلزمات</b><p>زيوت وسوائل ومستلزمات العناية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="parts" data-svc="تحويل للغاز الطبيعي">⛽<b>تحويل للغاز الطبيعي</b><p>استفسار وتركيب وفحص نظام الغاز.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="بيع أو شراء عربية">🤝<b>بيع وشراء</b><p>عاوز تبيع أو تشتري عربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="تقييم وتسعير">📊<b>تقييم وتسعير</b><p>تقييم سعر عربيتك قبل البيع.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="تأمين وتراخيص">📄<b>تأمين وتراخيص</b><p>مساعدة في تأمين العربية وتجديد الرخصة.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="تمويل وتقسيط">💳<b>تمويل وتقسيط</b><p>استفسار عن تمويل وتقسيط العربية.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="تخريد وسكراب">♻️<b>تخريد وسكراب</b><p>تخريد عربية قديمة أو بيعها سكراب.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
<button type="button" class="service svc" data-cat="deal" data-svc="تعليم قيادة">🚦<b>تعليم قيادة</b><p>تعلم السواقة مع مدرب.</p><span class="go">أقرب صنايعي على الخريطة ←</span></button>
</div>
<p style="text-align:center;margin-top:14px"><button type="button" class="btn secondary" id="moreSvc">شوف كل الخدمات ↓</button></p>
<div class="notice" style="margin-top:16px">في حالة وجود إصابة أو حادث طارئ في مصر، اتصل بالإسعاف 123 أو الشرطة 122 حسب الحالة.</div></section>

<section id="catalog"><div class="section-title"><div><span class="eyebrow">كتالوج السيارات</span><h2>ابحث عن بيانات سيارتك</h2></div><p>اختيار الماركة يحمّل الموديلات والسنوات المتاحة من قاعدة البيانات.</p></div>
<div class="card"><form id="catalogForm"><div class="vehicle-fields">
<label>الماركة<select id="make" required><option value="">جارٍ تحميل الماركات...</option></select></label>
<label>الموديل<select id="model" required disabled><option value="">اختر الماركة أولاً</option></select></label>
<label>سنة الصنع<select id="year" required disabled><option value="">اختر الموديل أولاً</option></select></label>
<label>المحرك / الفئة<select id="engine" disabled><option value="">اختر السنة أولاً</option></select><span class="hint">اختار أقرب سعة محرك لعربيتك، أو سيبها غير محدد لو مش متأكد.</span></label>
<label class="wide">ابحث باسم السيارة أو الماركة<input id="catalogSearch" placeholder="اكتب Hyundai Tucson أو توسان..." autocomplete="off" aria-autocomplete="list" aria-controls="catalogSuggestions"></label><div id="catalogSuggestions" class="results" role="listbox" style="display:none;margin-top:-8px"></div>
</div><div class="form-actions"><button class="btn" type="submit">اعرض بيانات السيارة</button><span id="catalogStatus" class="status" role="status"></span></div></form><div id="vehicleResult" class="results" aria-live="polite"></div><div id="vehicleDetails" class="results" aria-live="polite"></div><p class="hint">المواصفات والصيانة والأعطال تظهر عند توفر سجل موثق للسيارة والسوق. المعلومات غير المتاحة لن يتم تخمينها.</p></div></section>



<section id="ai"><div class="section-title"><div><span class="eyebrow">مساعد ذكي</span><h2>اسأل الميكانيكي</h2></div><p>اتكلم معاه زي ما بتتكلم مع ميكانيكي، وهو هيسألك لو محتاج تفاصيل. إرشاد مبدئي وليس بديلاً عن الفحص.</p></div><div class="card chatbox"><label class="chat-car">بيانات السيارة (اختياري)<input id="aiCar" placeholder="مثال: Hyundai Tucson 2020 2.0" maxlength="120"></label><div id="chatLog" class="chat-log" aria-live="polite"><div class="msg bot">أهلاً بيك، أنا ميكانيكي سكة. احكيلي عربيتك فيها إيه، أو اختار من الأسئلة السريعة.</div></div><div class="chat-quick" id="chatQuick"><button type="button" class="chip" data-t="العربية مش بتدور الصبح">مش بتدور</button><button type="button" class="chip" data-t="لمبة المحرك منورة">لمبة المحرك</button><button type="button" class="chip" data-t="فيه صوت غريب من الفرامل">صوت فرامل</button><button type="button" class="chip" data-t="العربية بتسخن وإبرة الحرارة بتعلى">سخونة</button><button type="button" class="chip" data-t="التكييف مش بيبرد">التكييف</button><button type="button" class="chip" data-t="كل قد إيه أغير الزيت؟">تغيير الزيت</button></div><form id="aiForm" class="chat-form"><textarea id="aiQuestion" rows="2" required maxlength="800" aria-label="رسالتك" placeholder="اكتب رسالتك..."></textarea><button class="btn" id="aiButton" type="submit">إرسال</button></form><div class="form-actions"><span id="aiStatus" class="status" role="status"></span><button type="button" class="btn secondary" id="aiReset">محادثة جديدة</button></div><p class="hint">لو هناك مشكلة في الفرامل أو التوجيه أو دخان أو رائحة وقود، أوقف السيارة في مكان آمن ولا تواصل القيادة.</p></div></section>



<section id="garage"><div class="section-title"><div><span class="eyebrow">جراجي</span><h2>تذكيرات ومصاريف العربية</h2></div><p>البيانات محفوظة على جهازك فقط، ولو مسحت بيانات المتصفح هتتمسح.</p></div><div class="grid2">
<div class="card"><h3 style="margin-top:0">التذكيرات</h3><form class="glog" data-k="rem"><label>إيه؟<input required maxlength="80" placeholder="تجديد الرخصة"></label><label>إمتى؟<input type="date" required></label><button class="btn" type="submit">ضيف تذكير</button></form><div class="gtools" id="g-rem"></div><div class="form-actions"><button class="btn secondary" id="nBtn" type="button">فعّل الإشعارات</button><span id="nStatus" class="status" role="status"></span></div><p class="hint">الإشعارات بتظهر لما الموقع يكون مفتوح (حتى في تبويب في الخلفية)، وبتنبّهك قبل الميعاد بيوم وفي يومه. مش هتوصلك والموقع مقفول. التذكيرات متخزنة في متصفحك أنت بس.</p></div>
<div class="card"><h3 style="margin-top:0">الصيانة والمصاريف</h3><form class="glog" data-k="exp"><label>إيه؟<input required maxlength="80" placeholder="تغيير زيت"></label><label>التكلفة بالجنيه<input type="number" min="0" required></label><button class="btn" type="submit">ضيف مصروف</button></form><div class="gtools" id="g-exp"></div><p id="g-total"></p></div></div></section>

<section id="stats" hidden><div class="statstrip"><div class="sbox"><b id="stMakes">0</b><span>ماركة في الكتالوج</span></div><div class="sbox"><b id="stModels">0</b><span>موديل</span></div><div class="sbox"><b id="stDtc">0</b><span>كود عطل في القاعدة</span></div><div class="sbox"><b>24/7</b><span>الميكانيكي الذكي متاح</span></div></div></section>

<section id="dtc"><div class="section-title"><div><span class="eyebrow">تشخيص</span><h2>أكواد الأعطال والتشخيص</h2></div><p>الأكواد العامة (SAE) شغالة على كل السيارات، لكن أسبابها بتختلف من عربية للتانية.</p></div>
<div class="card"><h3 style="margin-top:0">ابحث بكود العطل</h3><form id="dtcForm" class="chat-form"><input id="dtcQ" placeholder="مثال: P0300 أو مسفاير أو أكسجين" maxlength="60" autocomplete="off" aria-label="كود العطل أو كلمة بحث"><button class="btn" type="submit">بحث</button></form><div class="hint" style="margin-top:8px">الكود بيتكوّن من حرف + 4 أرقام. P للمحرك والفتيس، B للجسم، C للشاسيه، U للاتصالات.</div><div id="dtcResults" class="results" aria-live="polite"></div></div>
<div class="card" style="margin-top:16px"><h3 style="margin-top:0">التشخيص الذكي خطوة بخطوة</h3><p class="hint">اختار النظام والأعراض وهتشوف الاحتمالات مرتبة مع اختبارات مقترحة. إرشاد عام مش بديل عن الفحص.</p><div id="wiz"></div></div>
<div class="card" style="margin-top:16px"><h3 style="margin-top:0">شجرة التشخيص التفاعلية</h3><p class="hint">إرشاد عام مبدئي ومش بديل عن الفحص بالجهاز عند فني.</p><div id="flow"></div></div>
<div class="card" style="margin-top:16px"><h3 style="margin-top:0">تقرير تشخيص للطباعة / PDF</h3><label>بيانات السيارة (اختياري)<input id="repCar" maxlength="120" placeholder="مثال: Kia Cerato 2019 1.6"></label><div id="repList" class="gtools"></div><div class="btnrow" style="margin-top:12px"><button type="button" class="btn" id="repPrint">اطبع / احفظ PDF</button><button type="button" class="btn secondary" id="repClear">مسح التقرير</button></div><div class="hint" id="repHint">ضيف نتايج من البحث أو من شجرة التشخيص وهتظهر هنا.</div></div>
<div id="printArea" aria-hidden="true"></div></section>

<section id="emergency"><div class="section-title"><div><span class="eyebrow">طوارئ</span><h2>أرقام وخدمات قريبة منك</h2></div></div><div class="grid2">
<div class="card"><h3 style="margin-top:0">أرقام الطوارئ</h3><p>الإسعاف <b>123</b> · الشرطة <b>122</b> · المطافي <b>180</b></p><h3>لو عملت حادثة</h3><ol><li>أمّن المكان بالمثلث واخرج بعيد عن الطريق.</li><li>اتصل بـ123 لو فيه إصابة، و122 للشرطة.</li><li>صوّر العربيتين والأرقام وكلم شركة التأمين.</li></ol></div>
<div class="card"><h3 style="margin-top:0">قريب منك على خرائط جوجل</h3><div class="btnrow"><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/ونش+انقاذ+سيارات">ونش</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/كاوتش">كاوتشجي</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/محطة+بنزين">بنزين</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/محطة+غاز+طبيعي+للسيارات">غاز طبيعي</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/محطة+شحن+سيارات+كهرباء">شحن كهربا</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/مغسلة+سيارات">مغسلة</a><a class="btn secondary" target="_blank" rel="noopener" href="https://www.google.com/maps/search/ميكانيكي">ميكانيكي</a></div></div></div></section>

<section id="guide"><div class="section-title"><div><span class="eyebrow">دليل</span><h2>دليل الأعطال ونصايح المستعمل</h2></div><p>إرشاد عام ولا يغني عن كشف فني.</p></div><div class="grid2">
<div class="card"><h3 style="margin-top:0">لمبات الطبلون والأعطال</h3><div class="results"><details class="result"><summary><b>لمبة الزيت حمرا</b></summary><p style="margin:6px 0 0">اقف واطفي الموتور فوراً. شوف مستوى الزيت ومتكملش سواقة.</p></details><details class="result"><summary><b>الحرارة عالية</b></summary><p style="margin:6px 0 0">اقف واطفي. متفتحش غطا الردياتير وهو سخن.</p></details><details class="result"><summary><b>لمبة البطارية</b></summary><p style="margin:6px 0 0">غالباً الدينامو أو السير. قلل الكهربا وروح لكهربائي.</p></details><details class="result"><summary><b>لمبة الموتور صفرا</b></summary><p style="margin:6px 0 0">لو ثابتة اعمل كشف كمبيوتر قريب. لو بتومض اقف.</p></details><details class="result"><summary><b>صفير مع الفرامل</b></summary><p style="margin:6px 0 0">غالباً التيل خلص. اكشف عليه قبل ما يبوظ الطنابير.</p></details><details class="result"><summary><b>الدواسة بتنزل للآخر</b></summary><p style="margin:6px 0 0">متسوقش العربية. اطلب ونش.</p></details><details class="result"><summary><b>الدريكسيون بيتهز</b></summary><p style="margin:6px 0 0">ترصيص، زوايا، أو عفشة.</p></details><details class="result"><summary><b>ريحة بنزين</b></summary><p style="margin:6px 0 0">اطفي، ابعد عن العربية، ومتولعش حاجة. اطلب مساعدة.</p></details></div></div>
<div class="card"><h3 style="margin-top:0">قبل ما تشتري مستعمل</h3><div class="results"><details class="result"><summary><b>الورق</b></summary><p style="margin:6px 0 0">طابق رقم الشاسيه والموتور بالرخصة، واتأكد من البائع والمخالفات وحظر البيع في المرور.</p></details><details class="result"><summary><b>الفحص</b></summary><p style="margin:6px 0 0">اكشف عليها في مركز تختاره انت: كمبيوتر، شاسيه، دهان، موتور وفتيس.</p></details><details class="result"><summary><b>التجربة</b></summary><p style="margin:6px 0 0">شغلها وهي باردة، وسوقها في زحمة وعلى طريق سريع.</p></details><details class="result"><summary><b>الدفع</b></summary><p style="margin:6px 0 0">متدفعش عربون قبل ما تشوف العربية وورقها، وكمل الفلوس مع نقل الملكية أو التوكيل الرسمي.</p></details></div><p class="hint">لطلب قطعة غيار أو بيع أو شراء عربية، اختار الخدمة المناسبة من نموذج طلب الصيانة.</p></div></div></section>

<section id="tools"><div class="section-title"><div><span class="eyebrow">حاسبات</span><h2>احسب قبل ما تتحرك</h2></div></div><div class="grid2">
<div class="card"><h3 style="margin-top:0">تكلفة المشوار</h3><form onsubmit="return false"><label>المسافة (كم)<input id="g-km" type="number" min="0" value="220"></label><label>الاستهلاك (لتر لكل 100 كم)<input id="g-l100" type="number" min="0" value="8"></label><label>سعر اللتر (اكتب سعر النهارده)<input id="g-pr" type="number" min="0" step="0.01" value="24"></label></form><p id="g-trip"></p></div>
<div class="card"><h3 style="margin-top:0">قسط العربية</h3><form onsubmit="return false"><label>المبلغ المقسّط<input id="g-am" type="number" min="0" value="500000"></label><label>الفايدة السنوية % (ثابتة)<input id="g-ir" type="number" min="0" value="15"></label><label>عدد السنين<input id="g-yr" type="number" min="1" value="5"></label></form><p id="g-inst"></p><p class="hint">حساب تقريبي من غير مصاريف إدارية أو تأمين. أرقام المثال مش أسعار حقيقية.</p></div></div></section>

<section id="planner"><div class="section-title"><div><span class="eyebrow">صيانة</span><h2>جدول الصيانة الذكي</h2></div><p>الفواصل هنا شائعة وعامة، وفاصل عربيتك الدقيق في كتيب المالك.</p></div>
<div class="card"><label style="max-width:260px">عداد السيارة الحالي (كم)<input id="plCur" type="number" min="0" inputmode="numeric" placeholder="مثال: 85000"></label><p class="hint">اكتب عند كام كم عملت كل بند آخر مرة (اللي مش فاكره سيبه فاضي).</p><div id="plRows" class="gtools"></div><div class="form-actions" style="margin-top:12px"><button type="button" class="btn" id="plGo">احسب الجدول</button><span class="status" id="plNote"></span></div><div id="plOut" class="results" aria-live="polite"></div></div></section>

<section id="library"><div class="section-title"><div><span class="eyebrow">مراجع</span><h2>مكتبة الكتالوجات الفنية</h2></div><p>فهرس بروابط لمصادر معتمدة. سكة لا تستضيف ولا تنسخ محتوى محمي، وكل كتالوج بيتفتح من موقع صاحبه.</p></div>
<div class="card"><form id="libForm" class="chat-form" role="search"><input id="libQ" maxlength="60" autocomplete="off" placeholder="ابحث باسم الماركة أو الموديل أو الكتالوج" aria-label="بحث في الكتالوجات"><button class="btn" type="submit">بحث</button></form><div class="chat-quick" id="libKinds" style="margin-top:10px"><button type="button" class="chip" data-k="">الكل</button><button type="button" class="chip" data-k="vehicle_db">قاعدة بيانات مركبات</button><button type="button" class="chip" data-k="service_manual">دليل خدمة</button><button type="button" class="chip" data-k="repair_manual">دليل إصلاح</button><button type="button" class="chip" data-k="wiring">مخططات توصيل</button><button type="button" class="chip" data-k="parts_catalog">كتالوج قطع</button></div><div id="libOut" class="results" aria-live="polite"></div></div></section>

<section id="search"><div class="section-title"><div><span class="eyebrow">بحث</span><h2>بحث شامل في سكة</h2></div><p>أكواد الأعطال والسيارات والمقالات في مكان واحد.</p></div>
<div class="card"><form id="srchForm" class="chat-form"><input id="srchQ" placeholder="ابحث: P0420 أو كيا أو زيت المحرك" maxlength="60" autocomplete="off" aria-label="بحث"><button class="btn" type="submit">بحث</button></form><div id="srchOut" class="results" aria-live="polite"></div></div>
<div class="card" style="margin-top:16px"><h3 style="margin-top:0">فك رقم الشاسيه (VIN)</h3><p class="hint">17 حرف ورقم من رخصة العربية. المصدر NHTSA vPIC، وهو أمريكي وممكن ما يغطيش كل سيارات السوق المصري.</p><form id="vinForm" class="chat-form"><input id="vinQ" dir="ltr" maxlength="17" placeholder="مثال: 1HGCM82633A004352" autocomplete="off" aria-label="رقم الشاسيه"><button class="btn" type="submit">فك الرقم</button></form><div id="vinOut" class="results" aria-live="polite"></div></div></section>

<section id="guides"><div class="section-title"><div><span class="eyebrow">دليل</span><h2>مقالات صيانة مفيدة</h2></div><p><a href="/guides">كل المقالات ←</a></p></div><div class="grid3"><!--GUIDES--></div></section>


<section id="how"><div class="section-title"><div><span class="eyebrow">إزاي بنشتغل</span><h2>تطلب خدمتك في 3 خطوات</h2></div></div><div class="steps"><div class="step"><i>1</i><b>اختار الخدمة</b><p>من كروت الخدمات أو من الفورم مباشرة.</p></div><div class="step"><i>2</i><b>ابعت بياناتك</b><p>الاسم والموبايل وبيانات العربية والمكان.</p></div><div class="step"><i>3</i><b>هنتواصل معاك</b><p>وتقدر تبعت التفاصيل كمان على واتساب.</p></div></div></section>

<section id="request"><div class="section-title"><div><span class="eyebrow">طلب خدمة</span><h2>اطلب خدمة لسيارتك</h2></div><p>سيتم حفظ الطلب في قاعدة بيانات سكة ثم يمكنك إرساله عبر واتساب.</p></div>
<div class="card"><form id="requestForm"><div class="grid2">
<label>الاسم<input name="name" required maxlength="100" autocomplete="name"></label><label>رقم الموبايل<input name="phone" type="tel" required inputmode="tel" placeholder="01xxxxxxxxx"></label>
<label>الماركة<select name="make" id="rMake" required><option value="">اختر الماركة</option></select></label><label>الموديل<input name="model" id="rModel" required list="rModels" autocomplete="off" placeholder="اختر من الاقتراحات أو اكتب الموديل"><datalist id="rModels"></datalist></label>
<label>سنة الصنع<input name="year" id="rYear" type="number" min="1950" max="2035" list="rYears" autocomplete="off" placeholder="مثال: 2020"><datalist id="rYears"></datalist></label><label>المحرك<input name="engine" id="rEngine" list="rEngines" autocomplete="off" placeholder="مثال: 2.0 أو غير محدد"><datalist id="rEngines"></datalist></label>
<label>الخدمة المطلوبة<select name="service"><option>ميكانيكا</option><option>تكييف</option><option>فرامل وتوجيه</option><option>ناقل الحركة</option><option>رادياتير وتبريد</option><option>شكمان وعادم</option><option>زيت وصيانة دورية</option><option>بطارية</option><option>عفشة وكاوتش</option><option>فحص كمبيوتر وفحص قبل الشراء</option><option>تعديلات وأداء</option><option>سمكرة ودهان</option><option>غسيل وتلميع</option><option>تظليل وحماية</option><option>تنجيد وفرش</option><option>زجاج</option><option>ونش أو عطل على الطريق</option><option>نقل وشحن سيارات</option><option>سائق وتوصيل</option><option>تأجير سيارات</option><option>طلب قطعة غيار</option><option>إكسسوارات وتركيب</option><option>إنذار وتتبع</option><option>زيوت ومستلزمات</option><option>تحويل للغاز الطبيعي</option><option>بيع أو شراء عربية</option><option>تقييم وتسعير</option><option>تأمين وتراخيص</option><option>تمويل وتقسيط</option><option>تخريد وسكراب</option><option>تعليم قيادة</option></select></label><label>المنطقة / العنوان<input name="location" required placeholder="المدينة والشارع"></label>
<label class="wide">وصف المشكلة (اختياري)<textarea name="problem" id="rProblem" rows="3" maxlength="1500" placeholder="اشرح الأعراض ومتى تظهر... أو سيبها فاضية وهنتصل بيك"></textarea></label><div class="wide chips" id="rChips" aria-label="مشاكل شائعة"><button type="button" class="chip" data-t="صوت غريب من المحرك">صوت من المحرك</button><button type="button" class="chip" data-t="لمبة المحرك منورة">لمبة المحرك</button><button type="button" class="chip" data-t="التكييف مش بيبرد">التكييف مش بيبرد</button><button type="button" class="chip" data-t="الفرامل ضعيفة أو فيها صوت">الفرامل</button><button type="button" class="chip" data-t="العربية بتسخن">سخونة</button><button type="button" class="chip" data-t="صيانة دورية وتغيير زيت">صيانة دورية</button><button type="button" class="chip" data-t="البطارية بتفصل أو مش بتدور">البطارية</button></div></div><div class="form-actions"><button class="btn" type="submit">احفظ وجهّز الطلب</button><span id="requestStatus" class="status" role="status"></span></div></form><div id="requestResult" class="results" hidden></div></div></section>
<p class="hint" style="text-align:center">عندك ورشة أو محل قطع غيار؟ <a id="adLink" href="#" target="_blank" rel="noopener">أعلن في سكة</a></p>
</main>
<footer><div class="shell foot"><div><div class="brandline" style="color:#fff"><svg class="logo" viewBox="0 0 48 48" width="34" height="34" role="img" aria-label="سكة"><rect width="48" height="48" rx="12" fill="#0b6b4f"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M13 39C13 28 35 27 35 18c0-4-3-7-8-7" fill="none" stroke="#0b6b4f" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1 4.5"/><circle cx="27" cy="11" r="4.5" fill="#d8f36a"/></svg>سِكّة</div><p>منصة لتسهيل الوصول إلى خدمات صيانة السيارات.</p></div><div><b>تواصل معنا</b><p>واتساب: 01067816535</p><p>سكة وسيط للتواصل، ولا تضمن تشخيصاً أو سعراً قبل الفحص.</p><p><a class="social" href="https://www.tiktok.com/@3otl.w.seyana" target="_blank" rel="noopener"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.6 2h-3.2v13.2a2.9 2.9 0 1 1-2.9-2.9c.3 0 .6 0 .9.1V9a6.1 6.1 0 1 0 5.2 6V8.6a7.4 7.4 0 0 0 4.3 1.4V6.8a4.3 4.3 0 0 1-4.3-4.8z"/></svg> تابعنا على تيك توك @3otl.w.seyana</a></p><p><a href="/guides">دليل الصيانة</a> · <a href="/library">مكتبة الكتالوجات</a> · <a href="/privacy">سياسة الخصوصية وشروط الاستخدام</a></p></div></div></footer>
<a class="fab" href="https://wa.me/201067816535" target="_blank" rel="noopener">واتساب</a>

<script>
const $ = id => document.getElementById(id) || document.createElement("div");
let TSKEY="";fetch("/api/config").then(r=>r.json()).then(c=>{if(c.turnstile){TSKEY=c.turnstile;const s=document.createElement("script");s.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";s.async=true;document.head.append(s)}}).catch(()=>{});
const getTs=()=>new Promise((res,rej)=>{if(!TSKEY)return res("");if(!window.turnstile)return rej(new Error("جارٍ تحميل التحقق الأمني، حاول بعد ثوانٍ."));const h=document.createElement("div");h.style.cssText="position:fixed;bottom:16px;left:16px;z-index:99";document.body.append(h);let id;const fin=(f,v)=>{try{window.turnstile.remove(id)}catch(e){}h.remove();f(v)};id=window.turnstile.render(h,{sitekey:TSKEY,appearance:"interaction-only",callback:t=>fin(res,t),"error-callback":()=>fin(rej,new Error("فشل التحقق الأمني، أعد تحميل الصفحة.")),"timeout-callback":()=>fin(rej,new Error("انتهت مهلة التحقق، حاول تاني."))})});
const json = async (url, options={}) => { const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),15000); try { const r=await fetch(url,{...options,signal:options.signal||controller.signal,cache:"no-store"}); const j=await r.json().catch(()=>({error:"استجابة غير مفهومة"})); if(!r.ok) throw new Error(j.error||("خطأ HTTP "+r.status)); return j; } catch(e) { if(e.name==="AbortError") throw new Error("انتهت مهلة الاتصال بالخادم بعد 15 ثانية"); throw e; } finally { clearTimeout(timer); } };
const setStatus=(id,msg,kind="")=>{const el=$(id);el.textContent=msg;el.className="status "+kind;};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let catalogCache={makes:[],models:[],years:[],engines:[]};
function options(el, rows, placeholder, valueKey="name"){el.replaceChildren(new Option(placeholder,""));rows.forEach(x=>el.add(new Option(x[valueKey],x[valueKey])));el.disabled=!rows.length;}
async function loadMakes(){if(!document.getElementById("make")&&!document.getElementById("rMake"))return;const mk=document.getElementById("make");try{if(mk){mk.disabled=true;mk.replaceChildren(new Option("جارٍ تحميل الماركات...",""));}setStatus("catalogStatus","جارٍ تحميل الماركات من قاعدة البيانات...");const d=await json("/api/catalog");if(!Array.isArray(d.makes))throw new Error(d.error||"استجابة الكتالوج غير صحيحة");catalogCache.makes=d.makes;["make","rMake"].forEach(i=>{const el=document.getElementById(i);if(el)options(el,catalogCache.makes,catalogCache.makes.length?"اختر الماركة":"لا توجد ماركات مسجلة")});if(!catalogCache.makes.length)setStatus("catalogStatus","اتصل الخادم، لكن لا توجد ماركات في vehicle_models. يلزم مراجعة بيانات قاعدة D1.","error");else setStatus("catalogStatus","تم تحميل "+catalogCache.makes.length+" ماركة بنجاح","ok");}catch(e){if(mk){mk.disabled=false;mk.replaceChildren(new Option("اضغط لإعادة تحميل الماركات",""));mk.onfocus=()=>loadMakes();}setStatus("catalogStatus","تعذر تحميل الماركات: "+e.message+" — اضغط على قائمة الماركة لإعادة المحاولة.","error");}}
let catalogSuggestTimer=0;
const catalogSearch=document.getElementById("catalogSearch");
const catalogSuggestions=document.getElementById("catalogSuggestions");
function renderCatalogSuggestions(rows){
 if(!catalogSuggestions)return;
 catalogSuggestions.replaceChildren();
 if(!rows.length){catalogSuggestions.style.display="none";return;}
 rows.forEach(row=>{
  const b=document.createElement("button");b.type="button";b.className="chip";b.style.cssText="display:flex;width:100%;justify-content:space-between;margin:5px 0;text-align:start";
  const name=document.createElement("strong");name.textContent=row.make+" "+row.model;
  const years=document.createElement("small");years.textContent=(row.year_from||"")+" – "+(row.year_to||"");
  b.append(name,years);b.setAttribute("role","option");
  b.addEventListener("click",async()=>{
   catalogSearch.value=row.make+" "+row.model;catalogSuggestions.style.display="none";
   const makeEl=$("make"),modelEl=$("model"),yearEl=$("year"),engineEl=$("engine");
   if(!catalogCache.makes.some(x=>x.name===row.make)){setStatus("catalogStatus","هذه السيارة غير موجودة بعد في قائمة الاختيار الأساسية.","error");return;}
   makeEl.value=row.make;makeEl.dispatchEvent(new Event("change"));
   try{
    const md=await json("/api/catalog?make="+encodeURIComponent(row.make));
    catalogCache.models=md.models||[];options(modelEl,catalogCache.models,"اختر الموديل");
    if(!catalogCache.models.some(x=>x.name===row.model)){setStatus("catalogStatus","الموديل غير متاح في قاعدة بيانات SEKKA حتى الآن.","error");return;}
    modelEl.value=row.model;
    const yd=await json("/api/catalog?make="+encodeURIComponent(row.make)+"&model="+encodeURIComponent(row.model));
    catalogCache.years=yd.years||[];options(yearEl,catalogCache.years.map(y=>({name:String(y)})),"اختر السنة");
    const chosenYear=String(row.year_to||row.year_from||"");
    if(chosenYear&&catalogCache.years.includes(Number(chosenYear))){yearEl.value=chosenYear;const ed=await json("/api/catalog?make="+encodeURIComponent(row.make)+"&model="+encodeURIComponent(row.model)+"&year="+chosenYear);catalogCache.engines=ed.engines||[];options(engineEl,catalogCache.engines.map(x=>({name:x})),"اختر المحرك / الفئة");}
    setStatus("catalogStatus","تم اختيار السيارة. راجع السنة والمحرك قبل عرض البيانات.","success");
   }catch(err){setStatus("catalogStatus",err.message,"error");}
  });
  catalogSuggestions.append(b);
 });
 catalogSuggestions.style.display="block";
}
if(catalogSearch){
 catalogSearch.addEventListener("input",()=>{
  clearTimeout(catalogSuggestTimer);
  const q=catalogSearch.value.trim();
  if(q.length<2){renderCatalogSuggestions([]);return;}
  catalogSuggestTimer=setTimeout(async()=>{
   try{const d=await json("/api/catalog/suggest?q="+encodeURIComponent(q));renderCatalogSuggestions(d.items||[]);}
   catch(e){renderCatalogSuggestions([]);}
  },220);
 });
 catalogSearch.addEventListener("keydown",e=>{if(e.key==="Escape")renderCatalogSuggestions([]);});
 document.addEventListener("click",e=>{if(!catalogSuggestions.contains(e.target)&&e.target!==catalogSearch)catalogSuggestions.style.display="none";});
}
$("make").addEventListener("change",async()=>{options($("model"),[],"جارٍ التحميل...");options($("year"),[],"اختر الموديل أولاً");options($("engine"),[],"اختر السنة أولاً");try{const d=await json("/api/catalog?make="+encodeURIComponent($("make").value));catalogCache.models=d.models||[];options($("model"),catalogCache.models,"اختر الموديل");}catch(e){setStatus("catalogStatus",e.message,"error");}});
$("model").addEventListener("change",async()=>{options($("year"),[],"جارٍ التحميل...");options($("engine"),[],"اختر السنة أولاً");try{const d=await json("/api/catalog?make="+encodeURIComponent($("make").value)+"&model="+encodeURIComponent($("model").value));catalogCache.years=d.years||[];options($("year"),catalogCache.years.map(y=>({name:String(y)})),"اختر السنة");}catch(e){setStatus("catalogStatus",e.message,"error");}});
$("year").addEventListener("change",async()=>{options($("engine"),[],"جارٍ التحميل...");try{const d=await json("/api/catalog?make="+encodeURIComponent($("make").value)+"&model="+encodeURIComponent($("model").value)+"&year="+encodeURIComponent($("year").value));catalogCache.engines=d.engines||[];options($("engine"),catalogCache.engines.map(x=>({name:x})), "اختر المحرك / الفئة");}catch(e){setStatus("catalogStatus",e.message,"error");}});
$("catalogForm").addEventListener("submit",async e=>{e.preventDefault();const v={make:$("make").value,model:$("model").value,year:$("year").value,engine:$("engine").value||"غير محدد"};window.lastVehicle=v;const html='<div class="result"><b>'+esc(v.make+" "+v.model)+" — "+esc(v.year)+'</b><br>المحرك / الفئة: '+esc(v.engine)+'</div>';$("vehicleResult").innerHTML=html;$("vehicleDetails").innerHTML='<div class="result">جارٍ تحميل المواصفات والصيانة والأعطال...</div>';$("rMake").value=v.make;$("rModel").value=v.model;$("rYear").value=v.year;$("rEngine").value=v.engine;setStatus("catalogStatus","جارٍ تحميل ملف السيارة...");try{const q=new URLSearchParams(v);const d=await json("/api/vehicle-info?"+q.toString());let eng="";if((d.engines||[]).length){const F=(l,v,u)=>v==null||v===""?"":'<span class="pill">'+l+': '+esc(v)+(u?" "+u:"")+'</span> ';eng+='<div class="result"><h3>المحركات والمواصفات ('+d.engines.length+')</h3><div class="results">'+d.engines.map(x=>'<div class="result"><b>'+esc(x.engine_label)+'</b><br><small>'+esc(x.generation||"")+(x.gen_year_start?' · '+x.gen_year_start+'–'+(x.gen_year_end||'حتى الآن'):'')+'</small><p>'+F("الوقود",x.fuel_type)+F("القدرة",x.power_hp,"حصان")+F("العزم",x.torque_nm,"نيوتن.متر")+F("السعة",x.displacement_cc,"سم³")+F("الأسطوانات",x.cylinders)+F("ناقل الحركة",x.transmission)+F("الدفع",x.drivetrain)+F("0-100",x.zero_to_100_s,"ث")+F("السرعة القصوى",x.top_speed_kmh,"كم/س")+F("الاستهلاك",x.fuel_economy,"لتر/100كم")+F("الوزن",x.curb_weight_kg,"كجم")+F("الطول",x.length_mm,"مم")+F("العرض",x.width_mm,"مم")+F("الارتفاع",x.height_mm,"مم")+F("قاعدة العجلات",x.wheelbase_mm,"مم")+'</p>'+(x.source_name?'<small>المصدر: '+esc(x.source_name)+'</small>':'')+'</div>').join("")+'</div></div>'}const groups=[["المواصفات الفنية",d.specs||[]],["جدول الصيانة",d.maintenance||[]],["مكونات وأنظمة السيارة",d.components||[]],["أكواد الأعطال",d.dtcs||[]]];let out=eng;const rg=([title,rows])=>{let out="";if(!rows.length)return "";out+='<div class="result"><h3>'+title+'</h3>';if(!rows.length){out+='<p class="hint">لا توجد بيانات موثقة مسجلة لهذه السيارة حتى الآن.</p>'+(title==="المواصفات الفنية"||title==="جدول الصيانة"?'<button type="button" class="btn secondary webBtn" data-kind="'+(title==="جدول الصيانة"?"maintenance":"specs")+'">ابحث عن '+(title==="جدول الصيانة"?"جدول الصيانة":"المواصفات")+' من الويب بالذكاء الاصطناعي</button><div class="webOut"></div>':"");}else{out+='<div class="results">'+rows.map(x=>'<div class="result"><b>'+esc(x.label||x.system||x.code||x.component||"بيان")+'</b><br>'+esc(x.value||x.operation||x.title||x.description||"")+(x.unit?' '+esc(x.unit):"")+(x.details?'<p>'+esc(x.details)+'</p>':"")+(x.source_name?'<small>المصدر: '+esc(x.source_name)+'</small>':"")+'</div>').join("")+'</div>';}out+='</div>';return out};groups.slice(0,3).forEach(g=>{out+=rg(g)});out+='<div class="result"><h3>مصادر وكتالوجات هذه السيارة</h3>';if(!(d.library||[]).length){out+='<p class="hint">لا توجد مصادر مضافة لهذه الماركة حتى الآن.</p>'}else{out+='<div class="results">'+d.library.map(x=>'<div class="result"><b>'+esc(x.title)+'</b>'+(x.description?'<p>'+esc(x.description)+'</p>':'')+'<small>المصدر: '+esc(x.source_name||"")+(x.license_note?' · '+esc(x.license_note):'')+'</small><p><a class="btn secondary" target="_blank" rel="noopener" href="'+esc(x.link)+'">'+(x.file?'افتح الملف':'افتح المصدر')+' ←</a></p></div>').join("")+'</div>'}out+='</div>';out+=rg(groups[3]);if(!eng&&!(d.specs||[]).length)out+='<div class="result"><h3>مفيش بيانات مسجلة للمواصفات</h3><button type="button" class="btn secondary webBtn" data-kind="specs">ابحث عن المواصفات من الويب بالذكاء الاصطناعي</button><div class="webOut"></div></div>';if(!(d.maintenance||[]).length)out+='<div class="result"><h3>جدول الصيانة</h3><button type="button" class="btn secondary webBtn" data-kind="maintenance">ابحث عن جدول الصيانة من الويب بالذكاء الاصطناعي</button><div class="webOut"></div></div>';$("vehicleDetails").innerHTML=out;setStatus("catalogStatus","تم تحميل ملف السيارة","ok");}catch(err){$("vehicleDetails").innerHTML='<div class="result">تم اختيار السيارة، لكن تعذر تحميل التفاصيل. تأكد من تشغيل ملف توسعة قاعدة البيانات ونشر تحديث الموقع.</div>';setStatus("catalogStatus",err.message,"error");}});
$("vehicleDetails").addEventListener("click",async e=>{const btn=e.target.closest(".webBtn");if(!btn||!window.lastVehicle)return;btn.disabled=true;const out=btn.nextElementSibling;out.textContent="جارٍ البحث في الويب، ممكن ياخد نصف دقيقة...";try{const d=await json("/api/specs-search",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(Object.assign({kind:btn.dataset.kind,lang:document.documentElement.lang||"ar",ts:await getTs()},window.lastVehicle))});out.replaceChildren();const n=document.createElement("p");n.className="hint";n.textContent="نتيجة بحث ذكي من الويب وليست من قاعدة سكة. راجعها مع كتالوج الوكيل قبل أي قرار.";out.append(n);d.items.forEach(x=>{const r=document.createElement("div");r.className="result";const t=document.createElement("b");t.textContent=x.label;r.append(t,document.createElement("br"),x.value);out.append(r)});const w=document.createElement("div");w.append("المصادر: ");d.sources.forEach(x=>{if(!/^https:\/\//.test(x.url))return;const l=document.createElement("a");l.href=x.url;l.target="_blank";l.rel="noopener";l.textContent=x.title;l.style.marginInlineEnd="12px";w.append(l)});out.append(w)}catch(err){out.textContent=err.message;btn.disabled=false}});
$("catalogSearch").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();const q=e.target.value.trim();if(q)setStatus("catalogStatus","استخدم قوائم الماركة والموديل لتحديد نتيجة دقيقة.","");}});
$("requestForm").addEventListener("submit",async e=>{e.preventDefault();const f=e.currentTarget;const data=Object.fromEntries(new FormData(f));const phone=data.phone.replace(/[^\d+]/g,"").replace(/^(\+?20|0020)/,"0");if(!/^01[0125]\d{8}$/.test(phone)){setStatus("requestStatus","اكتب رقم موبايل مصري صحيح من 11 رقم.","error");return;}data.phone=phone;const b=f.querySelector("button");b.disabled=true;setStatus("requestStatus","جارٍ حفظ الطلب...");try{const d=await json("/api/requests",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(Object.assign({},data,{ts:await getTs()}))});const msg="طلب صيانة جديد — سكة\nرقم الطلب: "+d.id+"\n"+Object.entries(data).filter(([k,v])=>String(v).trim()).map(([k,v])=>k+": "+v).join("\n");$("requestResult").hidden=false;$("requestResult").innerHTML='<div class="result"><b>تم حفظ طلبك بنجاح.</b><p>رقم الطلب: '+esc(d.id)+'</p><a class="btn" target="_blank" rel="noopener" href="https://wa.me/201067816535?text='+encodeURIComponent(msg)+'">إرسال التفاصيل عبر واتساب</a></div>';setStatus("requestStatus","تم الحفظ في قاعدة البيانات","ok");}catch(err){setStatus("requestStatus",err.message,"error");}finally{b.disabled=false;}});
(function(){const log=$("chatLog");let hist=[];function add(cls,txt){const m=document.createElement("div");m.className="msg "+cls;m.textContent=txt;log.append(m);log.scrollTop=log.scrollHeight;return m}
async function send(text){text=(text||"").trim();if(!text)return;const btn=$("aiButton");btn.disabled=true;$("chatQuick").hidden=true;add("me",text);const t=add("bot typing","بكتب...");setStatus("aiStatus","");try{const d=await json("/api/ask",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({car:$("aiCar").value,q:text,history:hist.slice(-8),lang:document.documentElement.lang||"ar",ts:await getTs()})});t.className="msg bot";t.textContent=d.text||"لم يصل رد.";if(d.confidence){const cf=document.createElement("div");cf.className="hint";cf.style.marginTop="8px";cf.textContent=({database:"درجة الموثوقية: مدعومة ببيانات قاعدة سكة",web:"درجة الموثوقية: مدعومة بمصادر ويب (راجعها)",general:"درجة الموثوقية: عامة، بدون مصدر محدد. تأكد بالفحص."})[d.confidence]||"";t.append(cf)}if(d.sources&&d.sources.length){const w=document.createElement("div");w.style.marginTop="10px";w.append(d.searched?"مصادر: ":"المصادر: ");d.sources.forEach(x=>{if(!/^https:\/\//.test(x.url))return;const l=document.createElement("a");l.href=x.url;l.target="_blank";l.rel="noopener";l.textContent=x.title;w.append(l)});t.append(w)}hist.push({role:"user",text:text});hist.push({role:"bot",text:(d.text||"").slice(0,900)})}catch(err){t.className="msg bot";t.textContent=err.message}finally{btn.disabled=false;log.scrollTop=log.scrollHeight}}
$("aiForm").addEventListener("submit",e=>{e.preventDefault();const q=$("aiQuestion");const v=q.value;q.value="";send(v)});
$("aiQuestion").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("aiForm").requestSubmit()}});
document.querySelectorAll("#chatQuick .chip").forEach(c=>c.addEventListener("click",()=>send(c.dataset.t)));
$("aiReset").addEventListener("click",()=>{hist=[];log.innerHTML="";add("bot","محادثة جديدة. احكيلي عربيتك فيها إيه.");$("chatQuick").hidden=false})})();
(async()=>{try{const d=await json("/api/sponsors");const L=$("partnerList");(d.sponsors||[]).forEach(x=>{const c=document.createElement("div");c.className="service";const tag=document.createElement("span");tag.className="pill";tag.textContent="موصى به"+(x.category?" · "+x.category:"");const t=document.createElement("b");t.textContent=x.name;const p=document.createElement("p");p.textContent=x.description||"";c.append(tag,t,p);if(x.phone){const a=document.createElement("a");a.className="btn secondary";a.target="_blank";a.rel="noopener";a.href="https://wa.me/20"+x.phone.replace(/^0/,"");a.textContent="واتساب";c.append(a)}if(x.link&&/^https:\/\//.test(x.link)){const a=document.createElement("a");a.className="btn secondary";a.target="_blank";a.rel="noopener nofollow sponsored";a.href=x.link;a.textContent="زيارة";c.append(a)}L.append(c)});if(L.children.length)$("partners").hidden=false}catch(e){}})();
$("adLink").href="https://wa.me/201067816535?text="+encodeURIComponent("عايز أعلن في سكة");
(()=>{let cat="all",open=false;const cs=[...document.querySelectorAll(".svc")],mb=$("moreSvc");function ap(){let n=0;cs.forEach(c=>{const ok=cat==="all"?(open||n<8):c.dataset.cat===cat;if(cat==="all"&&ok)n++;c.hidden=cat==="all"?!ok:!ok});mb.hidden=cat!=="all";mb.textContent=open?"إخفاء الخدمات الإضافية ↑":"شوف كل الخدمات ↓"}document.querySelectorAll("#svcChips .chip").forEach(b=>b.addEventListener("click",()=>{cat=b.dataset.cat;document.querySelectorAll("#svcChips .chip").forEach(x=>x.classList.toggle("on",x===b));ap()}));mb.addEventListener("click",()=>{open=!open;ap()});ap()})();
const MAPQ={"ميكانيكا":"ورشة ميكانيكا سيارات","تكييف":"ورشة تكييف سيارات","فرامل وتوجيه":"ورشة فرامل وتوجيه سيارات","ناقل الحركة":"ورشة فتيس سيارات","رادياتير وتبريد":"ورشة رادياتير سيارات","شكمان وعادم":"ورشة شكمان وعادم سيارات","زيت وصيانة دورية":"مركز تغيير زيت سيارات","بطارية":"محل بطاريات سيارات","عفشة وكاوتش":"ورشة عفشة وكاوتش سيارات","فحص كمبيوتر وفحص قبل الشراء":"مركز فحص كمبيوتر سيارات","تعديلات وأداء":"ورشة تعديلات سيارات","سمكرة ودهان":"ورشة سمكرة ودهان سيارات","غسيل وتلميع":"مغسلة سيارات","تظليل وحماية":"تظليل وحماية سيارات","تنجيد وفرش":"تنجيد سيارات","زجاج":"زجاج سيارات","ونش أو عطل على الطريق":"ونش سيارات","نقل وشحن سيارات":"نقل وشحن سيارات","سائق وتوصيل":"خدمة سائق خاص","تأجير سيارات":"تأجير سيارات","طلب قطعة غيار":"محل قطع غيار سيارات","إكسسوارات وتركيب":"محل إكسسوارات سيارات","إنذار وتتبع":"تركيب أجهزة إنذار وتتبع سيارات","زيوت ومستلزمات":"محل زيوت سيارات","تحويل للغاز الطبيعي":"مركز تحويل سيارات للغاز الطبيعي","بيع أو شراء عربية":"معرض سيارات","تقييم وتسعير":"مركز فحص وتقييم سيارات","تأمين وتراخيص":"ترخيص سيارات","تمويل وتقسيط":"تقسيط سيارات","تخريد وسكراب":"تخريد سيارات","تعليم قيادة":"مدرسة تعليم قيادة"};
document.querySelectorAll(".svc").forEach(b=>b.addEventListener("click",()=>{const q=MAPQ[b.dataset.svc]||b.dataset.svc,u="https://www.google.com/maps/search/"+encodeURIComponent(q+" بالقرب مني");const w=window.open(u,"_blank");if(!w)location.href=u}));
function fillDL(id,arr){const dl=document.getElementById(id);if(!dl)return;dl.innerHTML="";(arr||[]).forEach(v=>{const o=document.createElement("option");o.value=v;dl.append(o)})}
async function rModels(){const m=$("rMake").value;fillDL("rModels",[]);if(!m)return;try{const d=await json("/api/catalog?make="+encodeURIComponent(m));fillDL("rModels",(d.models||[]).map(x=>x.name||x))}catch(e){}}
async function rYears(){const m=$("rMake").value,mo=$("rModel").value.trim();fillDL("rYears",[]);if(!m||!mo)return;try{const d=await json("/api/catalog?make="+encodeURIComponent(m)+"&model="+encodeURIComponent(mo));fillDL("rYears",(d.years||[]).map(String))}catch(e){}}
async function rEngines(){const m=$("rMake").value,mo=$("rModel").value.trim(),y=$("rYear").value;fillDL("rEngines",[]);if(!m||!mo||!y)return;try{const d=await json("/api/catalog?make="+encodeURIComponent(m)+"&model="+encodeURIComponent(mo)+"&year="+encodeURIComponent(y));fillDL("rEngines",d.engines||[])}catch(e){}}
if(document.getElementById("requestForm")){$("rMake").addEventListener("change",()=>{rModels()});$("rModel").addEventListener("change",rYears);$("rModel").addEventListener("blur",rYears);$("rYear").addEventListener("change",rEngines);$("rYear").addEventListener("blur",rEngines);$("rYear").addEventListener("focus",rYears);$("rEngine").addEventListener("focus",rEngines);document.querySelectorAll("#rChips .chip").forEach(c=>c.addEventListener("click",()=>{const t=$("rProblem");t.value=(t.value?t.value.trim()+"، ":"")+c.dataset.t}))}

(function(){var tb=document.getElementById("themeBtn");if(tb)tb.addEventListener("click",function(){var n=document.documentElement.getAttribute("data-theme")==="dark"?"light":"dark";document.documentElement.setAttribute("data-theme",n);try{localStorage.setItem("sekka-theme",n)}catch(e){}})})();
(function(){if(!document.getElementById("stats"))return;json("/api/stats").then(function(d){if(!d||!(d.makes||d.models||d.dtc))return;$("stMakes").textContent=d.makes;$("stModels").textContent=d.models;$("stDtc").textContent=d.dtc;document.getElementById("stats").hidden=false}).catch(function(){})})();
(function(){var qs=new URLSearchParams(location.search).get("q");if(qs&&document.getElementById("aiQuestion")){$("aiQuestion").value=qs.slice(0,800);$("aiQuestion").focus()}})();
(function(){if(!document.getElementById("dtc"))return;
var rep=[];
function addRep(title,lines){rep.push({title:title,lines:lines});drawRep()}
function drawRep(){var L=$("repList");L.innerHTML="";rep.forEach(function(it,i){var r=document.createElement("div");r.className="grow";var sp=document.createElement("span");sp.textContent=it.title;var bt=document.createElement("button");bt.type="button";bt.textContent="حذف";bt.addEventListener("click",function(){rep.splice(i,1);drawRep()});r.append(sp,bt);L.append(r)});$("repHint").hidden=rep.length>0}
function tag(txt,cls){var t=document.createElement("span");t.className="tag "+(cls||"");t.textContent=txt;return t}
function sevCls(s){return s==="عالي"?"high":(s==="متوسط"?"mid":"")}
$("dtcForm").addEventListener("submit",async function(e){e.preventDefault();var q=$("dtcQ").value.trim();var R=$("dtcResults");if(q.length<2){return}R.textContent="جارٍ البحث...";try{var d=await json("/api/dtc?q="+encodeURIComponent(q));R.innerHTML="";if(!d.items||!d.items.length){var n=document.createElement("div");n.className="notice";n.textContent="مفيش نتيجة للكود ده في قاعدة سكة. ممكن يكون كود خاص بالشركة، اسأل الميكانيكي الذكي عنه.";var a=document.createElement("a");a.className="btn";a.style.marginTop="10px";a.href="/ai?q="+encodeURIComponent("إيه معنى كود العطل "+q+"؟");a.textContent="اسأل الميكانيكي";R.append(n,a);return}
d.items.forEach(function(it){var row=document.createElement("div");row.className="dtcrow";var top=document.createElement("div");top.className="top";var c=document.createElement("span");c.className="dtcode";c.textContent=it.code;top.append(c);top.append(it.kind==="generic"?tag("كود عام SAE"):tag("خاص بالشركة المصنّعة","warn"));if(it.severity)top.append(tag("الخطورة: "+it.severity,sevCls(it.severity)));if(it.system)top.append(tag(it.system));var t=document.createElement("div");t.style.fontWeight="700";t.textContent=it.title;row.append(top,t);if(it.symptoms){var sy=document.createElement("div");sy.className="hint";sy.textContent=it.symptoms;row.append(sy)}if(it.kind==="manufacturer"||it.specific){var w=document.createElement("div");w.className="hint";w.textContent="المعنى الدقيق للأكواد الخاصة بيختلف حسب الشركة والموديل.";row.append(w)}if(it.source_name){var so=document.createElement("div");so.className="hint";so.textContent="المصدر: "+it.source_name;row.append(so)}
var br=document.createElement("div");br.className="btnrow";var b1=document.createElement("a");b1.className="btn";b1.href="/ai?q="+encodeURIComponent("عندي كود عطل "+it.code+" ("+it.title+"). إيه الأسباب المحتملة وأبدأ أفحص إزاي؟");b1.textContent="اسأل الميكانيكي عن الكود";var b2=document.createElement("button");b2.type="button";b2.className="btn secondary";b2.textContent="أضف للتقرير";b2.addEventListener("click",function(){addRep(it.code+" — "+it.title,[(it.kind==="generic"?"كود عام SAE":"كود خاص بالشركة"),"الخطورة: "+(it.severity||"-"),"النظام: "+(it.system||"-")])});br.append(b1,b2);row.append(br);R.append(row)})}catch(err){R.textContent=err.message}});
var F={start:{q:"إيه المشكلة اللي بتواجهها؟",o:[["العربية مش بتدور","s1"],["لمبة المحرك (Check Engine) منورة","c1"],["حرارة المحرك عالية","h1"],["صوت أو ضعف في الفرامل","b1"]]},
s1:{q:"لما بتشغّل العربية بيحصل إيه؟",o:[["مفيش حاجة، واللمبات والشاشة مطفية","s2"],["المارش بيلف ضعيف أو بيطقطق","s2"],["المارش بيلف عادي بس المحرك مبيشتغلش","s3"]]},
s2:{r:{t:"غالباً مشكلة بطارية أو توصيلات كهرباء",sev:"منخفض إلى متوسط",c:["اتأكد إن أقطاب البطارية نضيفة ومربوطة كويس.","قيس جهد البطارية والمحرك واقف: لو أقل بكتير من 12.4 فولت تبقى ضعيفة أو فاضية.","جرّب التشغيل بكابلات توصيل من عربية تانية.","لو البطارية سليمة، اطلب فحص المارش والدينامو في ورشة كهرباء."]}},
s3:{q:"في بنزين كفاية في التنك؟",o:[["أيوه فيه بنزين","s4"],["التنك فاضي تقريباً","s5"]]},
s4:{r:{t:"مشكلة في الوقود أو الإشعال أو حساسات التشغيل",sev:"متوسط",c:["اسمع صوت طلمبة البنزين لحظة فتح الكونتاكت (من ناحية التنك).","افحص فيوز وريلاي طلمبة البنزين.","اقرا أكواد الأعطال بجهاز فحص قبل ما تغيّر أي قطعة، لأن السبب ممكن يكون طلمبة أو حساس عمود الكرنك أو شمعات أو فلتر.","لو مفيش جهاز، اطلب كشف كمبيوتر في ورشة."]}},
s5:{r:{t:"نفاد الوقود",sev:"منخفض",c:["ضيف بنزين كفاية (كذا لتر) وجرّب التشغيل.","لو اشتغلت بعد التعبئة، ماتسيبش التنك يفضى تاني لأن الطلمبة بتتسخن."]}},
c1:{q:"لمبة المحرك ثابتة ولا بتفلّش (بتنبض)؟",o:[["بتفلّش","c2"],["ثابتة","c3"]]},
c2:{r:{t:"احتمال مسفاير شديد",sev:"عالي",c:["الوميض غالباً معناه حرق غير منتظم قد يتلف الكتاليزر.","قلل السرعة والحمل، وماتكملش مشاوير طويلة.","روح لأقرب ورشة لقراءة الأكواد (ابحث عن P0300 إلى P0304 في صفحة الأكواد)."]}},
c3:{q:"العربية بتتصرف طبيعي؟",o:[["أيوه طبيعية","c4"],["لا، فيه اهتزاز أو فقد قوة أو دخان","c5"]]},
c4:{r:{t:"عطل بسيط غالباً يحتاج قراءة كود",sev:"منخفض إلى متوسط",c:["اتأكد إن غطاء التنك مقفول كويس، لأن ده من أسباب لمبة المحرك (نظام EVAP).","اقرا الكود بجهاز OBD-II وابحث عنه في صفحة الأكواد.","ماتأجلش الكشف كتير، لأن بعض الأعطال بتزيد استهلاك الوقود أو بتضر الكتاليزر."]}},
c5:{r:{t:"عطل واضح يؤثر على القيادة",sev:"عالي",c:["قلل القيادة لأدنى حد وروح للورشة بسرعة.","لو في دخان كتير أو ريحة حريق أو فقد قوة مفاجئ: اركن واطفي المحرك واطلب ونش."]}},
h1:{q:"إبرة الحرارة في الأحمر أو فيه بخار طالع؟",o:[["أيوه","h2"],["الحرارة عالية بس مفيش بخار","h3"]]},
h2:{r:{t:"سخونة زائدة، خطر على المحرك",sev:"عالي",c:["اركن في مكان آمن واطفي المحرك فوراً.","ماتفتحش غطاء الرادياتير وهو سخن لأن فيه خطر حروق.","استنى لحد ما يبرد وبعدين افحص مستوى مياه التبريد.","لو لسه بتسخن بعد التعبئة، اطلب ونش وماتقودش."]}},
h3:{r:{t:"ارتفاع حرارة يحتاج فحص نظام التبريد",sev:"متوسط إلى عالي",c:["افحص مستوى مياه التبريد بعد ما المحرك يبرد.","اتأكد إن مروحة الرادياتير بتشتغل.","دوّر على تسريب مياه تحت العربية.","اطلب فحص الترموستات وطلمبة المياه."]}},
b1:{q:"إحساس الفرامل عامل إزاي؟",o:[["البدال بينزل لآخره أو الفرامل ضعيفة جداً","b2"],["صوت صفير أو احتكاك مع الفرامل","b3"]]},
b2:{r:{t:"خلل خطير في نظام الفرامل",sev:"عالي جداً",c:["ماتقودش العربية.","اطلب ونش وافحص مستوى زيت الفرامل وتسريباته عند فني."]}},
b3:{r:{t:"غالباً تيل الفرامل خلص أو متسخ",sev:"متوسط",c:["افحص سماكة التيل والدسكات في أقرب وقت.","الصوت المعدني الدائم معناه احتكاك معدن بمعدن، وده بيتلف الدسك."]}}};
var path=[];function draw(k){var B=$("flow");B.innerHTML="";var n=F[k];var step=Math.min(path.length+1,5);var head=document.createElement("div");head.className="flow-head";var meta=document.createElement("div");meta.className="flow-meta";meta.innerHTML='<b>مسار التشخيص</b><span>الخطوة '+step+' · من 5</span>';var track=document.createElement("div");track.className="flow-track";var fill=document.createElement("i");fill.style.width=(Math.min(step,5)*20)+"%";track.append(fill);var actions=document.createElement("div");actions.className="flow-actions";if(path.length){var back=document.createElement("button");back.type="button";back.className="btn secondary";back.textContent="رجوع خطوة";back.addEventListener("click",function(){var prev=path.pop()||"start";draw(prev)});actions.append(back)}var reset=document.createElement("button");reset.type="button";reset.className="btn secondary";reset.textContent="إعادة التشخيص";reset.addEventListener("click",function(){path=[];draw("start")});actions.append(reset);head.append(meta,track,actions);B.append(head);if(n.q){var q=document.createElement("p");q.className="flowq";q.textContent=n.q;var o=document.createElement("div");o.className="flowopts";n.o.forEach(function(x){var b=document.createElement("button");b.type="button";b.textContent=x[0];b.addEventListener("click",function(){path.push(k);draw(x[1])});o.append(b)});B.append(q,o)}else{var r=n.r;var w=document.createElement("div");w.className="flowres";var h=document.createElement("div");h.className="top";h.style.display="flex";h.style.gap="8px";h.style.alignItems="center";var t=document.createElement("b");t.textContent=r.t;h.append(t,tag("الخطورة: "+r.sev,r.sev.indexOf("عالي")>-1?"high":"mid"));var u=document.createElement("ul");r.c.forEach(function(x){var li=document.createElement("li");li.textContent=x;u.append(li)});w.append(h,u);var br=document.createElement("div");br.className="btnrow";var a=document.createElement("button");a.type="button";a.className="btn secondary";a.textContent="أضف للتقرير";a.addEventListener("click",function(){addRep("نتيجة شجرة التشخيص: "+r.t,["الخطورة: "+r.sev].concat(r.c))});var m=document.createElement("a");m.className="btn";m.href="/ai?q="+encodeURIComponent("نتيجة التشخيص المبدئي: "+r.t+". إيه الخطوة الجاية؟");m.textContent="اسأل الميكانيكي";br.append(m,a);w.append(br);B.append(w)}
var nb=document.createElement("div");nb.className="btnrow";nb.style.marginTop="12px";if(path.length){var bk=document.createElement("button");bk.type="button";bk.className="btn secondary";bk.textContent="رجوع";bk.addEventListener("click",function(){draw(path.pop())});nb.append(bk)}if(k!=="start"){var rs=document.createElement("button");rs.type="button";rs.className="btn secondary";rs.textContent="ابدأ من الأول";rs.addEventListener("click",function(){path=[];draw("start")});nb.append(rs)}B.append(nb)}
var SD=[
["engine","بدء التشغيل والمحرك","Starting & engine",
[["nostart","المحرك مش بيدور خالص","Engine won't crank at all"],["slow","المارش بيلف ضعيف","Starter cranks slowly"],["clicks","صوت طقطقة عند التشغيل","Clicking when starting"],["crank","المارش بيلف عادي والمحرك مش بيشتغل","Cranks normally but won't start"],["rough","اهتزاز أو تقطيع في الهادئ","Rough or uneven idle"],["power","ضعف في العزم","Loss of power"],["mil","لمبة المحرك منورة","Check Engine light on"],["stall","المحرك بيفصل فجأة","Engine stalls suddenly"],["knock","طقطقة معدنية من داخل المحرك","Metallic knocking inside the engine",1]],
[["بطارية ضعيفة أو أقطاب مفكوكة","Weak battery or loose terminals",{nostart:3,slow:3,clicks:3},"منخفض","Low",["قيس جهد البطارية والمحرك واقف (حوالي 12.4 فولت أو أكتر يعتبر سليم).","نضّف الأقطاب واربطها كويس.","جرّب التشغيل بكابلات من عربية تانية."],["Measure battery voltage with the engine off (about 12.4 V or more is healthy).","Clean and tighten the terminals.","Try a jump start from another car."]],
["المارش أو توصيلاته","Starter motor or its wiring",{nostart:1,clicks:2,slow:1},"متوسط","Medium",["افحص سلك المارش والمرحل.","اطلب اختبار المارش في ورشة كهرباء."],["Check the starter cable and relay.","Have the starter tested at an auto-electric shop."]],
["مشكلة في وصول الوقود (طلمبة أو فلتر أو ضغط)","Fuel delivery problem (pump, filter or pressure)",{crank:3,stall:2,power:2,rough:1},"متوسط","Medium",["اسمع صوت طلمبة البنزين عند فتح الكونتاكت.","افحص فيوز وريلاي الطلمبة.","اطلب قياس ضغط الوقود."],["Listen for the fuel pump when switching the ignition on.","Check the pump fuse and relay.","Ask for a fuel pressure test."]],
["مشكلة في الإشعال (شمعات أو كويلات)","Ignition problem (spark plugs or coils)",{rough:3,power:2,mil:2,crank:1},"متوسط","Medium",["اقرا أكواد المسفاير (P0300 إلى P0304).","افحص حالة الشمعات والكويلات."],["Read misfire codes (P0300 to P0304).","Inspect the spark plugs and coils."]],
["حساس عمود الكرنك أو الكامات","Crankshaft or camshaft sensor",{crank:2,stall:3,mil:1},"متوسط","Medium",["اقرا الأكواد (P0335 وP0340 مثلاً).","اطلب اختبار الحساس بالجهاز."],["Read codes (for example P0335 and P0340).","Ask for a scanner test of the sensor."]],
["خلل في خليط الهواء والوقود (حساس MAF أو تسريب هواء)","Air-fuel mixture fault (MAF sensor or air leak)",{rough:2,power:2,mil:2,stall:1},"منخفض إلى متوسط","Low to medium",["اقرا أكواد الخليط (P0171 وP0172 مثلاً).","افحص خراطيم السحب وفلتر الهواء."],["Read mixture codes (for example P0171 and P0172).","Inspect intake hoses and the air filter."]],
["مشكلة ميكانيكية داخل المحرك","Internal mechanical engine problem",{knock:3,power:1},"عالي","High",["ماتشغّلش المحرك لو فيه طقطقة معدنية.","اطلب فحص ضغط الأسطوانات وزيت المحرك."],["Do not run the engine if it knocks metallically.","Ask for a cylinder compression test and oil check."]]]],
["brakes","الفرامل","Brakes",
[["squeal","صفير عند الفرملة","Squealing when braking"],["grind","احتكاك معدني عند الفرملة","Metal grinding when braking",1],["soft","الدواسة طرية أو بتنزل لآخرها","Soft pedal or it sinks to the floor",1],["pull","العربية بتشد لناحية عند الفرملة","Car pulls to one side when braking"],["shake","اهتزاز في الدريكسيون عند الفرملة","Steering shakes when braking"],["abs","لمبة ABS أو الفرامل منورة","ABS or brake light on"]],
[["تيل الفرامل مستهلك","Worn brake pads",{squeal:3,grind:3},"متوسط","Medium",["افحص سماكة التيل.","غيّر التيل قبل ما يتلف الدسك."],["Check pad thickness.","Replace the pads before they damage the discs."]],
["دسكات غير مستوية","Warped or uneven discs",{shake:3,grind:1,squeal:1},"متوسط","Medium",["افحص الدسكات وقياس السماكة والتشوه."],["Inspect discs and measure thickness and runout."]],
["هواء أو تسريب أو نقص في زيت الفرامل","Air, leak or low brake fluid",{soft:3,abs:1},"عالي","High",["افحص مستوى زيت الفرامل وأي تسريب.","اطلب تفريغ الهواء من الدائرة.","ماتقودش لو الدواسة بتنزل لآخرها."],["Check brake fluid level and any leak.","Ask for the system to be bled.","Do not drive if the pedal sinks to the floor."]],
["كالبر أو مكبس معلّق","Stuck caliper or piston",{pull:3,squeal:1},"متوسط","Medium",["افحص حركة الكالبر والجلب.","قارن حرارة العجل بعد مشوار."],["Check caliper and slide pin movement.","Compare wheel temperature after a drive."]],
["حساس أو وحدة ABS","ABS sensor or control unit",{abs:3},"متوسط","Medium",["اقرا أكواد ABS بجهاز مناسب.","افحص حساسات سرعة العجل وتوصيلاتها."],["Read ABS codes with a suitable scanner.","Check wheel speed sensors and wiring."]]]],
["cooling","التبريد والحرارة","Cooling & temperature",
[["hot","إبرة الحرارة عالية","Temperature needle high",1],["steam","بخار من الكبوت","Steam from the hood",1],["loss","نقص مياه التبريد","Coolant level dropping"],["fan","مروحة الرادياتير مش بتشتغل","Radiator fan not running"],["heater","الهيتر مش بيسخن","Heater not warming"],["sweet","ريحة حلوة","Sweet smell"]],
[["نقص مياه أو تسريب","Low coolant or a leak",{hot:2,steam:3,loss:3,sweet:2},"عالي","High",["افحص المستوى بعد ما المحرك يبرد.","دوّر على تسريب تحت العربية وعلى الخراطيم."],["Check the level after the engine cools.","Look for leaks under the car and at the hoses."]],
["ترموستات معلّق","Stuck thermostat",{hot:3,heater:1},"متوسط","Medium",["اطلب فحص الترموستات."],["Ask for a thermostat check."]],
["مروحة الرادياتير","Radiator fan",{fan:3,hot:2},"متوسط","Medium",["افحص الفيوز والريلاي وحساس الحرارة."],["Check the fuse, relay and temperature sensor."]],
["طلمبة المياه","Water pump",{hot:2,loss:1,steam:1},"عالي","High",["اسمع صوت أو شوف تسريب من ناحية الطلمبة."],["Listen for noise or look for a leak at the pump."]],
["رادياتير أو مجاري مسدودة","Blocked radiator or passages",{hot:2,heater:1},"متوسط","Medium",["اطلب فحص وتنظيف دورة التبريد."],["Ask for a cooling system check and flush."]]]],
["ac","التكييف","Air conditioning",
[["warm","التكييف مش بيبرد","A/C is not cooling"],["weak","التبريد ضعيف","Weak cooling"],["noise","صوت من الكمبروسر","Compressor noise"],["smell","ريحة كريهة","Bad smell"],["cycle","الكمبروسر بيفصل ويشتغل بسرعة","Compressor cycles on and off quickly"],["water","مياه داخل العربية","Water inside the cabin"]],
[["نقص غاز أو تسريب","Low refrigerant or a leak",{warm:2,weak:3,cycle:3},"منخفض","Low",["اطلب فحص ضغط الغاز وتسريبه قبل التعبئة."],["Ask for a pressure and leak check before refilling."]],
["الكمبروسر أو الكلتش","Compressor or clutch",{warm:3,noise:3},"متوسط","Medium",["افحص اشتغال الكلتش واختبار الكمبروسر."],["Check clutch engagement and test the compressor."]],
["فلتر المكيف أو عفن","Cabin filter or mold",{smell:3,weak:1},"منخفض","Low",["غيّر فلتر المكيف ونضّف المبخر."],["Replace the cabin filter and clean the evaporator."]],
["تصريف المبخر مسدود","Blocked evaporator drain",{water:3,smell:1},"منخفض","Low",["نضّف خرطوم التصريف."],["Clear the drain hose."]],
["مروحة التبريد أو الكوندنسر","Cooling fan or condenser",{weak:2,warm:1},"متوسط","Medium",["اتأكد إن المروحة بتشتغل مع التكييف ونضّف الكوندنسر."],["Make sure the fan runs with the A/C and clean the condenser."]]]],
["trans","ناقل الحركة","Transmission",
[["slip","الفتيس بيزحلق","Transmission slips"],["jerk","تعشيق عنيف","Harsh shifting"],["noise","صوت أزيز من الفتيس","Whining from the gearbox"],["delay","تأخر في التعشيق","Delayed engagement"],["leak","تسريب زيت أحمر","Red fluid leak"],["clutch","الدبرياج بيزحلق أو عالي","Clutch slips or engages high"]],
[["حالة أو مستوى زيت الفتيس","Gearbox fluid level or condition",{slip:2,jerk:2,delay:2,leak:2},"متوسط","Medium",["افحص المستوى واللون حسب كتيب العربية."],["Check level and colour as per the owner's manual."]],
["تسريب في الفتيس","Gearbox leak",{leak:3,slip:1},"متوسط","Medium",["حدّد مكان التسريب واطلب إصلاحه بسرعة."],["Locate the leak and have it repaired soon."]],
["دبرياج مستهلك","Worn clutch",{clutch:3,slip:1},"متوسط","Medium",["اطلب فحص الدبرياج والفلايول."],["Ask for a clutch and flywheel check."]],
["حساسات أو سولينويد التحكم","Sensors or control solenoids",{jerk:2,delay:2},"متوسط","Medium",["اقرا أكواد الفتيس (P07xx) بجهاز مناسب."],["Read transmission codes (P07xx) with a suitable scanner."]],
["مشكلة ميكانيكية داخل الفتيس","Internal gearbox problem",{noise:3,slip:2},"عالي","High",["اطلب فحص متخصص قبل ما العطل يزيد."],["Ask a specialist to inspect it before it gets worse."]]]],
["steer","التوجيه والعفشة","Steering & suspension",
[["shake","الدريكسيون بيهتز","Steering wheel shakes"],["pull","العربية بتشد لناحية","Car pulls to one side"],["knock","خبط من العفشة","Knocking from the suspension"],["hard","الدريكسيون تقيل","Heavy steering"],["noise","صرير عند اللف","Squeak when turning"]],
[["ترصيص أو زوايا العجل","Wheel balance or alignment",{shake:2,pull:3},"منخفض","Low",["اعمل ترصيص وضبط زوايا."],["Have the wheels balanced and aligned."]],
["كاوتش مستهلك أو ضغط غير متساوي","Worn tires or uneven pressure",{shake:2,pull:2},"منخفض","Low",["قيس الضغط وافحص تآكل الكاوتش."],["Measure pressure and inspect tire wear."]],
["مساعدات وجلب","Shocks and bushings",{knock:3},"متوسط","Medium",["افحص المساعدات والجلب والمقصات."],["Inspect shocks, bushings and control arms."]],
["طلمبة أو زيت باور","Power steering pump or fluid",{hard:3,noise:2},"متوسط","Medium",["افحص مستوى الزيت وصوت الطلمبة."],["Check fluid level and pump noise."]],
["كراسي أو مقصات","Ball joints or control arms",{knock:2,noise:1},"متوسط","Medium",["اطلب فحص الخلوص في العفشة."],["Ask for a suspension play check."]]]],
["elec","الكهرباء","Electrical",
[["batt","لمبة البطارية منورة","Battery light on"],["dim","الإضاءة ضعيفة","Dim lights"],["drain","البطارية بتفضى بعد يوم","Battery drains overnight"],["fuse","فيوز بيحرق","A fuse keeps blowing"],["window","أجهزة كهربا مش شغالة","Electrical devices not working"],["flick","لمبات بتومض","Flickering lights"]],
[["الدينامو أو السير","Alternator or belt",{batt:3,dim:2},"متوسط","Medium",["قيس شحن الدينامو والمحرك شغال (حوالي 13.5 إلى 14.5 فولت).","افحص السير."],["Measure alternator output with the engine running (about 13.5 to 14.5 V).","Inspect the belt."]],
["بطارية قديمة","Aging battery",{drain:2,dim:1,batt:1},"منخفض","Low",["اطلب اختبار حمل للبطارية."],["Ask for a battery load test."]],
["تسريب تيار","Parasitic drain",{drain:3,fuse:1},"متوسط","Medium",["اطلب قياس تسريب التيار بعد إطفاء العربية."],["Ask for a parasitic drain test with the car off."]],
["فيوزات أو توصيلات","Fuses or wiring",{fuse:3,window:2,flick:1},"متوسط","Medium",["افحص الفيوزات والتوصيلات والتأريض."],["Check fuses, connectors and grounds."]],
["أقطاب مفكوكة أو تأريض ضعيف","Loose terminals or poor ground",{flick:2,dim:1},"منخفض","Low",["اربط الأقطاب ونضّف نقاط التأريض."],["Tighten the terminals and clean ground points."]]]],
["fuel","الوقود والعادم","Fuel & exhaust",
[["fsmell","ريحة بنزين","Fuel smell",1],["cons","استهلاك وقود عالي","High fuel consumption"],["black","دخان أسود من العادم","Black exhaust smoke"],["white","دخان أبيض كتير","Heavy white smoke"],["loud","صوت عادم عالي","Loud exhaust"],["egg","ريحة بيض فاسد","Rotten egg smell"]],
[["تسريب وقود","Fuel leak",{fsmell:3},"عالي","High",["اطفي المحرك وابعد عن أي مصدر شرارة.","اطلب ونش وفحص فوري."],["Switch off and keep away from sparks.","Call a tow and have it inspected immediately."]],
["خليط غني أو حساسات","Rich mixture or sensors",{cons:3,black:3},"متوسط","Medium",["اقرا أكواد الخليط والأكسجين.","افحص فلتر الهواء والبخاخات."],["Read mixture and oxygen codes.","Check the air filter and injectors."]],
["حرق زيت أو مياه تبريد","Burning oil or coolant",{white:3},"عالي","High",["افحص مستوى الزيت والمياه.","الدخان الأبيض الكتير مع نقص المياه ممكن يشير لمشكلة في الجوان، اطلب فحص."],["Check oil and coolant levels.","Heavy white smoke with coolant loss can point to a head gasket issue; ask for an inspection."]],
["عادم مخروق","Exhaust leak",{loud:3},"منخفض","Low",["افحص الشكمان والوصلات."],["Inspect the exhaust pipe and joints."]],
["الكتاليزر","Catalytic converter",{egg:3,cons:1},"متوسط","Medium",["اقرا أكواد كفاءة الكتاليزر (P0420)."],["Read catalyst efficiency codes (P0420)."]]]]
];
var W={step:1,car:"",sys:null,sel:{}};
function L(a,e){return document.documentElement.lang==="en"?e:a}
function wiz(){var B=$("wiz");B.innerHTML="";var h=document.createElement("div");h.className="hint";h.textContent=L("الخطوة ","Step ")+W.step+L(" من 4"," of 4");B.append(h);
function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function nav(back){var r=el("div","btnrow");r.style.marginTop="12px";if(back){var b=el("button","btn secondary",L("رجوع","Back"));b.type="button";b.addEventListener("click",function(){W.step--;wiz()});r.append(b)}return r}
if(W.step===1){var lb=el("label",null,L("بيانات السيارة (اختياري)","Car details (optional)"));var inp=el("input");inp.id="wizCar";inp.maxLength=120;inp.value=W.car;inp.placeholder=L("مثال: Kia Cerato 2019 1.6","e.g. Kia Cerato 2019 1.6");lb.append(inp);B.append(lb);var r=nav(false);var nx=el("button","btn",L("التالي","Next"));nx.type="button";nx.addEventListener("click",function(){W.car=$("wizCar").value;W.step=2;wiz()});r.append(nx);B.append(r)}
else if(W.step===2){B.append(el("p","flowq",L("إيه النظام اللي فيه المشكلة؟","Which system has the problem?")));var o=el("div","flowopts");SD.forEach(function(s,i){var b=el("button",null,L(s[1],s[2]));b.type="button";b.addEventListener("click",function(){W.sys=i;W.sel={};W.step=3;wiz()});o.append(b)});B.append(o);B.append(nav(true))}
else if(W.step===3){var s=SD[W.sys];B.append(el("p","flowq",L("اختار الأعراض اللي بتظهر (واحد أو أكتر)","Select the symptoms you notice (one or more)")));var g=el("div","flowopts");s[3].forEach(function(sy){var l=el("label","grow");l.style.cursor="pointer";var c=document.createElement("input");c.type="checkbox";c.checked=!!W.sel[sy[0]];c.addEventListener("change",function(){W.sel[sy[0]]=c.checked});var t=el("span",null,L(sy[1],sy[2]));l.append(c,t);g.append(l)});B.append(g);var r2=nav(true);var go=el("button","btn",L("حلّل الأعراض","Analyze"));go.type="button";go.addEventListener("click",function(){if(!Object.keys(W.sel).some(function(k){return W.sel[k]})){go.textContent=L("اختار عَرَض واحد على الأقل","Select at least one symptom");return}W.step=4;wiz()});r2.append(go);B.append(r2)}
else{var S=SD[W.sys];var picked=S[3].filter(function(sy){return W.sel[sy[0]]});var danger=picked.some(function(sy){return sy[3]});if(danger){var w=el("div","notice",L("تحذير: من الأعراض اللي اخترتها ما يشير لحالة خطرة. قف في مكان آمن ولا تواصل القيادة، واطلب مساعدة أو ونش.","Warning: some of the symptoms you chose may indicate a dangerous condition. Stop somewhere safe, do not keep driving, and ask for help or a tow."));w.setAttribute("role","alert");B.append(w)}
var ranked=S[4].map(function(c){var sc=0,mx=0;for(var k in c[2]){mx+=c[2][k];if(W.sel[k])sc+=c[2][k]}return {c:c,sc:sc,mx:mx}}).filter(function(x){return x.sc>0}).sort(function(a,b){return (b.sc/b.mx)-(a.sc/a.mx)||b.sc-a.sc});
B.append(el("p","flowq",L("الاحتمالات مرتبة حسب الأولوية","Possibilities ranked by priority")));
if(!ranked.length){B.append(el("div","notice",L("الأعراض دي مش كفاية لترشيح سبب. اسأل الميكانيكي الذكي أو اطلب فحص.","These symptoms are not enough to suggest a cause. Ask the AI mechanic or request an inspection.")))}
var lines=[];ranked.forEach(function(x,i){var c=x.c,ratio=x.sc/x.mx;var lv=ratio>=0.66?L("مرتفع","High"):(ratio>=0.34?L("متوسط","Medium"):L("منخفض","Low"));var row=el("div","dtcrow");var top=el("div","top");top.append(el("b",null,(i+1)+". "+L(c[0],c[1])));top.append(el("span","tag",L("احتمال ","Likelihood ")+lv));top.append(el("span","tag "+((c[3]==="عالي")?"high":"mid"),L("الخطورة: ","Severity: ")+L(c[3],c[4])));row.append(top);row.append(el("div","hint",L("اختبارات مقترحة:","Suggested checks:")));var ul=el("ul");ul.style.margin="0";ul.style.paddingInlineStart="22px";(document.documentElement.lang==="en"?c[6]:c[5]).forEach(function(t){ul.append(el("li",null,t))});row.append(ul);B.append(row);lines.push(L(c[0],c[1])+" ("+L("احتمال ","likelihood ")+lv+")")});
B.append(el("div","hint",L("درجة الثقة: عامة. دي قاعدة إرشادية عامة من سكة مش مرتبطة بسيارتك بالتحديد، والتأكيد بيكون بقراءة الأكواد أو الفحص عند فني.","Confidence: general. This is Sekka's generic rule base, not specific to your exact car; confirm by reading codes or a technician's inspection.")));
var br=el("div","btnrow");br.style.marginTop="12px";var q=(W.car?W.car+". ":"")+L("النظام: ","System: ")+L(S[1],S[2])+". "+L("الأعراض: ","Symptoms: ")+picked.map(function(sy){return L(sy[1],sy[2])}).join(", ")+".";var a=el("a","btn",L("اسأل الميكانيكي بالتفاصيل دي","Ask the mechanic with these details"));a.href="/ai?q="+encodeURIComponent(q);var d=el("a","btn secondary",L("دوّر على الأكواد","Look up codes"));d.href="/search";var ad=el("button","btn secondary",L("أضف للتقرير","Add to report"));ad.type="button";ad.addEventListener("click",function(){addRep(L("تشخيص ذكي: ","Smart diagnosis: ")+L(S[1],S[2]),[q].concat(lines))});br.append(a,d,ad);B.append(br);B.append(nav(true));var rs=el("button","btn secondary",L("ابدأ تشخيص جديد","New diagnosis"));rs.type="button";rs.style.marginTop="8px";rs.addEventListener("click",function(){W={step:1,car:"",sys:null,sel:{}};wiz()});B.append(rs)}}
new MutationObserver(function(){wiz()}).observe(document.documentElement,{attributes:true,attributeFilter:["lang"]});
wiz();
draw("start");
$("repClear").addEventListener("click",function(){rep=[];drawRep()});
$("repPrint").addEventListener("click",function(){if(!rep.length){$("repHint").textContent="ضيف نتيجة واحدة على الأقل للتقرير.";$("repHint").hidden=false;return}var w=document.getElementById("printWrap");if(!w){w=document.createElement("div");w.id="printWrap";w.style.display="none";document.body.append(w)}w.innerHTML="";var h=document.createElement("h1");h.textContent="تقرير تشخيص مبدئي — سكة";var m=document.createElement("div");m.textContent="التاريخ: "+new Date().toLocaleDateString("ar-EG")+"  |  السيارة: "+($("repCar").value||"غير محددة");w.append(h,m);rep.forEach(function(it){var d=document.createElement("div");d.className="pi";var t=document.createElement("b");t.textContent=it.title;d.append(t);it.lines.forEach(function(l){var p=document.createElement("div");p.textContent="• "+l;d.append(p)});w.append(d)});var f=document.createElement("p");f.textContent="هذا التقرير إرشاد مبدئي فقط وليس بديلاً عن الفحص الفني بالجهاز. الأكواد الخاصة بالشركات تختلف حسب الموديل.";w.append(f);document.body.classList.add("printing");window.print();setTimeout(function(){document.body.classList.remove("printing")},500)});
drawRep()})();

(function(){if(!document.getElementById("planner"))return;
var IT=[["زيت وفلتر المحرك",5000,"كم"],["فلتر الهواء",15000,"كم"],["فلتر البنزين",30000,"كم"],["شمعات الإشعال",30000,"كم"],["تيل الفرامل (فحص)",10000,"كم"],["زيت الفتيس (فحص)",40000,"كم"],["مياه التبريد (فحص)",20000,"كم"],["سائل الفرامل",40000,"كم"]];
var R=$("plRows");IT.forEach(function(it,i){var l=document.createElement("label");l.textContent=it[0]+" (كل "+it[1]+" كم أو أقل حسب الدليل)";var inp=document.createElement("input");inp.type="number";inp.min="0";inp.id="pl"+i;inp.placeholder="آخر مرة عند كم؟";l.append(inp);R.append(l)});
$("plGo").addEventListener("click",function(){var cur=Number($("plCur").value);var O=$("plOut");O.innerHTML="";if(!cur){$("plNote").textContent="اكتب قراءة العداد الحالية.";return}$("plNote").textContent="";IT.forEach(function(it,i){var v=$("pl"+i).value;var row=document.createElement("div");row.className="dtcrow";var top=document.createElement("div");top.className="top";var b=document.createElement("b");b.textContent=it[0];top.append(b);var t=document.createElement("span");var note=document.createElement("div");note.className="hint";if(v===""){t.className="tag warn";t.textContent="مفيش بيانات";note.textContent="مش عارف آخر مرة؟ الأفضل تفحصه الآن."}else{var due=Number(v)+it[1];var left=due-cur;if(left<=0){t.className="tag high";t.textContent="متأخر";note.textContent="كان مفروض يتعمل عند "+due+" كم. اتأخر "+(-left)+" كم."}else if(left<=1000){t.className="tag mid";t.textContent="قريب";note.textContent="موعده عند "+due+" كم، فاضل "+left+" كم."}else{t.className="tag";t.textContent="سليم";note.textContent="الموعد التقريبي عند "+due+" كم، فاضل "+left+" كم."}}top.append(t);row.append(top,note);O.append(row)});var h=document.createElement("div");h.className="hint";h.textContent="الأرقام فواصل عامة تقريبية. فاصل عربيتك الدقيق مكتوب في كتيب المالك وبيختلف حسب الموديل ونوع الزيت وظروف القيادة.";O.append(h)})})();

(function(){if(!document.getElementById("libForm"))return;var kind="",timer=0,off=0;
function skel(O){O.innerHTML="";for(var i=0;i<3;i++){var d=document.createElement("div");d.className="dtcrow skel";d.style.height="74px";O.append(d)}}
async function go(more){var O=$("libOut");if(!more){off=0;skel(O)}else{var mb=O.querySelector(".morebtn");if(mb)mb.remove()}try{var d=await json("/api/library?q="+encodeURIComponent($("libQ").value.trim())+"&kind="+encodeURIComponent(kind)+"&offset="+off);if(!more)O.innerHTML="";if(!more&&(!d.items||!d.items.length)){var n=document.createElement("div");n.className="notice";n.textContent="لسه مفيش كتالوجات مطابقة. الفهرس بيتحدّث من مصادر مرخّصة، وجرّب كلمة تانية.";O.append(n);return}
d.items.forEach(function(it){var row=document.createElement("div");row.className="dtcrow";var top=document.createElement("div");top.className="top";var t=document.createElement("b");t.textContent=it.title;top.append(t);var kt=document.createElement("span");kt.className="tag";kt.textContent=(d.kinds&&d.kinds[it.kind])||"أخرى";top.append(kt);row.append(top);var meta=[it.make,it.model,(it.year_from||it.year_to)?((it.year_from||"")+(it.year_to&&it.year_to!==it.year_from?" - "+it.year_to:"")):""].filter(Boolean).join(" · ");if(meta){var m=document.createElement("div");m.className="hint";m.textContent=meta;row.append(m)}if(it.description){var ds=document.createElement("div");ds.textContent=it.description;row.append(ds)}var so=document.createElement("div");so.className="hint";so.textContent="المصدر: "+it.source_name+(it.license_note?" · "+it.license_note:"");row.append(so);if(it.source_url){var a=document.createElement("a");a.className="btn secondary";a.href=it.source_url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="فتح من المصدر";row.append(a)}O.append(row)});off+=d.items.length;if(d.items.length>=40){var mo=document.createElement("button");mo.type="button";mo.className="btn secondary morebtn";mo.textContent="عرض المزيد";mo.addEventListener("click",function(){go(true)});O.append(mo)}}catch(e){O.innerHTML="";var er=document.createElement("div");er.className="notice";er.textContent=e.message;var rb=document.createElement("button");rb.type="button";rb.className="btn secondary";rb.textContent="إعادة المحاولة";rb.addEventListener("click",function(){go()});O.append(er,rb)}}
$("libForm").addEventListener("submit",function(e){e.preventDefault();go()});
$("libQ").addEventListener("input",function(){clearTimeout(timer);timer=setTimeout(go,350)});
document.querySelectorAll("#libKinds .chip").forEach(function(c){c.addEventListener("click",function(){kind=c.dataset.k;document.querySelectorAll("#libKinds .chip").forEach(function(x){x.classList.toggle("on",x===c)});go()})});
go()})();
(function(){if(!document.getElementById("srchForm"))return;
function link(href,txt,sub){var a=document.createElement("a");a.href=href;a.className="dtcrow";a.style.textDecoration="none";var b=document.createElement("b");b.textContent=txt;a.append(b);if(sub){var d=document.createElement("div");d.className="hint";d.textContent=sub;a.append(d)}return a}
function head(t){var h=document.createElement("h3");h.textContent=t;h.style.margin="10px 0 0";return h}
async function go(q){var O=$("srchOut");if(q.length<2)return;O.textContent="جارٍ البحث...";try{var d=await json("/api/search?q="+encodeURIComponent(q));O.innerHTML="";var any=false;if(d.dtc&&d.dtc.length){any=true;O.append(head("أكواد الأعطال"));d.dtc.forEach(function(x){O.append(link("/dtc?q="+encodeURIComponent(x.code),x.code+" — "+x.title,x.severity?"الخطورة: "+x.severity:""))})}if(d.vehicles&&d.vehicles.length){any=true;O.append(head("السيارات"));d.vehicles.forEach(function(x){O.append(link("/request?make="+encodeURIComponent(x.make)+"&model="+encodeURIComponent(x.model),x.make+" "+x.model,"اطلب خدمة لهذه السيارة"))})}if(d.guides&&d.guides.length){any=true;O.append(head("المقالات"));d.guides.forEach(function(x){O.append(link("/guides/"+x.slug,x.title,""))})}if(!any){var n=document.createElement("div");n.className="notice";n.textContent="مفيش نتايج. جرب كلمة تانية أو اسأل الميكانيكي الذكي.";O.append(n)}}catch(e){O.textContent=e.message}}
$("srchForm").addEventListener("submit",function(e){e.preventDefault();go($("srchQ").value.trim())});
var q0=new URLSearchParams(location.search).get("q");if(q0){$("srchQ").value=q0;go(q0)}
$("vinForm").addEventListener("submit",async function(e){e.preventDefault();var O=$("vinOut");O.textContent="جارٍ الفك...";try{var d=await json("/api/vin?vin="+encodeURIComponent($("vinQ").value.trim()));O.innerHTML="";var row=document.createElement("div");row.className="dtcrow";[["الماركة",d.make],["الموديل",d.model],["السنة",d.year],["المحرك",d.engine],["نوع الهيكل",d.body],["بلد الصنع",d.country]].forEach(function(p){if(!p[1])return;var r=document.createElement("div");r.textContent=p[0]+": "+p[1];row.append(r)});var s=document.createElement("div");s.className="hint";s.textContent="المصدر: "+d.source+". راجع البيانات مع الرخصة.";row.append(s);var a=document.createElement("a");a.className="btn";a.href="/request?make="+encodeURIComponent(d.make||"")+"&model="+encodeURIComponent(d.model||"")+"&year="+encodeURIComponent(d.year||"");a.textContent="اطلب خدمة لهذه السيارة";row.append(a);O.append(row)}catch(err){O.textContent=err.message}})})();
(function(){var q=new URLSearchParams(location.search).get("q");if(q&&document.getElementById("dtcQ")){$("dtcQ").value=q.slice(0,60);$("dtcForm").requestSubmit()}})();
loadMakes().then(()=>{if(!document.getElementById("requestForm"))return;rModels();const q=new URLSearchParams(location.search);const f=document.getElementById("requestForm");const sv=f.elements["service"];if(q.get("service")&&sv){[...sv.options].forEach(o=>{if(o.value===q.get("service")||o.text===q.get("service"))sv.value=o.value})}if(q.get("make"))$("rMake").value=q.get("make");if(q.get("model"))$("rModel").value=q.get("model");if(q.get("year"))$("rYear").value=q.get("year");if(q.get("engine"))$("rEngine").value=q.get("engine");rYears();rEngines()});
({"#services":"/services","#request":"/request","#catalog":"/catalog","#ai":"/ai","#garage":"/garage","#emergency":"/emergency","#guide":"/guide","#tools":"/tools"})[location.hash]&&location.replace(({"#services":"/services","#request":"/request","#catalog":"/catalog","#ai":"/ai","#garage":"/garage","#emergency":"/emergency","#guide":"/guide","#tools":"/tools"})[location.hash]);
const gnum=x=>Math.round(x).toLocaleString("ar-EG");let gdb={rem:[],exp:[]};try{gdb=Object.assign(gdb,JSON.parse(localStorage.getItem("sekka-garage")||"{}"))}catch(e){}
function gdraw(){["rem","exp"].forEach(k=>{$("g-"+k).replaceChildren(...gdb[k].map((r,i)=>{const d=document.createElement("div");d.className="grow";const t=document.createElement("span");let x=r[0]+" · ";if(k==="rem"){const n=Math.round((new Date(r[1]+"T00:00")-new Date().setHours(0,0,0,0))/864e5);x+=n<0?"فات ميعاده":n===0?"النهارده":"باقي "+gnum(n)+" يوم"}else x+=gnum(r[1])+" جنيه";t.textContent=x;const b=document.createElement("button");b.textContent="امسح";b.onclick=()=>{gdb[k].splice(i,1);gsave()};d.append(t,b);return d}))});$("g-total").textContent="الإجمالي: "+gnum(gdb.exp.reduce((a,r)=>a+(+r[1]||0),0))+" جنيه"}
function gsave(){try{localStorage.setItem("sekka-garage",JSON.stringify(gdb))}catch(e){}gdraw();nCheck()}
document.querySelectorAll("form.glog").forEach(f=>f.addEventListener("submit",e=>{e.preventDefault();const i=f.querySelectorAll("input");gdb[f.dataset.k].push([i[0].value.trim(),i[1].value]);f.reset();gsave()}));gdraw();
const NK="sekka-notified";let nsent={};try{nsent=JSON.parse(localStorage.getItem(NK)||"{}")}catch(e){}
const nSupported=()=>"Notification" in window;
const nOn=()=>nSupported()&&Notification.permission==="granted"&&localStorage.getItem("sekka-notif")==="1";
async function nShow(title,body,tag){try{if("serviceWorker" in navigator){const r=await navigator.serviceWorker.getRegistration();if(r){await r.showNotification(title,{body:body,tag:tag,icon:"/logo.svg",lang:"ar",dir:"rtl"});return}}new Notification(title,{body:body,tag:tag,icon:"/logo.svg",dir:"rtl"})}catch(e){}}
function nCheck(){if(!nOn())return;const t0=new Date().setHours(0,0,0,0),today=new Date().toLocaleDateString("en-CA");let ch=false;if(Object.keys(nsent).length>300)nsent={};gdb.rem.forEach(r=>{const n=Math.round((new Date(r[1]+"T00:00")-t0)/864e5);if(n>1)return;const key=r[0]+"|"+r[1]+"|"+(n<0?"late":today);if(nsent[key])return;nsent[key]=1;ch=true;nShow("تذكير من سكة",r[0]+" — "+(n<0?"فات ميعاده":n===0?"النهارده":"بكرة"),key)});if(ch)try{localStorage.setItem(NK,JSON.stringify(nsent))}catch(e){}}
function nUI(){const b=$("nBtn");if(!nSupported()){b.hidden=true;$("nStatus").textContent="المتصفح ده مبيدعمش الإشعارات.";return}if(Notification.permission==="denied"){b.hidden=true;$("nStatus").textContent="الإشعارات محظورة. فعّلها من إعدادات الموقع في المتصفح.";return}b.textContent=nOn()?"وقّف الإشعارات":"فعّل الإشعارات";$("nStatus").textContent=nOn()?"الإشعارات شغالة":""}
async function nReg(){try{if("serviceWorker" in navigator){await navigator.serviceWorker.register("/sw.js");await navigator.serviceWorker.ready}}catch(e){}}
$("nBtn").addEventListener("click",async()=>{if(nOn()){localStorage.setItem("sekka-notif","0");nUI();return}try{const p=await Notification.requestPermission();if(p==="granted"){localStorage.setItem("sekka-notif","1");await nReg();nUI();nShow("سكة","الإشعارات اشتغلت. هننبّهك بمواعيد تذكيراتك.","sekka-test");nCheck()}else nUI()}catch(e){nUI()}});
nUI();if(nOn()){nReg().then(nCheck);setInterval(nCheck,18e5)}
function gcalc(){const v=i=>+$(i).value||0;$("g-trip").textContent="البنزين تقريباً: "+gnum(v("g-km")*v("g-l100")/100*v("g-pr"))+" جنيه";const y=v("g-yr")||1;$("g-inst").textContent="القسط تقريباً: "+gnum(v("g-am")*(1+v("g-ir")/100*y)/(y*12))+" جنيه في الشهر"}
["g-km","g-l100","g-pr","g-am","g-ir","g-yr"].forEach(i=>$(i).addEventListener("input",gcalc));gcalc();

// SEKKA bilingual interface: keeps the existing Arabic workflow and adds a persistent English LTR mode.
(function(){
 const dict={
 "الرئيسية":"Home","الخدمات":"Services","بيانات السيارات":"Vehicle data","الميكانيكي الذكي":"AI mechanic","أكواد الأعطال":"Fault codes","جراجي":"My garage","طوارئ":"Emergency","دليل الأعطال":"Fault guide","حاسبات":"Calculators","اطلب خدمة":"Request service",
 "كتالوج السيارات":"Vehicle catalog","ابحث عن بيانات سيارتك":"Find your vehicle data","اختيار الماركة يحمّل الموديلات والسنوات المتاحة من قاعدة البيانات.":"Select a make to load available models and years from the database.",
 "الماركة":"Make","الموديل":"Model","سنة الصنع":"Model year","المحرك / الفئة":"Engine / trim","اعرض بيانات السيارة":"View vehicle data","بحث سريع (اختياري)":"Quick search (optional)",
 "مساعد ذكي":"Smart assistant","اسأل الميكانيكي":"Ask the mechanic","بيانات السيارة (اختياري)":"Vehicle details (optional)","إرسال":"Send","محادثة جديدة":"New conversation",
 "أكواد الأعطال والتشخيص":"Fault codes & diagnostics","ابحث بكود العطل":"Search by fault code","شجرة التشخيص التفاعلية":"Interactive diagnostic flow","تقرير تشخيص للطباعة / PDF":"Diagnostic report / PDF","اطبع / احفظ PDF":"Print / Save PDF","مسح التقرير":"Clear report",
 "التذكيرات":"Reminders","الصيانة والمصاريف":"Maintenance & expenses","فعّل الإشعارات":"Enable notifications","طلب خدمة":"Service request","الاسم":"Name","رقم الموبايل":"Phone number","الخدمة المطلوبة":"Requested service","المنطقة / العنوان":"Area / address","وصف المشكلة (اختياري)":"Problem description (optional)","احفظ وجهّز الطلب":"Save and prepare request",
 "ابحث عن سيارتك":"Find your car","الكل":"All","صيانة وإصلاح":"Repair & maintenance","عناية ومظهر":"Care & appearance","طوارئ ونقل":"Roadside & transport","قطع وإكسسوارات":"Parts & accessories","بيع وأوراق":"Sales & paperwork",
 "أرقام الطوارئ":"Emergency numbers","الإسعاف":"Ambulance","الشرطة":"Police","المطافي":"Fire service","حاسب تكلفة المشوار":"Trip cost calculator",
 "المواصفات الفنية":"Technical specifications","جدول الصيانة":"Maintenance schedule","مكونات وأنظمة السيارة":"Vehicle systems & components","بحث":"Search","رجوع خطوة":"Back one step","إعادة التشخيص":"Restart diagnosis","مسار التشخيص":"Diagnostic flow","الخطوة ":"Step ",
 "إيه المشكلة اللي بتواجهها؟":"What problem are you experiencing?",
 "العربية مش بتدور":"The car won't start","لمبة المحرك (Check Engine) منورة":"Check Engine light is on","حرارة المحرك عالية":"Engine overheating","صوت أو ضعف في الفرامل":"Brake noise or weak braking",
 "لما بتشغّل العربية بيحصل إيه؟":"What happens when you try to start the car?",
 "مفيش حاجة، واللمبات والشاشة مطفية":"Nothing happens; the lights and display are off","المارش بيلف ضعيف أو بيطقطق":"The starter turns slowly or clicks","المارش بيلف عادي بس المحرك مبيشتغلش":"The starter turns normally but the engine won't start",
 "في بنزين كفاية في التنك؟":"Is there enough fuel in the tank?","أيوه فيه بنزين":"Yes, there is fuel","التنك فاضي تقريباً":"The tank is nearly empty",
 "لمبة المحرك ثابتة ولا بتفلّش (بتنبض)؟":"Is the Check Engine light steady or flashing?","بتفلّش":"Flashing","ثابتة":"Steady",
 "العربية بتتصرف طبيعي؟":"Does the car drive normally?","أيوه طبيعية":"Yes, it feels normal","لا، فيه اهتزاز أو فقد قوة أو دخان":"No; vibration, power loss, or smoke",
 "إبرة الحرارة في الأحمر أو فيه بخار طالع؟":"Is the temperature gauge in the red, or is steam visible?","أيوه":"Yes","الحرارة عالية بس مفيش بخار":"The temperature is high, but there is no steam",
 "إحساس الفرامل عامل إزاي؟":"How do the brakes feel?","البدال بينزل لآخره أو الفرامل ضعيفة جداً":"The pedal sinks to the floor or braking is very weak","صوت صفير أو احتكاك مع الفرامل":"Squealing or grinding while braking",
 "غالباً مشكلة بطارية أو توصيلات كهرباء":"Likely battery or electrical connection issue",
 "مشكلة في الوقود أو الإشعال أو حساسات التشغيل":"Possible fuel, ignition, or engine sensor issue","نفاد الوقود":"Out of fuel",
 "احتمال مسفاير شديد":"Possible severe engine misfire","عطل بسيط غالباً يحتاج قراءة كود":"Possible minor fault; read the trouble code",
 "عطل واضح يؤثر على القيادة":"Fault affecting drivability","سخونة زائدة، خطر على المحرك":"Severe overheating; engine damage risk",
 "ارتفاع حرارة يحتاج فحص نظام التبريد":"High temperature; cooling system inspection needed",
 "خلل خطير في نظام الفرامل":"Serious brake system fault","غالباً تيل الفرامل خلص أو متسخ":"Brake pads may be worn or contaminated",
 "أضف للتقرير":"Add to report","نتيجة شجرة التشخيص: ":"Diagnostic flow result: ","الخطورة: ":"Severity: ",
 "سكة | طريقك للصيانة الصح":"SEKKA | Your smarter route to car care","مساعدك في طريق الصيانة":"Your guide to better car care","عربيتك محتاجة صيانة؟":"Does your car need service?","خليك في السكة الصح.":"Stay on the right track.","حدد بيانات سيارتك، اعرف معلوماتها الأساسية، وابعت طلبك بسهولة. سكة بتسهّل التواصل بينك وبين الورشة.":"Select your vehicle, view essential information, and send a service request. SEKKA makes it easier to connect with a workshop.",
 "شوف الخدمات ←":"Explore services ←","سكة لصيانة السيارات":"SEKKA car care","كل اللي يخص عربيتك في مكان واحد":"Everything your car needs, in one place","كتالوج سيارات قابل للتحديث، طلبات صيانة، ومساعد أولي لفهم الأعطال.":"An updatable vehicle catalog, service requests, and an initial assistant to help understand faults.","تصفح الخدمات":"Browse services","بسهولة":"Easy to use","اختيار بيانات السيارة":"Vehicle selection","موصى به":"Recommended","ورش وموردين":"Workshops & suppliers","إعلانات مدفوعة. سكة مش مسؤولة عن جودة الخدمة، اتأكد قبل ما تتعامل.":"Paid listings. SEKKA does not guarantee service quality; verify providers before engaging.",
 "طلبك في دقيقة":"Your request in a minute","املا الفورم وخلاص":"Just fill in the form","من غير تسجيل":"No sign-up required","مفيش حساب ولا اشتراك":"No account or subscription","تواصل على واتساب":"Contact us on WhatsApp","تفاصيل طلبك بضغطة":"Send your request in one tap","اسأل عن أي عطل":"Ask about any fault","خدمات سكة":"SEKKA services","نساعدك في إيه؟":"How can we help?","اختار الخدمة وابعت طلبك، وهنتواصل معاك.":"Choose a service and send your request; we'll get in touch.",
 "ميكانيكا وكهرباء":"Mechanics & electrical","فحص وإصلاح أعطال المحرك والكهرباء.":"Engine and electrical diagnostics and repair.","اطلب الخدمة ←":"Request service ←","تكييف":"Air conditioning","صيانة وشحن وإصلاح تكييف العربية.":"Car A/C servicing, refrigerant recharge, and repair.","فرامل وتوجيه":"Brakes & steering","فحص وتغيير الفرامل ومنظومة التوجيه.":"Brake and steering system inspection and repair.","ناقل الحركة":"Transmission","صيانة وإصلاح الفتيس (أوتوماتيك ومانيوال).":"Automatic and manual transmission service and repair.","رادياتير وتبريد":"Radiator & cooling","تسريب، سخونة، وصيانة نظام التبريد.":"Leaks, overheating, and cooling-system service.","شكمان وعادم":"Exhaust","إصلاح وتغيير الشكمان والعادم.":"Exhaust system repair and replacement.","زيت وصيانة دورية":"Oil & scheduled maintenance","تغيير زيت وفلاتر وفحص دوري.":"Oil and filter changes and routine inspections.","بطاريات":"Batteries","فحص وتغيير بطارية العربية.":"Car battery testing and replacement.","عفشة وكاوتش":"Suspension & tires","تعليق، ميزان، وتغيير كاوتش.":"Suspension, wheel alignment, and tire replacement.","فحص كمبيوتر وقبل الشراء":"Computer diagnostics & pre-purchase inspection","فحص أعطال بالجهاز وفحص عربية مستعملة.":"Diagnostic scans and used-car inspections.","تعديلات وأداء":"Performance upgrades","تعديلات الأداء والتيونينج.":"Performance upgrades and tuning.","سمكرة ودهان":"Bodywork & paint","إصلاح الصدمات والدهان.":"Dent repair and painting.","غسيل وتلميع":"Washing & detailing","غسيل وتنظيف داخلي وتلميع.":"Washing, interior cleaning, and detailing.","تظليل وحماية":"Tinting & protection","تظليل وأفلام حماية ونانو.":"Window tinting, paint-protection films, and nano coatings.","تنجيد وفرش":"Upholstery & interiors","تنجيد وتغيير فرش العربية.":"Upholstery and interior replacement.","زجاج":"Glass","إصلاح أو تغيير زجاج العربية.":"Car glass repair or replacement.","ونش وطوارئ":"Towing & roadside assistance","عطل على الطريق أو محتاج سحب.":"Breakdown assistance or vehicle towing.","نقل وشحن سيارات":"Vehicle transport","نقل عربية لمسافات بين المحافظات.":"Vehicle transport between cities and governorates.","سائق وتوصيل":"Driver & delivery","سائق خاص أو توصيل بعربيتك.":"Private driver or delivery using your car.","تأجير سيارات":"Car rental","احجز عربية للإيجار.":"Book a rental car.","قطع غيار":"Spare parts","اطلب قطعة بالموديل والسنة.":"Request a part by model and year.","إكسسوارات وتركيب":"Accessories & installation","ستيريو وكاميرات وحساسات ركن.":"Stereo systems, cameras, and parking sensors.","إنذار وتتبع":"Alarm & tracking","أجهزة إنذار وتتبع GPS.":"Alarm and GPS tracking devices.","زيوت ومستلزمات":"Oils & supplies","زيوت وسوائل ومستلزمات العناية.":"Oils, fluids, and car-care supplies.","تحويل للغاز الطبيعي":"Natural gas conversion","استفسار وتركيب وفحص نظام الغاز.":"Natural gas system inquiries, installation, and inspection.","بيع وشراء":"Buy & sell","عاوز تبيع أو تشتري عربية.":"Looking to buy or sell a car.","تقييم وتسعير":"Valuation & pricing","تقييم سعر عربيتك قبل البيع.":"Estimate your car's value before selling.","تأمين وتراخيص":"Insurance & licensing","مساعدة في تأمين العربية وتجديد الرخصة.":"Help with car insurance and license renewal.","تمويل وتقسيط":"Financing","استفسار عن تمويل وتقسيط العربية.":"Car financing and installment inquiries.","تخريد وسكراب":"Scrapping & salvage","تخريد عربية قديمة أو بيعها سكراب.":"Scrap an old car or sell it for salvage.","تعليم قيادة":"Driving lessons","تعلم السواقة مع مدرب.":"Learn to drive with an instructor.",
 "شوف كل الخدمات ↓":"View all services ↓","في حالة وجود إصابة أو حادث طارئ في مصر، اتصل بالإسعاف 123 أو الشرطة 122 حسب الحالة.":"For an injury or emergency accident in Egypt, call ambulance 123 or police 122 as appropriate.","جارٍ تحميل الماركات...":"Loading makes...","اختر الماركة أولاً":"Select a make first","اختر الموديل أولاً":"Select a model first","اختر السنة أولاً":"Select a year first","اختار أقرب سعة محرك لعربيتك، أو سيبها غير محدد لو مش متأكد.":"Choose the closest engine size, or leave it as unspecified if unsure.","اتكلم معاه زي ما بتتكلم مع ميكانيكي، وهو هيسألك لو محتاج تفاصيل. إرشاد مبدئي وليس بديلاً عن الفحص.":"Talk naturally, just as you would with a mechanic. It may ask follow-up questions. This is initial guidance, not a substitute for inspection.","أهلاً بيك، أنا ميكانيكي سكة. احكيلي عربيتك فيها إيه، أو اختار من الأسئلة السريعة.":"Hi, I'm SEKKA's mechanic assistant. Describe what's happening with your car or choose a quick question.",
 "مش بتدور":"Won't start","لمبة المحرك":"Check Engine light","صوت فرامل":"Brake noise","سخونة":"Overheating","تغيير الزيت":"Oil change","تذكيرات ومصاريف العربية":"Car reminders & expenses","البيانات محفوظة على جهازك فقط، ولو مسحت بيانات المتصفح هتتمسح.":"Data is stored only on your device. Clearing browser data will remove it.","إيه؟":"What?","إمتى؟":"When?","ضيف تذكير":"Add reminder","التكلفة بالجنيه":"Cost (EGP)","ضيف مصروف":"Add expense","ماركة في الكتالوج":"Catalog make","موديل":"Model","كود عطل في القاعدة":"Fault code in database","الميكانيكي الذكي متاح":"AI mechanic available","تشخيص":"Diagnosis","الأكواد العامة (SAE) شغالة على كل السيارات، لكن أسبابها بتختلف من عربية للتانية.":"SAE generic codes apply across vehicles, but their causes vary by car.","الكود بيتكوّن من حرف + 4 أرقام. P للمحرك والفتيس، B للجسم، C للشاسيه، U للاتصالات.":"A code consists of one letter and four digits: P for powertrain, B for body, C for chassis, and U for network/communications.","إرشاد عام مبدئي ومش بديل عن الفحص بالجهاز عند فني.":"General initial guidance; not a substitute for a technician's diagnostic scan.","ضيف نتايج من البحث أو من شجرة التشخيص وهتظهر هنا.":"Add results from search or the diagnostic flow; they will appear here.",
 "أرقام وخدمات قريبة منك":"Nearby numbers & services","· الشرطة":"· Police","· المطافي":"· Fire service","لو عملت حادثة":"If you have an accident","أمّن المكان بالمثلث واخرج بعيد عن الطريق.":"Secure the area with a warning triangle and move away from traffic.","اتصل بـ123 لو فيه إصابة، و122 للشرطة.":"Call 123 for an injury and 122 for police.","صوّر العربيتين والأرقام وكلم شركة التأمين.":"Photograph both vehicles and their plates, then contact your insurer.","قريب منك على خرائط جوجل":"Nearby on Google Maps","كاوتشجي":"Tire shop","بنزين":"Fuel","غاز طبيعي":"Natural gas","شحن كهربا":"EV charging","مغسلة":"Car wash","ميكانيكي":"Mechanic","دليل":"Guide","دليل الأعطال ونصايح المستعمل":"Fault guide & used-car tips","إرشاد عام ولا يغني عن كشف فني.":"General guidance; does not replace a professional inspection.","لمبات الطبلون والأعطال":"Dashboard warning lights & faults","لمبة الزيت حمرا":"Red oil warning light","اقف واطفي الموتور فوراً. شوف مستوى الزيت ومتكملش سواقة.":"Stop and switch off the engine immediately. Check the oil level; do not continue driving.","الحرارة عالية":"High temperature","اقف واطفي. متفتحش غطا الردياتير وهو سخن.":"Stop and switch off the engine. Never open the radiator cap while hot.","لمبة البطارية":"Battery warning light","غالباً الدينامو أو السير. قلل الكهربا وروح لكهربائي.":"Possibly the alternator or belt. Reduce electrical loads and visit an auto electrician.","لمبة الموتور صفرا":"Yellow Check Engine light","لو ثابتة اعمل كشف كمبيوتر قريب. لو بتومض اقف.":"If steady, arrange a diagnostic scan soon. If flashing, stop safely.","صفير مع الفرامل":"Brake squeal","غالباً التيل خلص. اكشف عليه قبل ما يبوظ الطنابير.":"The brake pads may be worn. Have them checked before the rotors are damaged.","الدواسة بتنزل للآخر":"Brake pedal sinks to the floor","متسوقش العربية. اطلب ونش.":"Do not drive the car. Arrange towing.","الدريكسيون بيتهز":"Steering wheel vibration","ترصيص، زوايا، أو عفشة.":"Possible wheel balance, alignment, or suspension issue.","ريحة بنزين":"Fuel smell","اطفي، ابعد عن العربية، ومتولعش حاجة. اطلب مساعدة.":"Switch off, move away from the car, avoid flames, and seek assistance.",
 "قبل ما تشتري مستعمل":"Before buying a used car","الورق":"Documents","طابق رقم الشاسيه والموتور بالرخصة، واتأكد من البائع والمخالفات وحظر البيع في المرور.":"Match the chassis and engine numbers with the registration, and verify the seller, fines, and any transfer restrictions.","الفحص":"Inspection","اكشف عليها في مركز تختاره انت: كمبيوتر، شاسيه، دهان، موتور وفتيس.":"Have it inspected at a center you choose: diagnostics, chassis, paint, engine, and transmission.","التجربة":"Test drive","شغلها وهي باردة، وسوقها في زحمة وعلى طريق سريع.":"Start it cold and test-drive it in traffic and on a highway.","الدفع":"Payment","متدفعش عربون قبل ما تشوف العربية وورقها، وكمل الفلوس مع نقل الملكية أو التوكيل الرسمي.":"Do not pay a deposit before seeing the car and its documents. Complete payment with the official ownership transfer or power of attorney.",
 "لطلب قطعة غيار أو بيع أو شراء عربية، اختار الخدمة المناسبة من نموذج طلب الصيانة.":"To request a spare part or buy or sell a car, choose the relevant service in the request form.","احسب قبل ما تتحرك":"Calculate before you go","المسافة (كم)":"Distance (km)","الاستهلاك (لتر لكل 100 كم)":"Fuel consumption (L/100 km)","سعر اللتر (اكتب سعر النهارده)":"Price per litre (enter today's price)","قسط العربية":"Car loan calculator","المبلغ المقسّط":"Financed amount","الفايدة السنوية % (ثابتة)":"Annual interest % (flat)","عدد السنين":"Number of years","حساب تقريبي من غير مصاريف إدارية أو تأمين. أرقام المثال مش أسعار حقيقية.":"Approximate calculation excluding administrative fees and insurance. Example figures are not actual prices.",
 "جدول الصيانة الذكي":"Smart maintenance schedule","الفواصل هنا شائعة وعامة، وفاصل عربيتك الدقيق في كتيب المالك.":"These are common general intervals. Check your owner's manual for the exact schedule.","عداد السيارة الحالي (كم)":"Current odometer (km)","اكتب عند كام كم عملت كل بند آخر مرة (اللي مش فاكره سيبه فاضي).":"Enter the mileage when each item was last serviced; leave unknown values blank.","احسب الجدول":"Calculate schedule","بحث شامل في سكة":"Search all of SEKKA","أكواد الأعطال والسيارات والمقالات في مكان واحد.":"Search fault codes, vehicles, and articles in one place.","فك رقم الشاسيه (VIN)":"VIN decoder","17 حرف ورقم من رخصة العربية. المصدر NHTSA vPIC، وهو أمريكي وممكن ما يغطيش كل سيارات السوق المصري.":"Enter the 17-character VIN from your registration. NHTSA vPIC is a US source and may not cover all Egyptian-market vehicles.","فك الرقم":"Decode VIN","مقالات صيانة مفيدة":"Helpful maintenance articles","كل المقالات ←":"All articles ←","إزاي بنشتغل":"How it works","تطلب خدمتك في 3 خطوات":"Request a service in 3 steps","اختار الخدمة":"Choose a service","من كروت الخدمات أو من الفورم مباشرة.":"From a service card or directly from the form.","ابعت بياناتك":"Send your details","الاسم والموبايل وبيانات العربية والمكان.":"Your name, phone, vehicle details, and location.","هنتواصل معاك":"We'll contact you","وتقدر تبعت التفاصيل كمان على واتساب.":"You can also send the details via WhatsApp.","سيتم حفظ الطلب في قاعدة بيانات سكة ثم يمكنك إرساله عبر واتساب.":"Your request will be saved in SEKKA's database, then you can send it via WhatsApp.","المحرك":"Engine","اختر الماركة":"Select make","ميكانيكا":"Mechanical","فحص كمبيوتر وفحص قبل الشراء":"Computer diagnostics & pre-purchase inspection","ونش أو عطل على الطريق":"Towing or roadside breakdown","طلب قطعة غيار":"Spare part request","بيع أو شراء عربية":"Buy or sell a car","صوت من المحرك":"Engine noise","التكييف مش بيبرد":"A/C is not cooling","صيانة دورية":"Routine maintenance","احفظ وجهّز الطلب":"Save and prepare request",
 "عندك ورشة أو محل قطع غيار؟":"Do you own a workshop or parts shop?","أعلن في سكة":"Advertise on SEKKA","منصة لتسهيل الوصول إلى خدمات صيانة السيارات.":"A platform that makes car-care services easier to find.","تواصل معنا":"Contact us","سكة وسيط للتواصل، ولا تضمن تشخيصاً أو سعراً قبل الفحص.":"SEKKA connects customers and providers; diagnosis and pricing are not guaranteed before inspection.","تابعنا على تيك توك @3otl.w.seyana":"Follow us on TikTok @3otl.w.seyana","دليل الصيانة":"Maintenance guide","سياسة الخصوصية وشروط الاستخدام":"Privacy policy & terms of use","تعذر تحميل الكتالوج":"Could not load the catalog","جارٍ تحميل المواصفات والصيانة والأعطال...":"Loading specifications, maintenance, and fault data...","لا توجد بيانات موثقة مسجلة لهذه السيارة حتى الآن.":"No verified data is currently recorded for this vehicle.","ابحث عن جدول الصيانة من الويب بالذكاء الاصطناعي":"Search the web for the maintenance schedule using AI","ابحث عن المواصفات من الويب بالذكاء الاصطناعي":"Search the web for specifications using AI",
 "سياسة الخصوصية وشروط الاستخدام — سكة":"Privacy Policy & Terms of Use — SEKKA","← الرجوع لسكة":"← Back to SEKKA","آخر تحديث: ديسمبر 2026. الصفحة دي بتشرح بشكل بسيط إيه البيانات اللي سكة بتجمعها وبتستخدمها ليه.":"Last updated: December 2026. This page explains what data SEKKA collects and why it is used.","البيانات اللي بنحفظها":"Data we store","طلب الصيانة:":"Service request:","حدود الاستخدام:":"Usage limits:","جراجي (التذكيرات والمصاريف):":"My garage (reminders and expenses):","بتتخزن في متصفحك أنت بس، ومبتتبعتش لسكة.":"Stored only in your browser and not sent to SEKKA.","الإشعارات (اختيارية) بتشتغل محليًا في متصفحك، ومبتبعتش بيانات لسكة.":"Optional notifications run locally in your browser and do not send data to SEKKA.","مفيش حسابات ولا كوكيز إعلانات في الموقع.":"The site has no accounts or advertising cookies.","المساعد الذكي والبحث من الويب":"AI assistant and web search","التحقق الأمني":"Security verification","ممكن نستخدم Cloudflare Turnstile لمنع الرسائل الآلية، وهو بيشتغل حسب سياسة Cloudflare.":"We may use Cloudflare Turnstile to prevent automated messages, subject to Cloudflare's policy.","مشاركة البيانات":"Data sharing","حذف بياناتك":"Deleting your data","تقدر تطلب حذف طلبك أو بياناتك في أي وقت بالتواصل معانا على واتساب 01067816535 مع ذكر رقم الطلب.":"You can request deletion of your request or data at any time by contacting us on WhatsApp at 01067816535 and providing the request number.","شروط الاستخدام":"Terms of use","المعلومات والمواصفات المعروضة مرجعية، راجعها مع كتالوج الوكيل قبل أي قرار.":"Displayed information and specifications are for reference. Check the manufacturer's documentation before making decisions.","الحاسبات تقريبية والأرقام المثال مش أسعار حقيقية.":"Calculators are estimates; example figures are not actual prices.","ممنوع استخدام الموقع لإرسال بيانات غير حقيقية أو الإساءة للخدمة أو إرسال طلبات آلية.":"Do not use the site to submit false data, abuse the service, or send automated requests.",
 "لوحة تحكم سِكّة":"SEKKA Admin Dashboard","أدخل رمز الإدارة ADMIN_TOKEN":"Enter admin access token","دخول":"Sign in","كل الطلبات:":"All requests:","جديدة:":"New:","مكتملة:":"Completed:","تحديث":"Refresh","خروج":"Sign out","كل الحالات":"All statuses","جديد":"New","تم التواصل":"Contacted","قيد التنفيذ":"In progress","مكتمل":"Completed","ملغي":"Cancelled","التاريخ":"Date","العميل":"Customer","السيارة":"Vehicle","الخدمة والمشكلة":"Service & issue","المكان":"Location","الحالة":"Status","الإعلانات والموردين":"Ads & providers","إضافة":"Add","نظرة عامة":"Overview","إعدادات حدود الاستخدام":"Usage limit settings","تعديل الحدود اليومية للمساعد الذكي وطلبات الخدمة. القيم تُحفظ في D1 ولا تحتاج إلى Migration يدوية.":"Configure daily limits for the AI assistant and service requests. Values are stored in D1; no manual migration is required.","عمليات الذكاء الاصطناعي لكل زائر يومياً":"AI operations per visitor per day","إجمالي عمليات الذكاء الاصطناعي يومياً لكل الزوار":"Total AI operations per day across all visitors","طلبات الخدمة لكل زائر يومياً":"Service requests per visitor per day","حفظ الحدود":"Save limits","إدارة أكواد الأعطال":"Manage fault codes","أضف كود أو عدّله من مصدر موثوق. الأكواد المُدخلة هنا بتتعلّم بأنها من إدخال الإدارة.":"Add or edit a code using a trusted source. Codes entered here are marked as admin-provided.","متوسط":"Medium","منخفض":"Low","عالي":"High","حفظ":"Save","لا توجد طلبات.":"No requests.","مفيش إعلانات.":"No ads.","حذف":"Delete","تعديل":"Edit","اقرأ ←":"Read ←","دليل سكة لصيانة السيارات":"SEKKA car maintenance guide","مقالات قصيرة وعملية بالعربي المصري عن صيانة العربية والأعطال الشائعة.":"Short, practical articles in Egyptian Arabic about car maintenance and common faults.","المعلومات عامة وإرشادية، ومش بديل عن كتيب العربية أو فحص فني.":"Information is general guidance, not a substitute for the owner's manual or a professional inspection.","محتاج مساعدة؟ اطلب خدمة":"Need help? Request a service"
 };
 const _extra={"سِكّة": "Sekka", "الرئيسية": "Home", "الخدمات": "Services", "بيانات السيارات": "Car data", "الميكانيكي الذكي": "AI Mechanic", "أكواد الأعطال": "Fault codes", "جراجي": "My garage", "طوارئ": "Emergency", "دليل الأعطال": "Faults guide", "حاسبات": "Tools", "اطلب خدمة": "Request service", "● مساعدك في طريق الصيانة": "● Your car care companion", "عربيتك محتاجة صيانة؟": "Does your car need service?", "خليك في السكة الصح.": "Stay on the right track.", "حدد بيانات سيارتك، اعرف معلوماتها الأساسية، وابعت طلبك بسهولة. سكة بتسهّل التواصل بينك وبين الورشة.": "Pick your car, see its basic info, and send your request easily. Sekka connects you with the workshop.", "شوف الخدمات ←": "See services →", "ابحث عن سيارتك": "Find your car", "سكة لصيانة السيارات": "Sekka car care", "كل اللي يخص عربيتك في مكان واحد": "Everything for your car in one place", "كتالوج سيارات قابل للتحديث، طلبات صيانة، ومساعد أولي لفهم الأعطال.": "An updatable car catalog, service requests, and a first-aid assistant for faults.", "تصفح الخدمات": "Browse services", "بسهولة": "Easily", "اختيار بيانات السيارة": "Pick your car details", "ماركة في الكتالوج": "makes in the catalog", "موديل": "models", "كود عطل في القاعدة": "fault codes in the database", "الميكانيكي الذكي متاح": "AI mechanic available", "موصى به": "Recommended", "ورش وموردين": "Workshops & suppliers", "إعلانات مدفوعة. سكة مش مسؤولة عن جودة الخدمة، اتأكد قبل ما تتعامل.": "Paid ads. Sekka is not responsible for service quality; verify before you deal.", "عندك ورشة أو محل قطع غيار؟": "Own a workshop or parts shop?", "أعلن في سكة": "Advertise on Sekka", "منصة لتسهيل الوصول إلى خدمات صيانة السيارات.": "A platform that makes car service easy to reach.", "تواصل معنا": "Contact us", "واتساب: 01067816535": "WhatsApp: 01067816535", "سكة وسيط للتواصل، ولا تضمن تشخيصاً أو سعراً قبل الفحص.": "Sekka is a communication intermediary and does not guarantee a diagnosis or price before inspection.", "تابعنا على تيك توك @3otl.w.seyana": "Follow us on TikTok @3otl.w.seyana", "دليل الصيانة": "Maintenance guides", "سياسة الخصوصية وشروط الاستخدام": "Privacy policy & terms", "واتساب": "WhatsApp", "@سكة": "Sekka", "@التنقل": "Navigation", "@بحث": "Search", "@تبديل الوضع الداكن والفاتح": "Toggle dark/light mode", "خدمات سكة": "Sekka services", "نساعدك في إيه؟": "How can we help?", "اختار الخدمة وابعت طلبك، وهنتواصل معاك.": "Choose a service and send your request; we'll contact you.", "الكل": "All", "صيانة وإصلاح": "Repair & maintenance", "عناية ومظهر": "Care & appearance", "طوارئ ونقل": "Emergency & transport", "قطع وإكسسوارات": "Parts & accessories", "بيع وأوراق": "Sales & paperwork", "ميكانيكا وكهرباء": "Mechanics & electrics", "فحص وإصلاح أعطال المحرك والكهرباء.": "Diagnosis and repair of engine and electrical faults.", "تكييف": "A/C", "صيانة وشحن وإصلاح تكييف العربية.": "A/C service, recharge and repair.", "فرامل وتوجيه": "Brakes & steering", "فحص وتغيير الفرامل ومنظومة التوجيه.": "Brake and steering inspection and replacement.", "ناقل الحركة": "Transmission", "صيانة وإصلاح الفتيس (أوتوماتيك ومانيوال).": "Gearbox service and repair (automatic and manual).", "رادياتير وتبريد": "Radiator & cooling", "تسريب، سخونة، وصيانة نظام التبريد.": "Leaks, overheating and cooling system service.", "شكمان وعادم": "Exhaust", "إصلاح وتغيير الشكمان والعادم.": "Exhaust repair and replacement.", "زيت وصيانة دورية": "Oil & routine service", "تغيير زيت وفلاتر وفحص دوري.": "Oil and filter change and periodic check.", "بطاريات": "Batteries", "فحص وتغيير بطارية العربية.": "Battery testing and replacement.", "عفشة وكاوتش": "Suspension & tires", "تعليق، ميزان، وتغيير كاوتش.": "Suspension, balancing and tire change.", "فحص كمبيوتر وقبل الشراء": "Computer & pre-purchase check", "فحص أعطال بالجهاز وفحص عربية مستعملة.": "Scanner diagnosis and used-car inspection.", "تعديلات وأداء": "Tuning & performance", "تعديلات الأداء والتيونينج.": "Performance upgrades and tuning.", "سمكرة ودهان": "Body & paint", "إصلاح الصدمات والدهان.": "Dent repair and painting.", "غسيل وتلميع": "Wash & polish", "غسيل وتنظيف داخلي وتلميع.": "Washing, interior cleaning and polishing.", "تظليل وحماية": "Tint & protection", "تظليل وأفلام حماية ونانو.": "Window tint, protection films and nano coating.", "تنجيد وفرش": "Upholstery", "تنجيد وتغيير فرش العربية.": "Upholstery and seat covers.", "زجاج": "Glass", "إصلاح أو تغيير زجاج العربية.": "Glass repair or replacement.", "ونش وطوارئ": "Towing & roadside", "عطل على الطريق أو محتاج سحب.": "Breakdown on the road or need a tow.", "نقل وشحن سيارات": "Car transport", "نقل عربية لمسافات بين المحافظات.": "Move a car between governorates.", "سائق وتوصيل": "Driver & delivery", "سائق خاص أو توصيل بعربيتك.": "A private driver or delivery with your car.", "تأجير سيارات": "Car rental", "احجز عربية للإيجار.": "Book a car for rent.", "قطع غيار": "Spare parts", "اطلب قطعة بالموديل والسنة.": "Request a part by model and year.", "إكسسوارات وتركيب": "Accessories & installation", "ستيريو وكاميرات وحساسات ركن.": "Stereo, cameras and parking sensors.", "إنذار وتتبع": "Alarm & tracking", "أجهزة إنذار وتتبع GPS.": "Alarms and GPS tracking.", "زيوت ومستلزمات": "Oils & supplies", "زيوت وسوائل ومستلزمات العناية.": "Oils, fluids and care products.", "تحويل للغاز الطبيعي": "Natural gas conversion", "استفسار وتركيب وفحص نظام الغاز.": "Inquiry, installation and inspection of gas systems.", "بيع وشراء": "Buy & sell", "عاوز تبيع أو تشتري عربية.": "Want to buy or sell a car.", "تقييم وتسعير": "Valuation", "تقييم سعر عربيتك قبل البيع.": "Value your car before selling.", "تأمين وتراخيص": "Insurance & licensing", "مساعدة في تأمين العربية وتجديد الرخصة.": "Help with insurance and license renewal.", "تمويل وتقسيط": "Financing", "استفسار عن تمويل وتقسيط العربية.": "Ask about car financing and installments.", "تخريد وسكراب": "Scrapping", "تخريد عربية قديمة أو بيعها سكراب.": "Scrap or sell an old car.", "تعليم قيادة": "Driving lessons", "تعلم السواقة مع مدرب.": "Learn to drive with an instructor.", "اطلب الخدمة ←": "Request this service →", "شوف كل الخدمات ↓": "See all services ↓", "في حالة وجود إصابة أو حادث طارئ في مصر، اتصل بالإسعاف 123 أو الشرطة 122 حسب الحالة.": "In an emergency with injuries in Egypt, call ambulance 123 or police 122.", "جاهز تطلب خدمة؟": "Ready to request a service?", "اختار الخدمة وابعت بياناتك، وهنتواصل معاك.": "Choose a service and send your details; we'll contact you.", "اطلب خدمة ←": "Request a service →", "كتالوج السيارات": "Car catalog", "ابحث عن بيانات سيارتك": "Look up your car data", "اختيار الماركة يحمّل الموديلات والسنوات المتاحة من قاعدة البيانات.": "Choosing a make loads the available models and years from the database.", "الماركة": "Make", "اختر الماركة": "Select make", "الموديل": "Model", "اختر الماركة أولاً": "Select a make first", "سنة الصنع": "Year", "اختر الموديل أولاً": "Select a model first", "المحرك / الفئة": "Engine / trim", "اختر السنة أولاً": "Select a year first", "اختار أقرب سعة محرك لعربيتك، أو سيبها غير محدد لو مش متأكد.": "Choose the closest engine size, or leave it unspecified if unsure.", "بحث سريع (اختياري)": "Quick search (optional)", "اعرض بيانات السيارة": "Show car data", "المواصفات والصيانة والأعطال تظهر عند توفر سجل موثق للسيارة والسوق. المعلومات غير المتاحة لن يتم تخمينها.": "Specs, maintenance and faults appear only when a verified record exists. Unavailable information is never guessed.", "@مثال: Hyundai Tucson أو توسان": "e.g. Hyundai Tucson", "مساعد ذكي": "AI assistant", "اسأل الميكانيكي": "Ask the mechanic", "اتكلم معاه زي ما بتتكلم مع ميكانيكي، وهو هيسألك لو محتاج تفاصيل. إرشاد مبدئي وليس بديلاً عن الفحص.": "Talk to it like a mechanic; it will ask if it needs details. Preliminary guidance, not a substitute for inspection.", "بيانات السيارة (اختياري)": "Car details (optional)", "أهلاً بيك، أنا ميكانيكي سكة. احكيلي عربيتك فيها إيه، أو اختار من الأسئلة السريعة.": "Hi, I'm Sekka's mechanic. Tell me what's wrong with your car, or pick a quick question.", "مش بتدور": "Won't start", "لمبة المحرك": "Engine light", "صوت فرامل": "Brake noise", "سخونة": "Overheating", "التكييف": "A/C", "تغيير الزيت": "Oil change", "إرسال": "Send", "محادثة جديدة": "New chat", "لو هناك مشكلة في الفرامل أو التوجيه أو دخان أو رائحة وقود، أوقف السيارة في مكان آمن ولا تواصل القيادة.": "If there is a problem with the brakes or steering, smoke or a fuel smell, stop in a safe place and do not keep driving.", "@مثال: Hyundai Tucson 2020 2.0": "e.g. Hyundai Tucson 2020 2.0", "@اكتب رسالتك...": "Type your message...", "@رسالتك": "Your message", "العربية مش بتدور الصبح": "My car won't start in the morning", "لمبة المحرك منورة": "The engine light is on", "فيه صوت غريب من الفرامل": "There is a strange noise from the brakes", "العربية بتسخن وإبرة الحرارة بتعلى": "The car overheats and the temperature needle rises", "التكييف مش بيبرد": "The A/C isn't cooling", "كل قد إيه أغير الزيت؟": "How often should I change the oil?", "محادثة جديدة. احكيلي عربيتك فيها إيه.": "New chat. Tell me what's wrong with your car.", "بكتب...": "Typing...", "لم يصل رد.": "No reply received.", "تشخيص": "Diagnosis", "أكواد الأعطال والتشخيص": "Fault codes & diagnosis", "الأكواد العامة (SAE) شغالة على كل السيارات، لكن أسبابها بتختلف من عربية للتانية.": "Generic (SAE) codes apply to all cars, but their causes differ from car to car.", "ابحث بكود العطل": "Search by fault code", "بحث": "Search", "الكود بيتكوّن من حرف + 4 أرقام. P للمحرك والفتيس، B للجسم، C للشاسيه، U للاتصالات.": "A code is a letter + 4 digits. P = engine & transmission, B = body, C = chassis, U = network.", "شجرة التشخيص التفاعلية": "Interactive diagnostic tree", "إرشاد عام مبدئي ومش بديل عن الفحص بالجهاز عند فني.": "General preliminary guidance, not a substitute for a technician's scan.", "إيه المشكلة اللي بتواجهها؟": "What problem are you facing?", "العربية مش بتدور": "The car won't start", "لمبة المحرك (Check Engine) منورة": "The Check Engine light is on", "حرارة المحرك عالية": "The engine temperature is high", "صوت أو ضعف في الفرامل": "Brake noise or weak brakes", "تقرير تشخيص للطباعة / PDF": "Printable diagnostic report / PDF", "اطبع / احفظ PDF": "Print / save PDF", "مسح التقرير": "Clear report", "ضيف نتايج من البحث أو من شجرة التشخيص وهتظهر هنا.": "Add results from search or the diagnostic tree and they will appear here.", "@مثال: P0300 أو مسفاير أو أكسجين": "e.g. P0300, misfire or oxygen", "@كود العطل أو كلمة بحث": "Fault code or search term", "@مثال: Kia Cerato 2019 1.6": "e.g. Kia Cerato 2019 1.6", "جارٍ البحث...": "Searching...", "مفيش نتيجة للكود ده في قاعدة سكة. ممكن يكون كود خاص بالشركة، اسأل الميكانيكي الذكي عنه.": "No result for this code in Sekka's database. It may be manufacturer-specific; ask the AI mechanic.", "كود عام SAE": "Generic SAE code", "خاص بالشركة المصنّعة": "Manufacturer-specific", "المعنى الدقيق للأكواد الخاصة بيختلف حسب الشركة والموديل.": "The exact meaning of manufacturer-specific codes varies by make and model.", "اسأل الميكانيكي عن الكود": "Ask the mechanic about this code", "أضف للتقرير": "Add to report", "حذف": "Delete", "رجوع": "Back", "ابدأ من الأول": "Start over", "ضيف نتيجة واحدة على الأقل للتقرير.": "Add at least one result to the report.", "إرشاد مبدئي": "Preliminary", "عالي": "High", "متوسط": "Medium", "منخفض": "Low", "عالي جداً": "Very high", "منخفض إلى متوسط": "Low to medium", "متوسط إلى عالي": "Medium to high", "غالباً مشكلة بطارية أو توصيلات كهرباء": "Likely a battery or wiring problem", "لما بتشغّل العربية بيحصل إيه؟": "What happens when you start the car?", "مفيش حاجة، واللمبات والشاشة مطفية": "Nothing, and the lights and display are off", "المارش بيلف ضعيف أو بيطقطق": "The starter turns weakly or clicks", "المارش بيلف عادي بس المحرك مبيشتغلش": "The starter turns normally but the engine doesn't start", "اتأكد إن أقطاب البطارية نضيفة ومربوطة كويس.": "Make sure the battery terminals are clean and tight.", "قيس جهد البطارية والمحرك واقف: لو أقل بكتير من 12.4 فولت تبقى ضعيفة أو فاضية.": "Measure battery voltage with the engine off: well below 12.4 V means weak or flat.", "جرّب التشغيل بكابلات توصيل من عربية تانية.": "Try jump-starting from another car.", "لو البطارية سليمة، اطلب فحص المارش والدينامو في ورشة كهرباء.": "If the battery is fine, have the starter and alternator checked at an auto-electric shop.", "في بنزين كفاية في التنك؟": "Is there enough fuel in the tank?", "أيوه فيه بنزين": "Yes, there is fuel", "التنك فاضي تقريباً": "The tank is almost empty", "مشكلة في الوقود أو الإشعال أو حساسات التشغيل": "Fuel, ignition or engine sensor problem", "اسمع صوت طلمبة البنزين لحظة فتح الكونتاكت (من ناحية التنك).": "Listen for the fuel pump hum when you turn the ignition on (near the tank).", "افحص فيوز وريلاي طلمبة البنزين.": "Check the fuel pump fuse and relay.", "اقرا أكواد الأعطال بجهاز فحص قبل ما تغيّر أي قطعة، لأن السبب ممكن يكون طلمبة أو حساس عمود الكرنك أو شمعات أو فلتر.": "Read fault codes with a scanner before replacing anything; the cause could be the pump, crankshaft sensor, spark plugs or a filter.", "لو مفيش جهاز، اطلب كشف كمبيوتر في ورشة.": "If you have no scanner, ask a workshop for a computer scan.", "نفاد الوقود": "Out of fuel", "ضيف بنزين كفاية (كذا لتر) وجرّب التشغيل.": "Add enough fuel (a few liters) and try again.", "لو اشتغلت بعد التعبئة، ماتسيبش التنك يفضى تاني لأن الطلمبة بتتسخن.": "If it starts after refueling, don't let the tank run empty again; the pump overheats.", "لمبة المحرك ثابتة ولا بتفلّش (بتنبض)؟": "Is the engine light steady or flashing?", "بتفلّش": "Flashing", "ثابتة": "Steady", "احتمال مسفاير شديد": "Possible severe misfire", "الوميض غالباً معناه حرق غير منتظم قد يتلف الكتاليزر.": "A flashing light usually means a misfire that can damage the catalytic converter.", "قلل السرعة والحمل، وماتكملش مشاوير طويلة.": "Reduce speed and load, and avoid long trips.", "روح لأقرب ورشة لقراءة الأكواد (ابحث عن P0300 إلى P0304 في صفحة الأكواد).": "Go to the nearest workshop to read the codes (look up P0300 to P0304 on the codes page).", "العربية بتتصرف طبيعي؟": "Is the car driving normally?", "أيوه طبيعية": "Yes, normal", "لا، فيه اهتزاز أو فقد قوة أو دخان": "No, there is shaking, power loss or smoke", "عطل بسيط غالباً يحتاج قراءة كود": "Probably a minor fault that needs a code read", "اتأكد إن غطاء التنك مقفول كويس، لأن ده من أسباب لمبة المحرك (نظام EVAP).": "Make sure the fuel cap is tight; a loose cap can trigger the engine light (EVAP system).", "اقرا الكود بجهاز OBD-II وابحث عنه في صفحة الأكواد.": "Read the code with an OBD-II scanner and look it up on the codes page.", "ماتأجلش الكشف كتير، لأن بعض الأعطال بتزيد استهلاك الوقود أو بتضر الكتاليزر.": "Don't delay checking; some faults raise fuel use or harm the catalytic converter.", "عطل واضح يؤثر على القيادة": "A clear fault affecting driving", "قلل القيادة لأدنى حد وروح للورشة بسرعة.": "Drive as little as possible and go to a workshop quickly.", "لو في دخان كتير أو ريحة حريق أو فقد قوة مفاجئ: اركن واطفي المحرك واطلب ونش.": "If there is heavy smoke, a burning smell or sudden power loss: pull over, switch off and call a tow.", "إبرة الحرارة في الأحمر أو فيه بخار طالع؟": "Is the temperature needle in the red or is steam coming out?", "أيوه": "Yes", "الحرارة عالية بس مفيش بخار": "High temperature but no steam", "سخونة زائدة، خطر على المحرك": "Severe overheating, risk to the engine", "اركن في مكان آمن واطفي المحرك فوراً.": "Pull over somewhere safe and switch off the engine immediately.", "ماتفتحش غطاء الرادياتير وهو سخن لأن فيه خطر حروق.": "Do not open the radiator cap while hot; there is a burn risk.", "استنى لحد ما يبرد وبعدين افحص مستوى مياه التبريد.": "Wait until it cools, then check the coolant level.", "لو لسه بتسخن بعد التعبئة، اطلب ونش وماتقودش.": "If it still overheats after topping up, call a tow and do not drive.", "ارتفاع حرارة يحتاج فحص نظام التبريد": "High temperature needs a cooling system check", "افحص مستوى مياه التبريد بعد ما المحرك يبرد.": "Check the coolant level after the engine cools.", "اتأكد إن مروحة الرادياتير بتشتغل.": "Make sure the radiator fan is working.", "دوّر على تسريب مياه تحت العربية.": "Look for coolant leaks under the car.", "اطلب فحص الترموستات وطلمبة المياه.": "Ask for a thermostat and water pump check.", "إحساس الفرامل عامل إزاي؟": "How do the brakes feel?", "البدال بينزل لآخره أو الفرامل ضعيفة جداً": "The pedal goes to the floor or the brakes are very weak", "صوت صفير أو احتكاك مع الفرامل": "Squealing or grinding noise when braking", "خلل خطير في نظام الفرامل": "Serious brake system fault", "ماتقودش العربية.": "Do not drive the car.", "اطلب ونش وافحص مستوى زيت الفرامل وتسريباته عند فني.": "Call a tow and have the brake fluid level and leaks checked by a technician.", "غالباً تيل الفرامل خلص أو متسخ": "Brake pads are probably worn or dirty", "افحص سماكة التيل والدسكات في أقرب وقت.": "Check pad and disc thickness as soon as possible.", "الصوت المعدني الدائم معناه احتكاك معدن بمعدن، وده بيتلف الدسك.": "A constant metallic noise means metal-on-metal contact, which ruins the disc.", "تذكيرات ومصاريف العربية": "Car reminders & expenses", "البيانات محفوظة على جهازك فقط، ولو مسحت بيانات المتصفح هتتمسح.": "Data is stored on your device only and is erased if you clear browser data.", "التذكيرات": "Reminders", "إيه؟": "What?", "إمتى؟": "When?", "ضيف تذكير": "Add reminder", "فعّل الإشعارات": "Enable notifications", "الإشعارات محظورة. فعّلها من إعدادات الموقع في المتصفح.": "Notifications are blocked. Enable them in the browser's site settings.", "الإشعارات بتظهر لما الموقع يكون مفتوح (حتى في تبويب في الخلفية)، وبتنبّهك قبل الميعاد بيوم وفي يومه. مش هتوصلك والموقع مقفول. التذكيرات متخزنة في متصفحك أنت بس.": "Notifications appear while the site is open (even in a background tab), the day before and on the day. They won't arrive while the site is closed. Reminders are stored in your browser only.", "الصيانة والمصاريف": "Maintenance & expenses", "التكلفة بالجنيه": "Cost (EGP)", "ضيف مصروف": "Add expense", "الإجمالي: ٠ جنيه": "Total: 0 EGP", "@تجديد الرخصة": "License renewal", "@تغيير زيت": "Oil change", "أرقام وخدمات قريبة منك": "Numbers and services near you", "أرقام الطوارئ": "Emergency numbers", "الإسعاف": "Ambulance", "· الشرطة": "· Police", "· المطافي": "· Fire", "لو عملت حادثة": "If you have an accident", "أمّن المكان بالمثلث واخرج بعيد عن الطريق.": "Secure the scene with the warning triangle and move away from the road.", "اتصل بـ123 لو فيه إصابة، و122 للشرطة.": "Call 123 if anyone is injured, and 122 for the police.", "صوّر العربيتين والأرقام وكلم شركة التأمين.": "Photograph both cars and plates and call your insurer.", "قريب منك على خرائط جوجل": "Near you on Google Maps", "ونش": "Tow truck", "كاوتشجي": "Tire shop", "بنزين": "Fuel", "غاز طبيعي": "Natural gas", "شحن كهربا": "EV charging", "مغسلة": "Car wash", "ميكانيكي": "Mechanic", "دليل": "Guide", "دليل الأعطال ونصايح المستعمل": "Faults guide & used-car tips", "إرشاد عام ولا يغني عن كشف فني.": "General guidance; not a substitute for a technical inspection.", "لمبات الطبلون والأعطال": "Dashboard lights & faults", "لمبة الزيت حمرا": "Red oil light", "اقف واطفي الموتور فوراً. شوف مستوى الزيت ومتكملش سواقة.": "Stop and switch off the engine at once. Check the oil level and do not keep driving.", "الحرارة عالية": "High temperature", "اقف واطفي. متفتحش غطا الردياتير وهو سخن.": "Stop and switch off. Don't open the radiator cap while hot.", "لمبة البطارية": "Battery light", "غالباً الدينامو أو السير. قلل الكهربا وروح لكهربائي.": "Usually the alternator or belt. Reduce electrical load and see an auto electrician.", "لمبة الموتور صفرا": "Yellow engine light", "لو ثابتة اعمل كشف كمبيوتر قريب. لو بتومض اقف.": "If steady, get a computer scan soon. If flashing, stop.", "صفير مع الفرامل": "Squealing brakes", "غالباً التيل خلص. اكشف عليه قبل ما يبوظ الطنابير.": "Pads are probably worn. Check before the drums/discs are damaged.", "الدواسة بتنزل للآخر": "Pedal goes to the floor", "متسوقش العربية. اطلب ونش.": "Don't drive the car. Call a tow.", "الدريكسيون بيتهز": "Steering wheel shakes", "ترصيص، زوايا، أو عفشة.": "Wheel balancing, alignment or suspension.", "ريحة بنزين": "Fuel smell", "اطفي، ابعد عن العربية، ومتولعش حاجة. اطلب مساعدة.": "Switch off, move away from the car and light nothing. Ask for help.", "قبل ما تشتري مستعمل": "Before buying a used car", "الورق": "Paperwork", "طابق رقم الشاسيه والموتور بالرخصة، واتأكد من البائع والمخالفات وحظر البيع في المرور.": "Match the chassis and engine numbers with the license, and verify the seller, fines and any sale ban at the traffic department.", "الفحص": "Inspection", "اكشف عليها في مركز تختاره انت: كمبيوتر، شاسيه، دهان، موتور وفتيس.": "Inspect it at a center you choose: computer scan, chassis, paint, engine and gearbox.", "التجربة": "Test drive", "شغلها وهي باردة، وسوقها في زحمة وعلى طريق سريع.": "Start it cold and drive it in traffic and on a highway.", "الدفع": "Payment", "متدفعش عربون قبل ما تشوف العربية وورقها، وكمل الفلوس مع نقل الملكية أو التوكيل الرسمي.": "Don't pay a deposit before seeing the car and its papers; pay the rest at ownership transfer or official power of attorney.", "لطلب قطعة غيار أو بيع أو شراء عربية، اختار الخدمة المناسبة من نموذج طلب الصيانة.": "To request a part or to buy or sell a car, choose the right service in the request form.", "احسب قبل ما تتحرك": "Calculate before you go", "تكلفة المشوار": "Trip cost", "المسافة (كم)": "Distance (km)", "الاستهلاك (لتر لكل 100 كم)": "Consumption (L per 100 km)", "سعر اللتر (اكتب سعر النهارده)": "Price per liter (enter today's price)", "البنزين تقريباً: ٤٢٢ جنيه": "Fuel approx.: 422 EGP", "قسط العربية": "Car installment", "المبلغ المقسّط": "Financed amount", "الفايدة السنوية % (ثابتة)": "Annual interest % (fixed)", "عدد السنين": "Years", "القسط تقريباً: ١٤٬٥٨٣ جنيه في الشهر": "Installment approx.: 14,583 EGP per month", "حساب تقريبي من غير مصاريف إدارية أو تأمين. أرقام المثال مش أسعار حقيقية.": "Approximate, excluding admin fees or insurance. Example numbers are not real prices.", "صيانة": "Maintenance", "جدول الصيانة الذكي": "Smart maintenance planner", "الفواصل هنا شائعة وعامة، وفاصل عربيتك الدقيق في كتيب المالك.": "Intervals here are common generic values; your car's exact interval is in the owner's manual.", "عداد السيارة الحالي (كم)": "Current odometer (km)", "اكتب عند كام كم عملت كل بند آخر مرة (اللي مش فاكره سيبه فاضي).": "Enter the km at which you last did each item (leave blank if you don't remember).", "احسب الجدول": "Calculate", "@مثال: 85000": "e.g. 85000", "@آخر مرة عند كم؟": "Last done at km?", "اكتب قراءة العداد الحالية.": "Enter the current odometer reading.", "مفيش بيانات": "No data", "مش عارف آخر مرة؟ الأفضل تفحصه الآن.": "Don't know when it was last done? Best to check it now.", "متأخر": "Overdue", "قريب": "Soon", "سليم": "OK", "الأرقام فواصل عامة تقريبية. فاصل عربيتك الدقيق مكتوب في كتيب المالك وبيختلف حسب الموديل ونوع الزيت وظروف القيادة.": "Figures are approximate generic intervals. Your car's exact interval is in the owner's manual and varies by model, oil type and driving conditions.", "زيت وفلتر المحرك": "Engine oil & filter", "فلتر الهواء": "Air filter", "فلتر البنزين": "Fuel filter", "شمعات الإشعال": "Spark plugs", "تيل الفرامل (فحص)": "Brake pads (check)", "زيت الفتيس (فحص)": "Gearbox oil (check)", "مياه التبريد (فحص)": "Coolant (check)", "سائل الفرامل": "Brake fluid", "طلب خدمة": "Service request", "اطلب خدمة لسيارتك": "Request a service for your car", "سيتم حفظ الطلب في قاعدة بيانات سكة ثم يمكنك إرساله عبر واتساب.": "Your request is saved in Sekka's database, then you can send it via WhatsApp.", "الاسم": "Name", "رقم الموبايل": "Mobile number", "المحرك": "Engine", "الخدمة المطلوبة": "Requested service", "ميكانيكا": "Mechanics", "بطارية": "Battery", "فحص كمبيوتر وفحص قبل الشراء": "Computer & pre-purchase check", "ونش أو عطل على الطريق": "Tow or roadside breakdown", "طلب قطعة غيار": "Spare part request", "بيع أو شراء عربية": "Buy or sell a car", "المنطقة / العنوان": "Area / address", "وصف المشكلة (اختياري)": "Problem description (optional)", "صوت من المحرك": "Engine noise", "الفرامل": "Brakes", "صيانة دورية": "Routine service", "البطارية": "Battery", "احفظ وجهّز الطلب": "Save & prepare request", "@اختر من الاقتراحات أو اكتب الموديل": "Pick a suggestion or type the model", "@مثال: 2020": "e.g. 2020", "@مثال: 2.0 أو غير محدد": "e.g. 2.0 or unspecified", "@المدينة والشارع": "City and street", "@اشرح الأعراض ومتى تظهر... أو سيبها فاضية وهنتصل بيك": "Describe the symptoms and when they appear... or leave it empty and we'll call you", "@مشاكل شائعة": "Common problems", "صوت غريب من المحرك": "Strange engine noise", "الفرامل ضعيفة أو فيها صوت": "Weak or noisy brakes", "العربية بتسخن": "The car overheats", "صيانة دورية وتغيير زيت": "Routine service and oil change", "البطارية بتفصل أو مش بتدور": "Battery dies or won't start", "بحث شامل في سكة": "Search all of Sekka", "أكواد الأعطال والسيارات والمقالات في مكان واحد.": "Fault codes, cars and articles in one place.", "فك رقم الشاسيه (VIN)": "Decode VIN", "17 حرف ورقم من رخصة العربية. المصدر NHTSA vPIC، وهو أمريكي وممكن ما يغطيش كل سيارات السوق المصري.": "17 characters from the car license. Source: NHTSA vPIC, a US source that may not cover every car in the Egyptian market.", "فك الرقم": "Decode", "@ابحث: P0420 أو كيا أو زيت المحرك": "Search: P0420, Kia or engine oil", "@مثال: 1HGCM82633A004352": "e.g. 1HGCM82633A004352", "@رقم الشاسيه": "VIN", "جارٍ الفك...": "Decoding...", "مفيش نتايج. جرب كلمة تانية أو اسأل الميكانيكي الذكي.": "No results. Try another word or ask the AI mechanic.", "أكواد الأعطال والسيارات": "Fault codes & cars", "السيارات": "Cars", "المقالات": "Articles", "اطلب خدمة لهذه السيارة": "Request a service for this car", "الاسم / الوصف": "Name / description", "جارٍ حفظ الطلب...": "Saving request...", "تم حفظ طلبك بنجاح.": "Your request was saved.", "إرسال التفاصيل عبر واتساب": "Send details via WhatsApp", "تم الحفظ في قاعدة البيانات": "Saved to the database", "غير محدد": "Unspecified", "بحث شامل": "Universal search", "حاسبات وجدول الصيانة": "Tools & maintenance planner", "سكة | طريقك للصيانة الصح": "Sekka | Your road to proper car care", "الإشعال": "Ignition", "العادم": "Exhaust", "الوقود": "Fuel", "الحساسات": "Sensors", "التبريد": "Cooling", "الكهرباء": "Electrical", "الاتصالات": "Network", "التزييت": "Lubrication", "الشاحن": "Turbo", "عام": "General"};
 for(const k in _extra){const kk=k[0]==="@"?k.slice(1):k;if(!(kk in dict))dict[kk]=_extra[k]}
 dict["التنقل"]=dict["التنقل"]||"Navigation";dict["اكتب Hyundai Tucson أو توسان..."]="Type Hyundai Tucson...";
 function t(s){return dict[s]||s}
 Object.assign(dict,{"المحركات والمواصفات":"Engines & specs","حتى الآن":"present","مصادر وكتالوجات هذه السيارة":"Sources & catalogs for this car","لا توجد مصادر مضافة لهذه الماركة حتى الآن.":"No sources added for this make yet.","افتح الملف ←":"Open file →","افتح المصدر ←":"Open source →","أقرب صنايعي على الخريطة ←":"Nearest on Google Maps →","مش لاقي اللي محتاجه؟ ابعت طلبك وهنتواصل معاك.":"Can't find what you need? Send a request and we'll contact you.","قاعدة بيانات مركبات":"Vehicle database","عرض المزيد":"Show more","صفحة الماركة في فهرس Automoli (موديلات وأجيال ومواصفات). رابط خارجي.":"Brand page in the Automoli index (models, generations and specs). External link.","رابط لموقع خارجي، وحقوق المحتوى لأصحابه":"Link to an external site; content rights belong to its owners","درجة الموثوقية: مدعومة ببيانات قاعدة سكة":"Reliability: backed by Sekka database data","درجة الموثوقية: مدعومة بمصادر ويب (راجعها)":"Reliability: backed by web sources (please review them)","درجة الموثوقية: عامة، بدون مصدر محدد. تأكد بالفحص.":"Reliability: general, no specific source. Confirm with an inspection.","التشخيص الذكي خطوة بخطوة":"Smart step-by-step diagnosis","اختار النظام والأعراض وهتشوف الاحتمالات مرتبة مع اختبارات مقترحة. إرشاد عام مش بديل عن الفحص.":"Choose the system and symptoms to see ranked possibilities with suggested checks. General guidance, not a substitute for inspection.","مراجع":"References","مكتبة الكتالوجات الفنية":"Technical catalog library","مكتبة الكتالوجات":"Catalog library","فهرس بروابط لمصادر معتمدة. سكة لا تستضيف ولا تنسخ محتوى محمي، وكل كتالوج بيتفتح من موقع صاحبه.":"An index linking to approved sources. Sekka does not host or copy protected content; each catalog opens on its owner's site.","ابحث باسم الماركة أو الموديل أو الكتالوج":"Search by make, model or catalog name","بحث في الكتالوجات":"Search catalogs","دليل خدمة":"Service manual","دليل إصلاح":"Repair manual","مخططات توصيل":"Wiring diagrams","كتالوج قطع":"Parts catalog","أخرى":"Other","لسه مفيش كتالوجات مطابقة. الفهرس بيتحدّث من مصادر مرخّصة، وجرّب كلمة تانية.":"No matching catalogs yet. The index is updated from licensed sources; try another word.","فتح من المصدر":"Open at source","إعادة المحاولة":"Retry","مكتبة الكتالوجات الفنية | سكة":"Technical catalog library | Sekka","أدوات الموقع":"Site tools","تغيير اللغة":"Change language","تبديل السطوع":"Toggle brightness","سكة":"Sekka","ابحث باسم السيارة أو الماركة":"Search by car or make name"});

 var RULES=[
[/^تم تحميل (\d+) ماركة بنجاح$/,function(m){return m[1]+" makes loaded successfully"}],
[/^الخطوة (\d+) · من (\d+)$/,function(m){return "Step "+m[1]+" of "+m[2]}],
 [/^([PBCU][0-9A-F]{4}) — .* — ([A-Za-z][\s\S]*)$/,function(m){return m[1]+" — "+m[2]}],
 [/^(.*) — ([A-Za-z][\s\S]*)$/,function(m){return /[\u0600-\u06FF]/.test(m[1])?m[2]:null}],
 [/^الخطورة: (.*)$/,function(m){return "Severity: "+t(m[1])}],
 [/^النظام: (.*)$/,function(m){return "System: "+t(m[1])}],
 
 [/^نتيجة شجرة التشخيص: (.*)$/,function(m){return "Diagnostic tree result: "+t(m[1])}],
 [/^(.*) \(كل (\d+) كم أو أقل حسب الدليل\)$/,function(m){return t(m[1])+" (every "+m[2]+" km or less per manual)"}],
 [/^كان مفروض يتعمل عند (\d+) كم\. اتأخر (\d+) كم\.$/,function(m){return "Was due at "+m[1]+" km. Overdue by "+m[2]+" km."}],
 [/^موعده عند (\d+) كم، فاضل (\d+) كم\.$/,function(m){return "Due at "+m[1]+" km, "+m[2]+" km left."}],
 [/^الموعد التقريبي عند (\d+) كم، فاضل (\d+) كم\.$/,function(m){return "Approx. due at "+m[1]+" km, "+m[2]+" km left."}],
 [/^رقم الطلب: (.*)$/,function(m){return "Request number: "+m[1]}],
 [/^الماركة: (.*)$/,function(m){return "Make: "+m[1]}],[/^الموديل: (.*)$/,function(m){return "Model: "+m[1]}],[/^السنة: (.*)$/,function(m){return "Year: "+m[1]}],[/^المحرك: (.*)$/,function(m){return "Engine: "+m[1]}],
 [/^المصدر: NHTSA vPIC\. راجع البيانات مع الرخصة\.$/,function(){return "Source: NHTSA vPIC. Verify against the car license."}],
 [/^المصدر: (.*)$/,function(m){return "Source: "+m[1].replace("(الأكواد العامة)","(generic codes)")}]
 ];
 
 function ruleT(key){for(var i=0;i<RULES.length;i++){var m=key.match(RULES[i][0]);if(m){var r=RULES[i][1](m);if(r)return r}}return null}
 const attrs=["placeholder","aria-label","title"];
 function translate(root,lang){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
  while((n=walker.nextNode())){if(!n.nodeValue.trim())continue;if(n.parentElement&&n.parentElement.closest("#langBtn"))continue;const raw=n.__sekkaOriginal??n.nodeValue;if(!n.__sekkaOriginal)n.__sekkaOriginal=raw;const key=raw.trim();const rr=lang==="en"&&!dict[key]?ruleT(key):null;const next=lang==="en"&&dict[key]?raw.replace(key,dict[key]):(rr?raw.replace(key,rr):raw);if(n.nodeValue!==next)n.nodeValue=next;}
  root.querySelectorAll("input,textarea,button,a,select,[aria-label],[title]").forEach(el=>attrs.forEach(a=>{const raw=el.getAttribute(a);if(!raw)return;if(!el.dataset["sekka"+a.replace(/-/g,"")])el.dataset["sekka"+a.replace(/-/g,"")]=raw;const original=el.dataset["sekka"+a.replace(/-/g,"")];const next=lang==="en"&&dict[original]?dict[original]:original;if(el.getAttribute(a)!==next)el.setAttribute(a,next)}));
 }
 function setTitle(lang){if(!document.__sekkaTitle)document.__sekkaTitle=document.title;var T=document.__sekkaTitle;if(lang!=="en"){document.title=T;return}var m=T.match(/^(.*) \| سكة$/);document.title=m?(dict[m[1]]||m[1])+" | Sekka":(dict[T]||T)}
 function set(lang){
  const next=lang==="en"?"en":"ar",en=next==="en";
  document.documentElement.lang=next;document.documentElement.dir=en?"ltr":"rtl";document.documentElement.dataset.lang=next;
  try{localStorage.setItem("sekka-lang",next)}catch(e){}
  translate(document.body,next);setTitle(next);
  const b=document.getElementById("langBtn");if(b){b.textContent=en?"العربية":"English";b.setAttribute("aria-label",en?"التبديل إلى العربية":"Switch to English");b.setAttribute("title",en?"Switch language to Arabic":"Switch language to English");b.setAttribute("aria-pressed",en?"true":"false");}
 }
 window.sekkaToggleLanguage=function(){set(document.documentElement.lang==="ar"?"en":"ar");return false;};
 // Delegated capture handler survives header re-rendering and prevents other
 // navigation handlers from swallowing the language-button click.
 if(!document.documentElement.dataset.sekkaLanguageDelegated){
  document.documentElement.dataset.sekkaLanguageDelegated="1";
  window.addEventListener("click",function(event){
   const target=event.target;
   const button=target&&target.closest?target.closest("#langBtn"):null;
   if(!button)return;
   event.preventDefault();
   event.stopImmediatePropagation();
   const current=document.documentElement.lang==="en"?"en":"ar";
   set(current==="ar"?"en":"ar");
  },true);
 }
 const initial=(()=>{try{return localStorage.getItem("sekka-lang")==="en"?"en":"ar"}catch(e){return "ar"}})();
 set(initial);
 // Language changes are handled by the delegated capture listener above.
 let translateTimer=0;
 const observer=new MutationObserver(function(records){
  if(document.documentElement.lang!=="en"||translateTimer)return;
  if(!records.some(r=>(r.addedNodes&&r.addedNodes.length)||r.type==="characterData"))return;
  translateTimer=setTimeout(function(){translateTimer=0;if(document.documentElement.lang==="en")translate(document.body,"en")},160);
 });
 observer.observe(document.body,{childList:true,subtree:true});
})();
</script>

<script>
(function(){
  function applyTheme(theme){
    var dark=theme==="dark";
    document.documentElement.dataset.theme=dark?"dark":"light";
    try{localStorage.setItem("sekka-theme",dark?"dark":"light")}catch(e){}
    var b=document.getElementById("themeBtn");
    if(b){b.textContent=dark?"☀":"◐";b.setAttribute("aria-label",dark?"Switch to light mode":"Switch to dark mode");b.setAttribute("aria-pressed",dark?"true":"false");}
  }
  var saved="light";
  try{saved=localStorage.getItem("sekka-theme")==="dark"?"dark":"light"}catch(e){}
  applyTheme(saved);
  document.addEventListener("click",function(ev){
    var b=ev.target&&ev.target.closest?ev.target.closest("#themeBtn"):null;
    if(!b)return;
    ev.preventDefault();ev.stopPropagation();
    applyTheme(document.documentElement.dataset.theme==="dark"?"light":"dark");
  },true);
})();
</script>
</body></html>`;

// ===== صفحات الموقع: بنقسّم HTML الرئيسي لصفحات منفصلة =====
const NAV = [["/", "الرئيسية"], ["/services", "الخدمات"], ["/catalog", "بيانات السيارات"], ["/ai", "الميكانيكي الذكي"], ["/dtc", "أكواد الأعطال"], ["/garage", "جراجي"], ["/emergency", "طوارئ"], ["/guide", "دليل الأعطال"], ["/tools", "حاسبات"]];
const CTA_HTML = '<section id="cta"><div class="card" style="text-align:center"><h2 style="margin-top:0">جاهز تطلب خدمة؟</h2><p>اختار الخدمة وابعت بياناتك، وهنتواصل معاك.</p><a class="btn" href="/request">اطلب خدمة ←</a></div></section>\n';
const PAGES = {
  "/": { parts: ["hero", "stats", "partners", "invite"] },
  "/services": { title: "الخدمات", desc: "كل خدمات سكة: ميكانيكا، تكييف، كهرباء، سمكرة، ونش، قطع غيار، بطاريات، تأمين وتراخيص وأكتر.", parts: ["services", "cta"] },
  "/catalog": { title: "بيانات السيارات", desc: "ابحث عن بيانات سيارتك بالماركة والموديل والسنة، وشوف أكواد الأعطال ومعلومات الصيانة.", parts: ["catalog", "cta"] },
  "/ai": { title: "الميكانيكي الذكي", desc: "اسأل الميكانيكي الذكي عن أي عطل في سيارتك واحصل على إرشاد مبدئي.", parts: ["ai", "cta"] },
  "/dtc": { title: "أكواد الأعطال والتشخيص", desc: "ابحث بكود العطل DTC، وجرّب شجرة التشخيص التفاعلية، واطبع تقرير تشخيص.", parts: ["dtc", "cta"] },
  "/library": { title: "مكتبة الكتالوجات الفنية", desc: "فهرس كتالوجات فنية (أدلة خدمة وإصلاح ومخططات وقطع غيار) مع مصدر كل كتالوج.", parts: ["library"] },
  "/search": { title: "بحث شامل", desc: "ابحث في أكواد الأعطال والسيارات والمقالات، وفكّ رقم الشاسيه VIN.", parts: ["search"] },
  "/garage": { title: "جراجي", desc: "سجّل تذكيرات الرخصة والصيانة ومصاريف عربيتك، وفعّل الإشعارات.", parts: ["garage"] },
  "/emergency": { title: "طوارئ", desc: "أرقام الطوارئ وخدمات قريبة منك على الطريق.", parts: ["emergency", "cta"] },
  "/guide": { title: "دليل الأعطال", desc: "دليل الأعطال الشائعة ونصايح قبل شراء سيارة مستعملة.", parts: ["guide", "cta"] },
  "/tools": { title: "حاسبات وجدول الصيانة", desc: "حاسبات سكة: تكلفة المشوار وقسط العربية وجدول صيانة حسب العداد.", parts: ["tools", "planner"] },
  "/request": { title: "اطلب خدمة", desc: "اطلب خدمة لسيارتك: ميكانيكا، تكييف، ونش، قطع غيار وأكتر.", parts: ["request", "invite"] }
};
const _pageCache = {};
function buildPage(path) {
  if (_pageCache[path]) return _pageCache[path];
  const cfg = PAGES[path];
  const mainAt = HTML.indexOf('<main class="shell">'), endAt = HTML.indexOf("</main>");
  const cut = re => { const m = HTML.match(re); return m ? m[0] : ""; };
  const sec = id => cut(new RegExp('<section id="' + id + '"[\\s\\S]*?</section>\\n?'));
  const blocks = {
    hero: cut(/<div class="hero" id="home">[\s\S]*?<\/aside><\/div>\n?/),
    perks: cut(/<div class="perks">.*\n?/),
    invite: cut(/<p class="hint" style="text-align:center">عندك ورشة.*?<\/p>\n?/),
    cta: CTA_HTML,
    featured: (() => {
      const all = sec("services").match(/<button type="button" class="service svc"[\s\S]*?<\/button>/g) || [];
      return '<section id="featured"><div class="section-title"><div><span class="eyebrow">خدمات سكة</span><h2>نساعدك في إيه؟</h2></div><p><a href="/services">كل الخدمات ←</a></p></div><div class="grid4">' + all.slice(0, 8).join("\n") + '</div><p style="text-align:center;margin-top:14px"><a class="btn secondary" href="/services">شوف كل الخدمات (' + all.length + ') ←</a></p></section>\n';
    })()
  };
  const body = cfg.parts.map(id => blocks[id] != null ? blocks[id] : sec(id)).join("\n");
  const nav = '<nav aria-label="التنقل">' + NAV.map(([h, t]) => '<a href="' + h + '"' + (h === path ? ' class="active"' : "") + ">" + t + "</a>").join("") + '<a href="/request" class="cta' + (path === "/request" ? " active" : "") + '">اطلب خدمة</a></nav>';
  let head = HTML.slice(0, mainAt).replace(/<nav aria-label="التنقل">[\s\S]*?<\/nav>/, nav);
  if (cfg.title) {
    head = head.replace(/<title>[\s\S]*?<\/title>/, "<title>" + cfg.title + " | سكة</title>").replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="' + cfg.desc + '">');
  }
  head = head.replace("</head>", '<link rel="canonical" href="__O__' + path + '"></head>');
  const out = head + '<main class="shell' + (path === "/" ? "" : " page-inner") + '">\n' + body + "\n" + HTML.slice(endAt);
  return (_pageCache[path] = out);
}
function renderPage(path, origin) {
  return buildPage(path).replace("<!--GUIDES-->", guideCards()).split("__O__").join(origin);
}


const reply = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

function clean(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function validEgyptPhone(value) {
  const v = clean(value, 30).replace(/[^\d+]/g, "").replace(/^(\+?20|0020)/, "0");
  return /^01[0125]\d{8}$/.test(v);
}
async function turnstileOk(env, req, token) {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITEKEY) return true;
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  try {
    const fd = new FormData();
    fd.append("secret", env.TURNSTILE_SECRET);
    fd.append("response", token);
    const ip = req.headers.get("cf-connecting-ip");
    if (ip) fd.append("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: fd });
    const d = await r.json();
    return d.success === true;
  } catch (e) { console.log("turnstile", String(e)); return false; }
}
const TS_FAIL = { error: "فشل التحقق الأمني. أعد تحميل الصفحة وحاول تاني." };
async function visitorKey(req) {
  const raw = req.headers.get("cf-connecting-ip") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function getAppLimits(db) {
  const defaults = { perVisitor: PER_VISITOR, perDay: PER_DAY, perRequests: PER_REQUESTS };
  try {
    await db.prepare("CREATE TABLE IF NOT EXISTS app_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
    const rows = await db.prepare("SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN ('ai_per_visitor','ai_per_day','service_requests_per_visitor')").all();
    const map = Object.fromEntries((rows.results || []).map(x => [x.setting_key, Number(x.setting_value)]));
    return {
      perVisitor: Number.isInteger(map.ai_per_visitor) && map.ai_per_visitor >= 1 && map.ai_per_visitor <= 200 ? map.ai_per_visitor : defaults.perVisitor,
      perDay: Number.isInteger(map.ai_per_day) && map.ai_per_day >= 1 && map.ai_per_day <= 10000 ? map.ai_per_day : defaults.perDay,
      perRequests: Number.isInteger(map.service_requests_per_visitor) && map.service_requests_per_visitor >= 1 && map.service_requests_per_visitor <= 100 ? map.service_requests_per_visitor : defaults.perRequests
    };
  } catch (e) { console.log("app settings read", String(e)); return defaults; }
}
async function saveAppLimits(db, limits) {
  await db.prepare("CREATE TABLE IF NOT EXISTS app_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  const pairs = [["ai_per_visitor", limits.perVisitor], ["ai_per_day", limits.perDay], ["service_requests_per_visitor", limits.perRequests]];
  await db.batch(pairs.map(([k, v]) => db.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_at=CURRENT_TIMESTAMP").bind(k, String(v))));
}
async function takeLimit(db, key, limit) {
  const day = new Date().toISOString().slice(0, 10);
  const result = await db.prepare(
    `INSERT INTO ai_usage (usage_key, usage_day, count)
     VALUES (?, ?, 1)
     ON CONFLICT(usage_key, usage_day) DO UPDATE SET count = count + 1
     WHERE count < ?
     RETURNING count`
  ).bind(key, day, limit).first();
  return !!result;
}
function headers(extra = {}) {
  return {
    "content-type": "text/html; charset=utf-8",
    "x-content-type-options": "nosniff",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "content-security-policy": "default-src 'self' https: data:; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://generativelanguage.googleapis.com; img-src 'self' data: https:; base-uri 'self'; form-action 'self' https://wa.me",
    ...extra
  };
}


const PRIVACY_HTML = String.raw`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>سياسة الخصوصية وشروط الاستخدام — سكة</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png"><style>.brandline{font:800 22px system-ui}.brandline a{display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit}body{font:16px/1.9 system-ui,"Segoe UI",Tahoma,sans-serif;margin:0;background:#f6f7f9;color:#1b2430}main{max-width:760px;margin:0 auto;padding:24px 16px 56px}h1{font-size:26px}h2{font-size:19px;margin-top:28px}a{color:#0b5fd1}li{margin:4px 0}@media(prefers-color-scheme:dark){body{background:#12171d;color:#e6eaf0}a{color:#7db4ff}}</style></head>
<body><main>
<div class="brandline"><a href="/"><img src="/logo.svg" width="34" height="34" alt="سكة">سِكّة</a></div>
<p><a href="/">← الرجوع لسكة</a></p>
<h1>سياسة الخصوصية وشروط الاستخدام</h1>
<p>آخر تحديث: ديسمبر 2026. الصفحة دي بتشرح بشكل بسيط إيه البيانات اللي سكة بتجمعها وبتستخدمها ليه.</p>
<h2>البيانات اللي بنحفظها</h2>
<ul>
<li><b>طلب الصيانة:</b> الاسم، رقم الموبايل، بيانات السيارة، المكان ووصف المشكلة. بتتحفظ في قاعدة بيانات سكة عشان نتواصل معاك أو مع ورشة مناسبة.</li>
<li><b>حدود الاستخدام:</b> بنحسب عدد المحاولات اليومية لكل زائر باستخدام بصمة مشفّرة (SHA-256) من عنوان الـ IP، ومش بنخزن الـ IP نفسه.</li>
<li><b>جراجي (التذكيرات والمصاريف):</b> بتتخزن في متصفحك أنت بس، ومبتتبعتش لسكة.</li>
<li>الإشعارات (اختيارية) بتشتغل محليًا في متصفحك، ومبتبعتش بيانات لسكة.</li>
<li>مفيش حسابات ولا كوكيز إعلانات في الموقع.</li>
</ul>
<h2>المساعد الذكي والبحث من الويب</h2>
<p>الأسئلة اللي بتكتبها للميكانيكي الذكي وبيانات السيارة في البحث بتتبعت لمزودي خدمة خارجيين لتوليد الرد والبحث في الويب (Groq وTavily، أو Google Gemini كبديل). متكتبش فيها اسمك أو رقمك أو أي بيانات شخصية. الردود إرشاد مبدئي وممكن تكون غلط، وليست بديلاً عن فحص مختص.</p>
<h2>التحقق الأمني</h2>
<p>ممكن نستخدم Cloudflare Turnstile لمنع الرسائل الآلية، وهو بيشتغل حسب سياسة Cloudflare.</p>
<h2>مشاركة البيانات</h2>
<p>بنستخدم بيانات الطلب للتواصل معاك أو مع ورشة لتنفيذ الخدمة اللي طلبتها. مش بنبيع بياناتك. لو بعتّ التفاصيل عبر واتساب فهي بتخضع لسياسة واتساب.</p>
<h2>حذف بياناتك</h2>
<p>تقدر تطلب حذف طلبك أو بياناتك في أي وقت بالتواصل معانا على واتساب 01067816535 مع ذكر رقم الطلب.</p>
<h2>شروط الاستخدام</h2>
<ul>
<li>سكة وسيط للتواصل ولا تضمن تشخيصاً أو سعراً قبل الفحص، ومش مسؤولة عن جودة عمل أي ورشة.</li>
<li>المعلومات والمواصفات المعروضة مرجعية، راجعها مع كتالوج الوكيل قبل أي قرار.</li>
<li>الحاسبات تقريبية والأرقام المثال مش أسعار حقيقية.</li>
<li>ممنوع استخدام الموقع لإرسال بيانات غير حقيقية أو الإساءة للخدمة أو إرسال طلبات آلية.</li>
<li>لو في خطر على السلامة (فرامل، توجيه، دخان، رائحة وقود) أوقف العربية في مكان آمن واتصل بالإسعاف 123 أو الشرطة 122.</li>
</ul>
</main></body></html>`;

const ADMIN_HTML = String.raw`<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>لوحة تحكم سِكّة</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:20px;background:#f3f6f4;color:#172820;font:16px system-ui,Arial}main{max-width:1000px;margin:auto}.card{background:#fff;padding:20px;margin:14px 0;border-radius:14px;box-shadow:0 3px 15px #0001}input,button,select{font:inherit;padding:11px;border:1px solid #ccd8d1;border-radius:8px}input{width: min(100%,420px)}button{background:#087451;color:#fff;border:0;cursor:pointer;margin:4px}#app{display:none}.error{color:#b42318}.stats{display:flex;gap:10px;flex-wrap:wrap}.stat{background:#e8f2ed;padding:14px;border-radius:10px;min-width:130px}table{border-collapse:collapse;width:100%;min-width:760px}td,th{padding:10px;border-bottom:1px solid #e5e9e6;text-align:right}.scroll{overflow:auto}#msg{min-height:24px}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #7bc5a3;outline-offset:2px}.scroll{border-radius:8px}@media(max-width:600px){body{padding:10px}main{width:100%}.card{padding:13px}.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.stat{min-width:0}h1{font-size:22px}input{width:100%;margin:4px 0}table{font-size:13px}td,th{padding:8px}}
</style></head><body><main>
<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><h1>لوحة تحكم سِكّة</h1><button id="adminLang" type="button" style="background:#344b40">English</button></div>
<section class="card" id="login"><p>أدخل رمز الإدارة ADMIN_TOKEN</p><input id="token" type="password" autocomplete="current-password" placeholder="رمز الإدارة"><button id="go" type="button">دخول</button><p id="msg" class="error"></p></section>
<section id="app"><div class="stats"><div class="stat">كل الطلبات: <b id="total">0</b></div><div class="stat">جديدة: <b id="fresh">0</b></div><div class="stat">مكتملة: <b id="done">0</b></div></div>
<div class="card"><button id="refresh" type="button">تحديث</button><button id="out" type="button">خروج</button><input id="rqSearch" placeholder="بحث في الطلبات (اسم، موبايل، خدمة...)"><select id="filter"><option value="all">كل الحالات</option><option value="new">جديد</option><option value="contacted">تم التواصل</option><option value="in_progress">قيد التنفيذ</option><option value="done">مكتمل</option><option value="cancelled">ملغي</option></select><p id="status"></p><div class="scroll"><table><thead><tr><th>التاريخ</th><th>العميل</th><th>السيارة</th><th>الخدمة والمشكلة</th><th>المكان</th><th>الحالة</th></tr></thead><tbody id="rows"></tbody></table></div></div>
<div class="card"><h2>الإعلانات والموردين</h2><form id="spForm"><input id="spName" maxlength="80" placeholder="اسم المعلن" required><input id="spCat" maxlength="40" placeholder="النوع (ورشة، قطع غيار...)"><input id="spDesc" maxlength="200" placeholder="وصف قصير"><input id="spPhone" placeholder="موبايل 01xxxxxxxxx"><input id="spLink" placeholder="رابط https:// (اختياري)"><button type="submit">إضافة</button></form><p id="spMsg"></p><div class="scroll"><table><tbody id="spRows"></tbody></table></div></div>
<div class="card"><h2>نظرة عامة</h2><div class="stats" id="ovStats"></div><p id="ovLimits" class="error" style="color:#4d6359"></p></div>
<div class="card"><h2>إعدادات حدود الاستخدام</h2><p>تعديل الحدود اليومية للمساعد الذكي وطلبات الخدمة. القيم تُحفظ في D1 ولا تحتاج إلى Migration يدوية.</p><form id="limitsForm"><label>عمليات الذكاء الاصطناعي لكل زائر يومياً<input id="limVisitor" type="number" min="1" max="200" required></label><label>إجمالي عمليات الذكاء الاصطناعي يومياً لكل الزوار<input id="limDay" type="number" min="1" max="10000" required></label><label>طلبات الخدمة لكل زائر يومياً<input id="limRequests" type="number" min="1" max="100" required></label><button type="submit">حفظ الحدود</button></form><p id="limMsg" role="status"></p></div>
<div class="card"><h2>إدارة أكواد الأعطال</h2><p style="color:#4d6359;font-size:14px">أضف كود أو عدّله من مصدر موثوق. الأكواد المُدخلة هنا بتتعلّم بأنها من إدخال الإدارة.</p><form id="dtForm"><input id="dtId" type="hidden"><input id="dtCode" maxlength="5" placeholder="الكود مثل P0300" required><input id="dtTitle" maxlength="200" placeholder="الاسم / الوصف" required><input id="dtSys" maxlength="60" placeholder="النظام (محرك، فرامل...)"><select id="dtSev"><option>متوسط</option><option>منخفض</option><option>عالي</option></select><input id="dtMake" maxlength="60" placeholder="الماركة (فاضي = كود عام)"><input id="dtModel" maxlength="80" placeholder="الموديل (اختياري)"><input id="dtSym" maxlength="600" placeholder="أعراض / ملاحظات"><button type="submit">حفظ</button><button type="button" id="dtReset">جديد</button></form><p id="dtMsg"></p><button type="button" class="tgl" data-t="dtWrap">عرض الأكواد</button><div id="dtWrap" style="display:none"><input id="dtSearch" placeholder="ابحث في الأكواد"><table><tbody id="dtRows"></tbody></table></div></div>
<div class="card"><h2>مكتبة الكتالوجات</h2><p style="color:#4d6359;font-size:14px">أضف فهرس كتالوج بمصدره ورابطه (https). لا ترفع ملفات محمية، الرابط يفتح من موقع المصدر.</p><form id="lbForm"><input id="lbTitle" maxlength="200" placeholder="عنوان الكتالوج" required><select id="lbKind"><option value="vehicle_db">قاعدة بيانات مركبات</option><option value="service_manual">دليل خدمة</option><option value="repair_manual">دليل إصلاح</option><option value="wiring">مخططات توصيل</option><option value="parts_catalog">كتالوج قطع</option><option value="other">أخرى</option></select><input id="lbMake" maxlength="60" placeholder="الماركة"><input id="lbModel" maxlength="80" placeholder="الموديل"><input id="lbFrom" type="number" placeholder="من سنة"><input id="lbTo" type="number" placeholder="إلى سنة"><input id="lbDesc" maxlength="500" placeholder="وصف قصير"><input id="lbSrc" maxlength="120" placeholder="اسم المصدر (إجباري)" required><input id="lbUrl" maxlength="500" placeholder="رابط المصدر https://... (أو ارفع ملف)"><label style="display:block">أو ارفع ملف (PDF / CSV / TXT / JSON / صورة، حتى 1 ميجا)<input id="lbFile" type="file" accept=".pdf,.csv,.txt,.json,.png,.jpg,.jpeg,.webp"></label><input id="lbLic" maxlength="200" placeholder="ملاحظة الترخيص"><button type="submit">إضافة</button></form><p id="lbMsg"></p><button type="button" class="tgl" data-t="lbWrap">عرض الكتالوجات والموديلات</button><div id="lbWrap" style="display:none"><table><tbody id="lbRows"></tbody></table></div></div>
<div class="card"><h2>استيراد كتالوج CSV</h2><p style="color:#4d6359;font-size:14px">نزّل القالب، املاه من مصادر موثوقة، وارفعه هنا. أي صف من غير الماركة والموديل والسنة واسم المصدر بيتم تخطيه. الصفوف المكررة لا تتكرر.</p><div><button type="button" id="imTpl">تنزيل القالب</button> <input id="imFile" type="file" accept=".csv"> <button type="button" id="imGo">استيراد</button></div><p id="imMsg"></p></div>
<div class="card"><h2>استيراد كتالوج ضخم (ماركات / موديلات / محركات)</h2><p style="color:#4d6359;font-size:14px">ارفع ملف makes-models.csv ثم engines.csv. الاستيراد على دفعات ويتخطى المكرر، فتقدر تعيده لو اتقطع.</p><input id="bkSrc" maxlength="120" placeholder="اسم المصدر (إجباري)"><input id="bkUrl" maxlength="500" placeholder="رابط المصدر https://... (اختياري)"><input id="bkLic" maxlength="200" placeholder="الترخيص"><div><label>makes-models.csv <input id="bkModels" type="file" accept=".csv"></label> <button type="button" id="bkGoM">استيراد الموديلات</button></div><div><label>engines.csv <input id="bkEngines" type="file" accept=".csv"></label> <button type="button" id="bkGoE">استيراد المحركات</button></div><p id="bkMsg"></p></div>
<div class="card"><h2>تصدير وسجل النظام</h2><div><button type="button" id="exReq">تصدير الطلبات CSV</button><button type="button" id="exDtc">تصدير أكواد الأعطال CSV</button><button type="button" id="erClear">مسح سجل الأخطاء</button></div><p id="exMsg"></p><h3>آخر الأخطاء</h3><table><tbody id="erRows"></tbody></table></div>
</section>
</main><script>
(function(){
var token=sessionStorage.getItem("sekka_admin_token")||"",items=[],rqQ="";
function el(id){return document.getElementById(id)}
function esc(v){return String(v==null?"":v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function logout(){token="";sessionStorage.removeItem("sekka_admin_token");el("app").style.display="none";el("login").style.display="block"}
async function api(method,body){var opt={method:method||"GET",headers:{"authorization":"Bearer "+token,"content-type":"application/json"}};if(body)opt.body=JSON.stringify(body);var response=await fetch("/api/admin/requests",opt);var data=await response.json().catch(function(){return {error:"استجابة الخادم غير مفهومة"}});if(!response.ok)throw new Error(data.error||("خطأ HTTP "+response.status));return data}
function render(){var f=el("filter").value,labels={new:"جديد",contacted:"تم التواصل",in_progress:"قيد التنفيذ",done:"مكتمل",cancelled:"ملغي"};var rows=items.filter(function(x){return (f==="all"||x.status===f)&&(!rqQ||[x.name,x.phone,x.service,x.location,x.make,x.model,x.problem].join(" ").toLowerCase().indexOf(rqQ)>-1)});el("rows").innerHTML=rows.map(function(x){return "<tr><td>"+esc(new Date(x.created_at).toLocaleString(document.documentElement.lang==="en"?"en-US":"ar-EG"))+"</td><td><b>"+esc(x.name)+"</b><br>"+esc(x.phone)+"</td><td>"+esc(x.make)+" "+esc(x.model)+"<br>"+esc(x.year||"")+" "+esc(x.engine||"")+"</td><td>"+esc(x.service)+"<br>"+esc(x.problem||"—")+"</td><td>"+esc(x.location)+"</td><td><select data-id='"+esc(x.id)+"'>"+Object.keys(labels).map(function(k){return "<option value='"+k+"' "+(x.status===k?"selected":"")+">"+labels[k]+"</option>"}).join("")+"</select></td></tr>"}).join("")||"<tr><td colspan='6'>لا توجد طلبات.</td></tr>";Array.prototype.forEach.call(document.querySelectorAll("select[data-id]"),function(sel){sel.onchange=async function(){try{await api("PATCH",{id:sel.getAttribute("data-id"),status:sel.value});await load()}catch(e){el("status").textContent=e.message}}})}
async function load(){el("status").textContent="جارٍ تحميل الطلبات...";try{var d=await api("GET");items=d.requests||[];el("total").textContent=d.stats.total||0;el("fresh").textContent=d.stats.new||0;el("done").textContent=d.stats.done||0;render();el("status").textContent="تم تحميل البيانات"}catch(e){el("status").textContent=e.message;if(e.message.indexOf("مصرح")!==-1)logout()}}
el("token").addEventListener("keydown",function(ev){if(ev.key==="Enter")el("go").click()});el("go").onclick=async function(){token=el("token").value.trim();if(!token){el("msg").textContent="أدخل رمز الإدارة أولاً";return}el("msg").textContent="جارٍ التحقق...";try{var d=await api("GET");sessionStorage.setItem("sekka_admin_token",token);el("msg").textContent="";el("login").style.display="none";el("app").style.display="block";items=d.requests||[];el("total").textContent=d.stats.total||0;el("fresh").textContent=d.stats.new||0;el("done").textContent=d.stats.done||0;render();el("status").textContent="تم تحميل البيانات";spLoad();ovLoad();dtLoad();lbLoad();erLoad()}catch(e){el("msg").textContent=e.message;token=""}};
async function sapi(method,body){var opt={method:method,headers:{"authorization":"Bearer "+token,"content-type":"application/json"}};if(body)opt.body=JSON.stringify(body);var r=await fetch("/api/admin/sponsors",opt);var d=await r.json().catch(function(){return {error:"استجابة غير مفهومة"}});if(!r.ok)throw new Error(d.error||"خطأ");return d}
async function spLoad(){try{var d=await sapi("GET");el("spRows").innerHTML=(d.sponsors||[]).map(function(x){return "<tr><td><b>"+esc(x.name)+"</b><br>"+esc(x.category||"")+"</td><td>"+esc(x.description||"")+"<br>"+esc(x.phone||"")+" "+esc(x.link||"")+"</td><td>"+(x.active?"ظاهر":"مخفي")+"</td><td><button data-sp='"+esc(x.id)+"' data-a='"+(x.active?0:1)+"' type='button'>"+(x.active?"إخفاء":"إظهار")+"</button><button data-sp='"+esc(x.id)+"' data-del='1' type='button' style='background:#b42318'>حذف</button></td></tr>"}).join("")||"<tr><td>مفيش إعلانات.</td></tr>";Array.prototype.forEach.call(document.querySelectorAll("button[data-sp]"),function(b){b.onclick=async function(){try{if(b.getAttribute("data-del"))await sapi("PATCH",{id:b.getAttribute("data-sp"),delete:true});else await sapi("PATCH",{id:b.getAttribute("data-sp"),active:b.getAttribute("data-a")==="1"});spLoad()}catch(e){el("spMsg").textContent=e.message}}})}catch(e){el("spMsg").textContent=e.message}}
el("spForm").onsubmit=async function(ev){ev.preventDefault();try{await sapi("POST",{name:el("spName").value,category:el("spCat").value,description:el("spDesc").value,phone:el("spPhone").value,link:el("spLink").value});el("spForm").reset();el("spMsg").textContent="تمت الإضافة";spLoad()}catch(e){el("spMsg").textContent=e.message}};
async function gapi(path,method,body){var opt={method:method||"GET",headers:{"authorization":"Bearer "+token,"content-type":"application/json"}};if(body)opt.body=JSON.stringify(body);var r=await fetch(path,opt);var d=await r.json().catch(function(){return {error:"استجابة غير مفهومة"}});if(!r.ok)throw new Error(d.error||"خطأ");return d}
async function ovLoad(){try{var d=await gapi("/api/admin/overview");var L=[["الطلبات",d.requests],["أكواد الأعطال",d.dtc],["أكواد من الإدارة",d.dtcManual],["أسئلة AI اليوم",d.aiToday],["أسئلة AI آخر 7 أيام",d.aiWeek],["زوار AI اليوم",d.visitors],["إعلانات فعّالة",d.sponsors]];el("ovStats").innerHTML=L.map(function(x){return "<div class=\"stat\">"+esc(x[0])+": <b>"+esc(x[1])+"</b></div>"}).join("");el("ovLimits").textContent="حدود الاستخدام الحالية محفوظة في قاعدة البيانات (أو القيم الافتراضية عند عدم وجود إعدادات).";el("limVisitor").value=d.limits.perVisitor;el("limDay").value=d.limits.perDay;el("limRequests").value=d.limits.perRequests;}catch(e){}}
var dtItems=[];
async function dtLoad(){try{var d=await gapi("/api/admin/dtc?q="+encodeURIComponent(el("dtSearch").value));dtItems=d.items||[];el("dtRows").innerHTML=dtItems.map(function(x,i){return "<tr><td><b>"+esc(x.code)+"</b></td><td>"+esc(x.title)+"<br><small>"+esc(x.make||"عام")+" "+esc(x.model||"")+" · "+esc(x.severity)+"</small></td><td><button type=\"button\" data-e=\""+i+"\">تعديل</button> <button type=\"button\" data-d=\""+x.id+"\">حذف</button></td></tr>"}).join("")}catch(e){el("dtMsg").textContent=e.message}}
el("dtRows").onclick=async function(ev){var t=ev.target;if(t.dataset.e!=null){var x=dtItems[Number(t.dataset.e)];el("dtId").value=x.id;el("dtCode").value=x.code;el("dtTitle").value=x.title;el("dtSys").value=x.system;el("dtSev").value=x.severity;el("dtMake").value=x.make;el("dtModel").value=x.model;el("dtSym").value=x.symptoms;window.scrollTo(0,el("dtForm").offsetTop)}else if(t.dataset.d){if(!window.confirm("حذف الكود؟"))return;try{await gapi("/api/admin/dtc","DELETE",{id:Number(t.dataset.d)});dtLoad();ovLoad()}catch(e){el("dtMsg").textContent=e.message}}};
el("dtForm").onsubmit=async function(ev){ev.preventDefault();try{await gapi("/api/admin/dtc","POST",{id:el("dtId").value,code:el("dtCode").value,title:el("dtTitle").value,system:el("dtSys").value,severity:el("dtSev").value,make:el("dtMake").value,model:el("dtModel").value,symptoms:el("dtSym").value});el("dtForm").reset();el("dtId").value="";el("dtMsg").textContent="تم الحفظ";dtLoad();ovLoad()}catch(e){el("dtMsg").textContent=e.message}};
el("dtReset").onclick=function(){el("dtForm").reset();el("dtId").value=""};
el("limitsForm").onsubmit=async function(ev){ev.preventDefault();el("limMsg").textContent="جارٍ حفظ الحدود...";try{var d=await gapi("/api/admin/limits","POST",{perVisitor:Number(el("limVisitor").value),perDay:Number(el("limDay").value),perRequests:Number(el("limRequests").value)});el("limMsg").textContent="تم حفظ الحدود الجديدة بنجاح.";el("ovLimits").textContent="الحدود الحالية: "+d.limits.perVisitor+" لكل زائر، "+d.limits.perDay+" إجمالي يومي، "+d.limits.perRequests+" طلبات خدمة لكل زائر."}catch(e){el("limMsg").textContent=e.message}};el("dtSearch").oninput=function(){clearTimeout(window.__dt);window.__dt=setTimeout(dtLoad,350)};
async function lbLoad(){try{var d=await gapi("/api/admin/library");el("lbRows").innerHTML=(d.items||[]).map(function(x){return "<tr><td><b>"+esc(x.title)+"</b><br><small>"+esc(x.make||"")+" "+esc(x.model||"")+" · "+esc(x.source_name||"")+(x.file_id?" · ملف":"")+"</small></td><td><button type=\"button\" data-l=\""+x.id+"\">حذف</button></td></tr>"}).join("")}catch(e){el("lbMsg").textContent=e.message}}
var IM_HEAD="make,model,generation,year,market,body_type,trim,engine_code,engine_type,displacement_cc,cylinders,power_kw,torque_nm,fuel_type,transmission,drivetrain,dimensions_mm,curb_weight_kg,tyre_size,oil_grade,engine_oil_capacity_l,coolant_type,brake_fluid,service_interval_km,service_interval_months,maintenance_operation,maintenance_details,maintenance_parts,part_name,part_number_oem,part_number_aftermarket,part_brand,part_compatibility,wiring_diagram_url,service_manual_url,owner_manual_url,parts_catalog_url,diagnostic_info_url,source_name,source_url,license,verification_status,last_verified_date,notes";
function csvParse(t){var rows=[],row=[],f="",q=false,i=0;if(t.charCodeAt(0)===65279)t=t.slice(1);for(;i<t.length;i++){var c=t[i];if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===","){row.push(f);f=""}else if(c==="\n"||c==="\r"){if(c==="\r"&&t[i+1]==="\n")i++;row.push(f);f="";rows.push(row);row=[]}else f+=c}if(f!==""||row.length){row.push(f);rows.push(row)}return rows.filter(function(r){return r.some(function(x){return x.trim()!==""})})}
el("imTpl").onclick=function(){var a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["\ufeff"+IM_HEAD+"\n"],{type:"text/csv"}));a.download="SEKKA_vehicle_catalog_template.csv";document.body.appendChild(a);a.click();a.remove()};
el("imGo").onclick=async function(){var f=el("imFile").files[0];if(!f){el("imMsg").textContent="اختار ملف CSV الأول";return}try{var rows=csvParse(await f.text());if(rows.length<2){el("imMsg").textContent="الملف مفيهوش صفوف بيانات.";return}var h=rows[0].map(function(x){return x.trim().toLowerCase()});var objs=rows.slice(1).map(function(r,i){var o={__line:i+2};h.forEach(function(k,j){o[k]=r[j]||""});return o});var tot={specs:0,maintenance:0,parts:0,links:0},sk=[];for(var i=0;i<objs.length;i+=40){el("imMsg").textContent="جارٍ الاستيراد "+Math.min(i+40,objs.length)+" / "+objs.length;var d=await gapi("/api/admin/import","POST",{rows:objs.slice(i,i+40)});["specs","maintenance","parts","links"].forEach(function(k){tot[k]+=d[k]||0});sk=sk.concat(d.skipped||[])}el("imMsg").textContent="تم. مواصفات: "+tot.specs+" · صيانة: "+tot.maintenance+" · قطع: "+tot.parts+" · روابط: "+tot.links+(sk.length?" · تم تخطي: "+sk.slice(0,10).join(" | "):"")}catch(e){el("imMsg").textContent=e.message}};
async function bkRun(type,fid){var f=el(fid).files[0];if(!f){el("bkMsg").textContent="اختار الملف الأول";return}if(!el("bkSrc").value.trim()){el("bkMsg").textContent="اكتب اسم المصدر الأول";return}try{var rows=csvParse(await f.text());var h=rows[0].map(function(x){return x.trim().toLowerCase()});var objs=rows.slice(1).map(function(r){var o={};h.forEach(function(k,j){o[k]=r[j]||""});return o});var add=0,sk=0,N=100;for(var i=0;i<objs.length;i+=N){el("bkMsg").textContent="جارٍ الاستيراد "+Math.min(i+N,objs.length)+" / "+objs.length;var d=await gapi("/api/admin/import-bulk","POST",{type:type,source_name:el("bkSrc").value,source_url:el("bkUrl").value,license:el("bkLic").value,rows:objs.slice(i,i+N)});add+=d.added;sk+=d.skipped}el("bkMsg").textContent="تم. تمت معالجة: "+add+" · تم تخطي (بيانات ناقصة): "+sk}catch(e){el("bkMsg").textContent="توقف: "+e.message+" (أعد التشغيل، المكرر بيتخطى)"}}
el("bkGoM").onclick=function(){bkRun("models","bkModels")};el("bkGoE").onclick=function(){bkRun("engines","bkEngines")};
Array.prototype.forEach.call(document.querySelectorAll(".tgl"),function(b){var open0=b.textContent;b.onclick=function(){var w=el(b.getAttribute("data-t")),sh=w.style.display==="none";w.style.display=sh?"block":"none";b.textContent=sh?"إخفاء القائمة":open0}});
el("lbRows").onclick=async function(ev){var id=ev.target.dataset.l;if(!id||!window.confirm("حذف الكتالوج؟"))return;try{await gapi("/api/admin/library","DELETE",{id:Number(id)});lbLoad()}catch(e){el("lbMsg").textContent=e.message}};
function lbRead(f){return new Promise(function(ok,no){if(f.size>1000000){no(new Error("الملف أكبر من 1 ميجا"));return}var r=new FileReader();r.onload=function(){var u=new Uint8Array(r.result),bin="";for(var i=0;i<u.length;i+=8192)bin+=String.fromCharCode.apply(null,u.subarray(i,i+8192));ok(btoa(bin))};r.onerror=function(){no(new Error("تعذر قراءة الملف"))};r.readAsArrayBuffer(f)})}
el("lbForm").onsubmit=async function(ev){ev.preventDefault();try{var fl=el("lbFile").files[0],fd=fl?{name:fl.name,data:await lbRead(fl)}:null;await gapi("/api/admin/library","POST",{file:fd,title:el("lbTitle").value,kind:el("lbKind").value,make:el("lbMake").value,model:el("lbModel").value,year_from:el("lbFrom").value,year_to:el("lbTo").value,description:el("lbDesc").value,source_name:el("lbSrc").value,source_url:el("lbUrl").value,license_note:el("lbLic").value});el("lbForm").reset();el("lbMsg").textContent="تمت الإضافة";lbLoad()}catch(e){el("lbMsg").textContent=e.message}};
async function erLoad(){try{var d=await gapi("/api/admin/errors");el("erRows").innerHTML=(d.items||[]).map(function(x){return "<tr><td><small>"+esc(x.created_at)+"</small></td><td>"+esc(x.path)+"<br><small>"+esc(x.message)+"</small></td></tr>"}).join("")||"<tr><td>لا توجد أخطاء مسجلة</td></tr>"}catch(e){el("exMsg").textContent=e.message}}
async function dl(type){try{var r=await fetch("/api/admin/export?type="+type,{headers:{"authorization":"Bearer "+token}});if(!r.ok)throw new Error("تعذر التصدير");var b=await r.blob();var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="sekka-"+type+".csv";document.body.appendChild(a);a.click();a.remove();el("exMsg").textContent="تم التصدير"}catch(e){el("exMsg").textContent=e.message}}
el("exReq").onclick=function(){dl("requests")};el("exDtc").onclick=function(){dl("dtc")};
el("erClear").onclick=async function(){try{await gapi("/api/admin/errors","DELETE");erLoad()}catch(e){el("exMsg").textContent=e.message}};
el("rqSearch").oninput=function(){rqQ=el("rqSearch").value.trim().toLowerCase();render()};
el("refresh").onclick=function(){load();spLoad();ovLoad();dtLoad();lbLoad();erLoad()};el("out").onclick=logout;el("filter").onchange=render;
if(token){el("login").style.display="none";el("app").style.display="block";load();spLoad();ovLoad();dtLoad();lbLoad();erLoad()}

// Bilingual admin interface, including rows and messages rendered after API calls.
var adminDict={
"لوحة تحكم سِكّة":"SEKKA Admin Dashboard","أدخل رمز الإدارة ADMIN_TOKEN":"Enter the ADMIN_TOKEN","رمز الإدارة":"Admin token","دخول":"Sign in","كل الطلبات:":"All requests:","جديدة:":"New:","مكتملة:":"Completed:",
"تحديث":"Refresh","خروج":"Log out","كل الحالات":"All statuses","جديد":"New","تم التواصل":"Contacted","قيد التنفيذ":"In progress","مكتمل":"Completed","ملغي":"Cancelled","التاريخ":"Date","العميل":"Customer","السيارة":"Vehicle","الخدمة والمشكلة":"Service & issue","المكان":"Location","الحالة":"Status","لا توجد طلبات.":"No requests found.",
"الإعلانات والموردين":"Sponsors & providers","اسم المعلن":"Sponsor name","النوع (ورشة، قطع غيار...)":"Type (workshop, parts...)","وصف قصير":"Short description","موبايل 01xxxxxxxxx":"Mobile number","رابط https:// (اختياري)":"HTTPS link (optional)","إضافة":"Add","نظرة عامة":"Overview","إدارة أكواد الأعطال":"Manage fault codes","إعدادات حدود الاستخدام":"Usage limits","عمليات الذكاء الاصطناعي لكل زائر يومياً":"Daily AI operations per visitor","إجمالي عمليات الذكاء الاصطناعي يومياً لكل الزوار":"Total daily AI operations","طلبات الخدمة لكل زائر يومياً":"Daily service requests per visitor","حفظ الحدود":"Save limits",
"أضف كود أو عدّله من مصدر موثوق. الأكواد المُدخلة هنا بتتعلّم بأنها من إدخال الإدارة.":"Add or edit a code using a trusted source. Admin-entered codes are marked accordingly.",
"الكود مثل P0300":"Code, e.g. P0300","الاسم / الوصف":"Title / description","النظام (محرك، فرامل...)":"System (engine, brakes...)","متوسط":"Medium","منخفض":"Low","عالي":"High","الماركة (فاضي = كود عام)":"Make (blank = generic)","الموديل (اختياري)":"Model (optional)","أعراض / ملاحظات":"Symptoms / notes","حفظ":"Save","جديد":"New","ابحث في الأكواد":"Search codes","ظاهر":"Visible","مخفي":"Hidden","إخفاء":"Hide","إظهار":"Show","حذف":"Delete","تعديل":"Edit","عام":"General","تم تحميل البيانات":"Data loaded","جارٍ تحميل الطلبات...":"Loading requests...","جارٍ التحقق...":"Verifying...","أدخل رمز الإدارة أولاً":"Enter the admin token first","تمت الإضافة":"Added successfully","تم الحفظ":"Saved successfully","مفيش إعلانات.":"No sponsors yet.","حذف الكود؟":"Delete this code?","الطلبات":"Requests","أكواد الأعطال":"Fault codes","أكواد من الإدارة":"Admin-entered codes","أسئلة AI اليوم":"AI questions today","أسئلة AI آخر 7 أيام":"AI questions in last 7 days","زوار AI اليوم":"AI visitors today","إعلانات فعّالة":"Active sponsors"
};
function adminTranslate(lang){
 var en=lang==="en";document.documentElement.lang=en?"en":"ar";document.documentElement.dir=en?"ltr":"rtl";
 var walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),n;
 while((n=walker.nextNode())){if(!n.nodeValue.trim())continue;var raw=n.__sekkaAdminOriginal||n.nodeValue;if(!n.__sekkaAdminOriginal)n.__sekkaAdminOriginal=raw;var key=raw.trim(),next=en&&adminDict[key]?raw.replace(key,adminDict[key]):raw;if(n.nodeValue!==next)n.nodeValue=next}
 document.querySelectorAll("input,button,select").forEach(function(x){["placeholder","title","aria-label"].forEach(function(a){var v=x.getAttribute(a);if(!v)return;var k="adminOriginal"+a;if(!x.dataset[k])x.dataset[k]=v;var original=x.dataset[k],next=en&&adminDict[original]?adminDict[original]:original;if(v!==next)x.setAttribute(a,next)})});
 var b=el("adminLang");if(b)b.textContent=en?"العربية":"English";
 try{localStorage.setItem("sekka-lang",lang)}catch(e){}
}
var adminInitial="ar";try{adminInitial=localStorage.getItem("sekka-lang")==="en"?"en":"ar"}catch(e){}
adminTranslate(adminInitial);
el("adminLang").onclick=function(){adminTranslate(document.documentElement.lang==="ar"?"en":"ar")};
// Debounce dynamic translations to avoid rescanning the entire dashboard for every DOM mutation.
var adminTranslateTimer=0;
var adminObserver=new MutationObserver(function(){
 if(document.documentElement.lang!=="en"||adminTranslateTimer)return;
 adminTranslateTimer=setTimeout(function(){adminTranslateTimer=0;if(document.documentElement.lang==="en")adminTranslate("en")},180);
});
adminObserver.observe(document.body,{childList:true,subtree:true,characterData:true});
})();
</script></body></html>`;

// ===== مزوّد الذكاء الاصطناعي =====
// الخيار 1: Groq للنص + Tavily للبحث (GROQ_API_KEY و TAVILY_API_KEY). الخيار 2: Gemini (GEMINI_API_KEY).
const aiEnabled = env => !!((env.GROQ_API_KEY && env.TAVILY_API_KEY) || env.GEMINI_API_KEY);
const httpsOnly = u => typeof u === "string" && /^https:\/\//.test(u);
async function runAI(env, o) {
  return env.GROQ_API_KEY && env.TAVILY_API_KEY ? runGroq(env, o) : runGemini(env, o);
}
async function runGroq(env, o) {
  let results = [];
  if (o.search) {
    try {
      const t = await fetch("https://api.tavily.com/search", {
        method: "POST", signal: AbortSignal.timeout(15000),
        headers: { "content-type": "application/json", authorization: "Bearer " + env.TAVILY_API_KEY },
        body: JSON.stringify({ query: o.query, search_depth: "basic", max_results: 5 })
      });
      const td = await t.json().catch(() => ({}));
      if (t.ok) results = (td.results || []).filter(x => httpsOnly(x.url)).slice(0, 5);
      else console.log("Tavily error", t.status, JSON.stringify(td).slice(0, 500));
    } catch (e) { console.log("Tavily connection error", String(e)); }
    if (!results.length && o.requireSources) return { error: "تعذر البحث في الويب حالياً. حاول لاحقاً.", status: 502 };
  }
  const ctx = results.length ? "\n\nنتائج بحث الويب (اعتمد عليها وقل لو لم تكفِ):\n" + results.map((x, i) => "[" + (i + 1) + "] " + clean(x.title, 120) + " - " + clean(x.content, 700)).join("\n") : "";
  let r;
  try {
    r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(o.timeoutMs || 30000),
      headers: { "content-type": "application/json", authorization: "Bearer " + env.GROQ_API_KEY },
      body: JSON.stringify({
        model: clean(env.GROQ_MODEL || "llama-3.3-70b-versatile", 80),
        messages: [{ role: "system", content: o.system }, { role: "user", content: o.prompt + ctx }],
        temperature: o.temperature, max_tokens: o.maxTokens
      })
    });
  } catch (e) {
    console.log("Groq connection error", String(e));
    return { error: e?.name === "TimeoutError" || e?.name === "AbortError" ? "استغرق الاتصال بالمساعد وقتاً أطول من اللازم. حاول مرة أخرى." : "تعذر الاتصال بخدمة المساعد. حاول لاحقاً.", status: 502 };
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { console.log("Groq error", r.status, JSON.stringify(d).slice(0, 800)); return { error: r.status === 429 ? "فيه ضغط على المساعد دلوقتي، جرب بعد شوية." : "تعذر الحصول على رد من المساعد حالياً (Groq " + r.status + (d?.error?.code ? " " + clean(String(d.error.code), 40) : "") + "). حاول لاحقاً.", status: 502 }; }
  const text = String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  return { text, sources: results.map(x => ({ title: clean(x.title || x.url, 120), url: x.url })), searched: results.length > 0 };
}
async function runGemini(env, o) {
  let model = clean(env.GEMINI_MODEL || "gemini-3.8-flash", 80), up, searched = !!o.search;
  try {
    const call = (m, search) => fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(m) + ":generateContent", {
      method: "POST", signal: AbortSignal.timeout(o.timeoutMs || 30000),
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: o.system }] },
        contents: [{ role: "user", parts: [{ text: o.prompt }] }],
        ...(search ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: { temperature: o.temperature, maxOutputTokens: o.maxTokens }
      })
    });
    up = await call(model, searched);
    if (up.status === 404 && !env.GEMINI_MODEL) { model = "gemini-3.6-flash"; up = await call(model, searched); }
    if ((up.status === 400 || up.status === 403) && searched && !o.requireSources) {
      console.log("Search grounding rejected", up.status, (await up.clone().text()).slice(0, 600));
      searched = false; up = await call(model, false);
    }
  } catch (e) {
    console.log("Gemini connection error", String(e));
    return { error: e?.name === "TimeoutError" || e?.name === "AbortError" ? "استغرق الاتصال بالمساعد وقتاً أطول من اللازم. حاول مرة أخرى." : "تعذر الاتصال بخدمة المساعد. حاول لاحقاً.", status: 502 };
  }
  const d = await up.json().catch(() => ({}));
  if (!up.ok) { console.log("Gemini error", up.status, JSON.stringify(d).slice(0, 1200)); return { error: "تعذر الحصول على رد من المساعد حالياً (Gemini " + up.status + (d?.error?.status ? " " + clean(String(d.error.status), 40) : "") + "). حاول لاحقاً.", status: 502 }; }
  const cand = d.candidates?.[0];
  const text = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("\n").trim();
  const seen = new Set();
  const sources = (cand?.groundingMetadata?.groundingChunks || []).map(c => c.web).filter(w => w && httpsOnly(w.uri) && !seen.has(w.uri) && seen.add(w.uri)).slice(0, 6).map(w => ({ title: clean(w.title || w.uri, 120), url: w.uri }));
  return { text, sources, searched: searched && !!cand?.groundingMetadata };
}

const GUIDES = [
  { slug: "engine-oil-change", title: "كل قد إيه تغيّر زيت المحرك؟", desc: "الفاصل الصحيح لتغيير زيت العربية وعلامات إنه محتاج يتغيّر قبل ميعاده.",
    body: [
      ["p", "الفاصل بين تغييرين للزيت بيختلف حسب الشركة ونوع الزيت وطريقة قيادتك. الأصل إنك تتبع الرقم المكتوب في كتيب العربية أو ملصق الصيانة، وهو غالبًا بيتحسب بالكيلومترات أو بالشهور، أيهما أسبق."],
      ["h", "إمتى تغيّره بدري؟"],
      ["ul", ["زحمة شديدة وتشغيل متقطع ومسافات قصيرة كتير.", "حر شديد أو أتربة كتير.", "جر حمولة تقيلة أو قيادة عنيفة.", "العربية بتشتغل ساعات طويلة واقفة والمحرك شغال."]],
      ["h", "علامات إن الزيت محتاج يتغيّر"],
      ["ul", ["لمبة ضغط الزيت أو لمبة الصيانة منورة.", "صوت المحرك بقى أعلى من المعتاد.", "لون الزيت أسود جدًا أو قوامه تقيل ومتسخ على عصا قياس الزيت.", "ريحة حرق أو انخفاض ملحوظ في مستوى الزيت."]],
      ["h", "نصايح"],
      ["ul", ["غيّر الفلتر مع الزيت، لأن الفلتر المسدود يقلل الفايدة.", "استخدم الدرجة والمواصفة اللي الشركة بتحددها لموتورك.", "اتأكد من مستوى الزيت على عصا قياس الزيت كل فترة والعربية على أرض مستوية."]]
    ] },
  { slug: "check-engine-light", title: "لمبة المحرك نورت: أعمل إيه؟", desc: "خطوات عملية لما تنور لمبة الموتور، ومتى توقف العربية فورًا.",
    body: [
      ["p", "لمبة المحرك (Check Engine) معناها إن كمبيوتر العربية سجّل خلل في المحرك أو العادم أو الإشعال. مش كل مرة بتبقى كارثة، لكن لازم تتفحص."],
      ["h", "لو اللمبة ثابتة"],
      ["ul", ["اتأكد إن غطا خزان البنزين مقفول كويس، وده سبب شائع.", "لاحظ إن كان في تغيير في الأداء: رعشة، قلة عزم، زيادة استهلاك.", "احجز فحص بجهاز الكمبيوتر (OBD) في أقرب وقت، وهيطلع لك كود عطل زي P0300."]],
      ["h", "لو اللمبة بتومض"],
      ["p", "الوميض عادة معناه خلل شديد زي فشل إشعال في السلندرات، وممكن يتلف الكتلايزر. قلل السرعة وأوقف العربية في مكان آمن وروح ورشة أو اطلب ونش."],
      ["h", "إمتى توقف فورًا؟"],
      ["ul", ["مؤشر الحرارة عالي أو بخار من الكبوت.", "لمبة ضغط الزيت منورة.", "صوت دق قوي أو دخان أو ريحة حرق."]],
      ["p", "تقدر تكتب كود العطل للميكانيكي الذكي في سكة عشان يشرح لك معناه المبدئي."]
    ] },
  { slug: "buying-used-car", title: "إزاي تفحص عربية مستعملة قبل الشراء", desc: "قايمة فحص بسيطة قبل ما تدفع: الأوراق، الشاسيه، المحرك، والتجربة على الطريق.",
    body: [
      ["h", "الأول: الأوراق"],
      ["ul", ["الرخصة سارية وبيانات الشاسيه والموتور مطابقة للعربية.", "اتأكد إن البايع هو المالك المسجل، واطلب رؤية الأصل.", "اسأل عن المخالفات والأقساط والالتزامات على العربية."]],
      ["h", "الفحص الخارجي"],
      ["ul", ["فروق في لون الدهان أو فواصل غير منتظمة بين الأبواب قد تعني حادثة سابقة.", "حالة الكاوتش وتآكله بشكل غير متساوي قد يدل على مشكلة عفشة.", "تسريب زيت أو مياه تحت العربية."]],
      ["h", "تحت الكبوت وداخل العربية"],
      ["ul", ["لون وحالة الزيت وسائل التبريد.", "تشغيل المحرك على البارد: أي دخان غير طبيعي أو صوت غريب.", "تشغيل كل الكهرباء والتكييف والشبابيك.", "لمبات التابلوه تنور عند التشغيل وتطفي بعدها."]],
      ["h", "التجربة على الطريق"],
      ["ul", ["الفرامل تشتغل بانتظام من غير اهتزاز أو سحب لجنب.", "الدريكسيون ثابت والعربية مش بتشد على ناحية.", "تغيير السرعات سلس."]],
      ["p", "الأفضل تفحصها عند مركز فحص أو ميكانيكي تثق فيه قبل الدفع. ودي نقاط عامة ومش بتغني عن الفحص الفني."]
    ] },
  { slug: "engine-overheating", title: "الموتور سخن: تعمل إيه فورًا؟", desc: "خطوات الأمان عند ارتفاع حرارة المحرك وأسباب ارتفاعها الشائعة.",
    body: [
      ["p", "لو مؤشر الحرارة ارتفع أو ظهر بخار، الاستمرار في القيادة ممكن يتلف الموتور بالكامل."],
      ["h", "اعمل كده"],
      ["ul", ["اركن في مكان آمن بأسرع وقت وطفّي المحرك.", "شغّل فلاشر الطوارئ.", "ما تفتحش غطا الردياتير وهو سخن أبدًا، لأن الضغط والمياه المغلية خطر.", "استنى لحد ما المحرك يبرد تمامًا قبل ما تفحص مستوى المية.", "لو مفيش سبب واضح، اطلب ونش بدل ما تكمل."]],
      ["h", "أسباب شائعة"],
      ["ul", ["نقص مية الردياتير أو تسريب.", "عطل في المروحة أو الثرموستات.", "طلمبة مية ضعيفة أو ردياتير مسدود.", "حجز هواء في دورة التبريد بعد صيانة."]],
      ["p", "حتى لو الحرارة نزلت، اعمل فحص لنظام التبريد، لأن الشكل المتكرر بيضر الجوان والرأس."]
    ] },
  { slug: "tyre-care", title: "العناية بالكاوتش: الضغط والتآكل والعمر", desc: "نصايح بسيطة تطوّل عمر الإطارات وتزود الأمان.",
    body: [
      ["h", "الضغط"],
      ["p", "الضغط الموصى به مكتوب غالبًا على ملصق عند باب السواق أو في الكتيب. افحصه والكاوتش بارد، وكل فترة منتظمة. الضغط الناقص بيزود الاستهلاك والتآكل، والزايد بيقلل التماسك."],
      ["h", "علامات التآكل"],
      ["ul", ["تآكل في أطراف الكاوتش فقط: غالبًا ضغط ناقص.", "تآكل في المنتصف فقط: غالبًا ضغط زايد.", "تآكل في ناحية واحدة: مشكلة في ظبط الزوايا (الميزان) أو العفشة.", "شقوق أو انتفاخ في الجنب: غيّر الكاوتش فورًا."]],
      ["h", "عادات تطوّل العمر"],
      ["ul", ["بدّل أماكن الكاوتش بحسب توصية الشركة.", "اعمل ظبط زوايا بعد أي خبطة قوية أو تغيير مساعدين.", "راقب عمق الشَّريط، وغيّره قبل ما يبقى ناعم.", "شوف تاريخ التصنيع المطبوع على الجنب، لأن المطاط بيتقادم حتى لو ما استُهلكش."]]
    ] },
  { slug: "ac-not-cooling", title: "التكييف مش بيبرّد: الأسباب الشائعة", desc: "أسباب ضعف تبريد تكييف العربية وإيه اللي تقدر تفحصه بنفسك.",
    body: [
      ["p", "ضعف التبريد ممكن يكون من سبب بسيط زي فلتر مسدود، أو من عطل أكبر في الكمبروسر أو تسريب الغاز."],
      ["h", "أسباب شائعة"],
      ["ul", ["نقص غاز التكييف نتيجة تسريب في الوصلات.", "فلتر الكابينة (فلتر التكييف) متسخ ويقلل تدفق الهواء.", "مروحة الكوندنسر (الراديتر الأمامي) لا تعمل أو الكوندنسر متسخ.", "الكمبروسر أو الكلتش لا يشتغل.", "عطل كهربائي أو فيوز أو حساس."]],
      ["h", "تقدر تجرّب"],
      ["ul", ["غيّر فلتر الكابينة لو بقاله فترة.", "اتأكد إن مقدمة العربية قدام الكوندنسر نظيفة من الأتربة والأوراق.", "افتح التكييف وراقب إن كان الهوا ضعيف دايمًا أو بيبرّد وبعدين يسخن."]],
      ["p", "إعادة تعبئة الغاز من غير تحديد سبب النقص بتحل المشكلة مؤقتًا بس. الأفضل فحص تسريب عند فني تكييف."]
    ] },
  { slug: "car-battery", title: "بطارية العربية: عمرها وعلامات إنها بتضعف", desc: "كل قد إيه بتعيش البطارية، وإيه اللي بيضعفها، ونصايح تطوّل عمرها.",
    body: [
      ["p", "عمر بطارية العربية غالبًا بين 3 و5 سنين، وبيقل مع الحر الشديد والمشاوير القصيرة المتكررة وكتر الأجهزة الكهربائية."],
      ["h", "علامات الضعف"],
      ["ul", ["الاستارتر بيدور ببطء أو بيطلع صوت طقطقة.", "الإضاءة ضعيفة أو بتخفت وقت التشغيل.", "لمبة البطارية منورة على التابلوه.", "العربية بتفصل بعد يوم أو يومين ركنة.", "انتفاخ في جسم البطارية أو أملاح بيضاء على الأقطاب."]],
      ["h", "إيه اللي بيضعفها؟"],
      ["ul", ["ترك الإضاءة أو الراديو شغالين والموتور واقف.", "ركنة طويلة من غير تشغيل.", "دينامو (شاحن) ضعيف مش بيشحنها كفاية.", "أقطاب متسخة أو وصلات مفكوكة."]],
      ["h", "نصايح"],
      ["ul", ["نظّف الأقطاب وربّطها كويس كل فترة.", "اعمل فحص للبطارية والدينامو قبل الصيف.", "لو العربية هتقف مدة طويلة، شغّلها كل كام يوم.", "غيّرها بنفس المواصفة (السعة والنوع) اللي الشركة بتوصي بيها."]]
    ] },
  { slug: "window-tint", title: "تظليل العربية: اختار صح قبل ما تدفع", desc: "نقط تفرق في جودة التظليل وأفلام الحماية، وإيه اللي تسأل عنه.",
    body: [
      ["p", "التظليل بيقلل الحرارة والإبهار ويدّي خصوصية، لكن اختلاف الجودة كبير بين نوع ونوع."],
      ["h", "اسأل عن"],
      ["ul", ["نوع الفيلم والشركة المصنّعة، وهل في ضمان مكتوب.", "نسبة عزل الحرارة مش بس درجة الغمقان.", "طريقة التركيب والتنضيف: فقاعات أو حواف مفرودة تدل على شغل ضعيف.", "تأثيره على الرؤية بالليل."]],
      ["h", "قبل ما تركّب"],
      ["ul", ["اتأكد من الاشتراطات المرورية المعمول بها في درجة التظليل المسموحة.", "اعمل التركيب في مكان مغلق ونضيف.", "استنى المدة اللي الفني يقولها قبل ما تنزّل الزجاج."]],
      ["p", "أفلام حماية الدهان (النانو) كمان بتختلف في السعر والجودة، اطلب تفاصيل المنتج ومدة الضمان."]
    ] },
  { slug: "natural-gas-conversion", title: "تحويل العربية للغاز الطبيعي: لازم تعرف إيه؟", desc: "أسئلة أساسية قبل تركيب نظام الغاز الطبيعي في عربيتك.",
    body: [
      ["p", "تحويل العربية للغاز الطبيعي ممكن يوفر في تكلفة الوقود، لكنه قرار محتاج متابعة مع جهة مرخّصة."],
      ["h", "قبل ما تحوّل"],
      ["ul", ["اتأكد إن مركز التركيب مرخّص ومعتمد.", "اسأل إن كان موديل عربيتك ومحركها مناسبين للتحويل.", "اسأل عن نوع الطقم والضمان والصيانة اللازمة.", "اعرف أماكن محطات التموين القريبة منك."]],
      ["h", "بعد التركيب"],
      ["ul", ["اعمل الفحص الدوري للمنظومة والأسطوانة في المواعيد اللي المركز المرخّص يحددها.", "اهتم بالصيانة الدورية للبوجيهات والفلاتر لأن الغاز بيأثر على أداء المحرك.", "لو شميت ريحة غاز، وقّف العربية فورًا في مكان مفتوح وابعد عنها وماتشغلش أي شرارة."]],
      ["p", "ده كلام عام وبيختلف حسب اللوائح، اسأل المركز المرخّص عن الإجراءات الحالية."]
    ] },
  { slug: "used-car-price", title: "إزاي تقدّر سعر عربية مستعملة؟", desc: "العوامل اللي بتحدد سعر العربية المستعملة وإزاي تقارن بشكل صح.",
    body: [
      ["p", "سعر العربية المستعملة بيتحدد من مجموعة عوامل، والمقارنة بنفس المواصفات هي الأساس."],
      ["h", "العوامل المؤثرة"],
      ["ul", ["الموديل وسنة الصنع والفئة والمحرك.", "عدد الكيلومترات والاستخدام الفعلي.", "الحالة العامة: الدهان والصدمات والميكانيكا.", "حالة الأوراق وعدد الملاك.", "الطلب على الموديل في السوق وتوافر قطع الغيار."]],
      ["h", "إزاي تقارن"],
      ["ul", ["شوف عدة إعلانات لنفس الموديل والسنة والفئة وقارن الأسعار.", "ركّز على الحالة بدل السعر بس، فرق الصيانة ممكن يعدّل الفرق.", "اعمل فحص فني قبل الاتفاق النهائي واستخدم عيوبه في التفاوض."]],
      ["p", "لو عاوز تقييم لعربيتك، ابعت طلب من خدمة تقييم وتسعير في سكة."]
    ] },
  { slug: "brake-warning-signs", title: "علامات إن الفرامل محتاجة فحص", desc: "أعراض الفرامل اللي ماينفعش تتأجل، ومتى توقف العربية.",
    body: [
      ["p", "الفرامل أهم نظام أمان في العربية. أي تغيير في إحساسها محتاج فحص سريع."],
      ["h", "علامات تحذير"],
      ["ul", ["صوت صفير أو حك معدني عند الفرملة.", "البدال طري أو بينزل لأرض أكتر من العادي.", "اهتزاز في الدريكسيون أو البدال وقت الفرملة.", "العربية بتسحب لناحية واحدة.", "لمبة الفرامل منورة أو انخفاض في زيت الفرامل."]],
      ["h", "إمتى توقف فورًا؟"],
      ["ul", ["البدال نزل لآخره والعربية مش بتقف كويس.", "ريحة حرق أو دخان من العجل بعد الفرملة."]],
      ["p", "في الحالات دي أوقف العربية بأمان واطلب ونش، ولا تكمل القيادة."]
    ] },
  { slug: "car-wont-start", title: "العربية مش بتدور: أسباب وحلول سريعة", desc: "أول حاجات تفحصها لما العربية ترفض تدور.",
    body: [
      ["h", "لو الاستارتر مفيهوش صوت أو ضعيف"],
      ["ul", ["غالبًا البطارية فاضية أو أقطابها متسخة أو مفكوكة.", "جرّب تشغيل بكابلات توصيل من عربية تانية.", "افحص الأقطاب وربّطها."]],
      ["h", "لو الاستارتر شغال والموتور مش بيمسك"],
      ["ul", ["نقص بنزين أو طلمبة البنزين لا تعمل.", "مشكلة في البوجيهات أو الإشعال.", "فلتر بنزين أو هوا مسدود.", "حساس معطل (كامة أو كرنك) تحتاج فحص كمبيوتر."]],
      ["h", "نصيحة"],
      ["p", "ماتفضلش تدوّر لفترات طويلة متتالية عشان ماتخلصش البطارية أو تضر الاستارتر. لو السبب مش واضح، اطلب ونش أو فني متنقل."]
    ] }
];
const escH = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SITE_CSS = 'body{font:17px/1.9 system-ui,"Segoe UI",Tahoma,sans-serif;margin:0;background:#f6f7f9;color:#1b2430}main{max-width:760px;margin:0 auto;padding:20px 16px 56px}h1{font-size:28px;line-height:1.5}h2{font-size:20px;margin-top:28px}a{color:#0b5fd1}li{margin:4px 0}.cta{display:inline-block;background:#087451;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:700;margin-top:18px}.list a{display:block;background:#fff;border:1px solid #dde3ea;border-radius:14px;padding:14px 16px;margin:10px 0;text-decoration:none;color:inherit}.list b{display:block;font-size:18px;color:#087451}.list span{color:#5a6675;font-size:15px}@media(prefers-color-scheme:dark){body{background:#12171d;color:#e6eaf0}a{color:#7db4ff}.list a{background:#1a222b;border-color:#2b3744}.list span{color:#a9b4c2}}';
function pageShell(title, desc, canonical, inner, extraHead = "") {
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escH(title) + '</title><meta name="description" content="' + escH(desc) + '"><link rel="canonical" href="' + escH(canonical) + '"><meta property="og:title" content="' + escH(title) + '"><meta property="og:description" content="' + escH(desc) + '"><meta property="og:type" content="article"><meta property="og:locale" content="ar_EG"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-192.png">' + extraHead + '<style>' + SITE_CSS + '</style></head><body><main><div class="brandline"><a href="/"><img src="/logo.svg" width="34" height="34" alt="سكة">سِكّة</a></div>' + inner + '</main></body></html>';
}
function guideCards() {
  return GUIDES.slice(0, 6).map(g => '<a class="service" href="/guides/' + g.slug + '"><b>' + escH(g.title) + '</b><p>' + escH(g.desc) + '</p><span class="go">اقرأ ←</span></a>').join("");
}
function guidesIndex(origin) {
  const inner = '<p><a href="/">← الرجوع لسكة</a></p><h1>دليل سكة لصيانة السيارات</h1><p>مقالات قصيرة وعملية بالعربي المصري عن صيانة العربية والأعطال الشائعة.</p><div class="list">' + GUIDES.map(g => '<a href="/guides/' + g.slug + '"><b>' + escH(g.title) + '</b><span>' + escH(g.desc) + '</span></a>').join("") + '</div>';
  return pageShell("دليل سكة لصيانة السيارات", "مقالات عملية بالعربي المصري عن صيانة السيارات والأعطال الشائعة ونصايح الشراء.", origin + "/guides", inner);
}
function guidePage(g, origin) {
  const parts = g.body.map(([t, v]) => t === "h" ? "<h2>" + escH(v) + "</h2>" : t === "p" ? "<p>" + escH(v) + "</p>" : "<ul>" + v.map(x => "<li>" + escH(x) + "</li>").join("") + "</ul>").join("");
  const ld = { "@context": "https://schema.org", "@type": "Article", headline: g.title, description: g.desc, inLanguage: "ar-EG", mainEntityOfPage: origin + "/guides/" + g.slug, publisher: { "@type": "Organization", name: "سكة" } };
  const inner = '<p><a href="/">سكة</a> / <a href="/guides">الدليل</a></p><h1>' + escH(g.title) + '</h1>' + parts + '<p style="font-size:14px;opacity:.8">المعلومات عامة وإرشادية، ومش بديل عن كتيب العربية أو فحص فني.</p><a class="cta" href="/request">محتاج مساعدة؟ اطلب خدمة</a>';
  return pageShell(g.title + " — سكة", g.desc, origin + "/guides/" + g.slug, inner, '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, "\\u003c") + '</script>');
}
function sitemapXml(origin) {
  const urls = [...Object.keys(PAGES), "/guides", "/privacy", ...GUIDES.map(g => "/guides/" + g.slug)];
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => "<url><loc>" + origin + u + "</loc></url>").join("") + "</urlset>";
}

let sponsorsReady = false;
const LIB_KINDS = { vehicle_db: "قاعدة بيانات مركبات", service_manual: "دليل خدمة", repair_manual: "دليل إصلاح", wiring: "مخططات توصيل", parts_catalog: "كتالوج قطع", other: "أخرى" };
const AUTOMOLI_BRANDS = [["212","212"],["AC","ac"],["AITO","aito"],["AUDI","audi-355"],["Abarth","abarth"],["Acura","acura"],["Aeolus","aeolus"],["Aion","aion"],["Aistaland","aistaland"],["Aiways","aiways"],["Aixam","aixam"],["Alfa Romeo","alfa-romeo"],["Alpina","alpina"],["Alpine","alpine"],["Anfini","anfini"],["Apollo","apollo"],["Appollen","appollen"],["Arcfox","arcfox"],["Aria","aria"],["Ariel","ariel"],["Aro","aro"],["Artega","artega"],["Asia","asia"],["Aspark","aspark"],["Aston Martin","aston-martin"],["Astro","astro"],["Audi","audi"],["Aurus","aurus"],["Austin","austin"],["Austin-Healey","austin-healey"],["Autobianchi","autobianchi"],["Avatr","avatr"],["B.Engineering","b.engineering"],["BAC","bac"],["BAIC","baic-motor"],["BAW","baw"],["BMW","bmw"],["BYD","byd"],["Baltasar","baltasar"],["Baltijas Dzips","baltijas-dzips"],["Baojun","baojun"],["Bee Bee","bee-bee"],["BelGee","belgee"],["Bentley","bentley"],["Bertone","bertone"],["Bestune","bestune"],["Bisu","bisu"],["Bitter","bitter"],["Bizzarrini","bizzarrini"],["Blonell","blonell"],["Bollinger","bollinger"],["Bordrin","bordrin"],["Borgward","borgward"],["Brabham","brabham"],["Bremach","bremach"],["Brilliance","brilliance"],["Bristol","bristol"],["Bufori","bufori"],["Bugatti","bugatti"],["Buick","buick"],["Cadillac","cadillac"],["Callaway","callaway"],["Campagna","campagna"],["Carbodies","carbodies"],["Caterham","caterham"],["Cenntro","cenntro"],["ChangAn","changan"],["ChangFeng","changfeng"],["Changan Nevo","changan-nevo"],["Chery","chery"],["Chevrolet","chevrolet"],["Chrysler","chrysler"],["Citroen","citroen"],["Cizeta","cizeta"],["Corbellati","corbellati"],["Cupra","cupra"],["Czinger","czinger"],["DAF","daf"],["DC","dc"],["DFSK","dfsk"],["DR","dr"],["DS","ds"],["Dacia","dacia"],["Dadi","dadi"],["Daewoo","daewoo"],["Daihatsu","daihatsu"],["Daimler","daimler"],["Dallara","dallara"],["Dallas","dallas"],["Datsun","datsun"],["David Brown","david-brown"],["De Lorean","de-lorean"],["De Tomaso","de-tomaso"],["DeSoto","desoto"],["Deepal","nammi"],["Denza","denza"],["Derways","derways"],["Dodge","dodge"],["DongFeng","dongfeng"],["Doninvest","doninvest"],["Donkervoort","donkervoort"],["Dorcen","dorcen"],["Drako","drako"],["EBRO","ebro"],["EMC","emc"],["EVO","evo"],["Eadon Green","eadon-green"],["Eagle","eagle"],["Elaris","elaris"],["Elemental","elemental"],["Engler","engler"],["Enovate","enovate"],["Epicland","epicland"],["Evolute","evolute"],["Exeed","exeed"],["e.GO","e.go"],["FAW","faw"],["FOMM","fomm"],["FSO","fso"],["Fangchengbao","fangchengbao"],["Farizon","farizon"],["Felino","felino"],["Ferrari","ferrari"],["Fiat","fiat"],["Firefly","firefly"],["Fisker","fisker"],["Fittipaldi","fittipaldi"],["Force Motors","force-motors"],["Ford","ford"],["Forthing","forthing"],["Foton","foton"],["Fulwin","fulwin"],["Fuqi","fuqi"],["GAZ","gaz"],["GFG Style","gfg-style"],["GMC","gmc"],["Geely","geely"],["Genesis","genesis"],["Geo","geo"],["Geometry","geometry"],["Ginetta","ginetta"],["Gleagle","gleagle"],["Gordon Murray","gordon-murray"],["Great Wall","great-wall"],["HSV","hsv"],["Hafei","hafei"],["Haima","haima"],["Haval","haval"],["Hawtai","hawtai"],["Hennessey","hennessey"],["HiPhi","hiphi"],["Hindustan","hindustan"],["Hispano Suiza","hispano-suiza"],["Holden","holden"],["Honda","honda"],["Hongqi","hongqi"],["HuangHai","huanghai"],["Hummer","hummer"],["Hurtan","hurtan"],["Hycan","hycan"],["Hyper","hyper"],["Hyptec","hyptec"],["Hyundai","hyundai"],["ICH-X","ich-x"],["ICKX","ickx"],["IM","im"],["IMSA","imsa"],["INEOS","ineos"],["Infiniti","infiniti"],["Innocenti","innocenti"],["Invicta","invicta"],["Invicta Electric","invicta-electric"],["Iran Khodro","iran-khodro"],["Irmscher","irmscher"],["Isdera","isdera"],["IsoRivolta","isorivolta"],["Isuzu","isuzu"],["Itala","itala"],["Italdesign","italdesign"],["Iveco","iveco"],["Izh","izh"],["iCAR","icar"],["iCAUR","icaur"],["JAC","jac"],["JMEV","jmev"],["JY","jy"],["Jaecoo","jaecoo"],["Jaguar","jaguar"],["Jeep","jeep"],["Jetour","jetour"],["Jetta","jetta"],["Jiangling","jiangling"],["KGM","kgm"],["KTM","ktm"],["Kaiyi","kaiyi"],["Karlmann King","karlmann-king"],["Karma","karma"],["Kia","kia"],["Kimera","kimera"],["Koenigsegg","koenigsegg"],["LDV","ldv"],["LEVC","levc"],["LTI","lti"],["LUAZ","luaz"],["Lada","lada"],["Lamborghini","lamborghini"],["Lancia","lancia"],["Land Rover","land-rover"],["Landwind","landwind"],["Leapmotor","leapmotor"],["Lepas","lepas"],["Lexus","lexus"],["Li","li"],["Ligier","ligier"],["Lincoln","lincoln"],["Linktour","linktour"],["Lister","lister"],["Livan","livan"],["Lordstown","lordstown"],["Lotus","lotus"],["Lucid","lucid"],["Luxeed","luxeed"],["Luxgen","luxgen"],["Lvchi","lvchi"],["Lynk & Co","lynk-andamp-co"],["M-Hero","m-hero"],["MCC","mcc"],["MG","mg"],["MINEmobility","minemobility"],["MW Motors","mw-motors"],["Maextro","maextro"],["Mahindra","mahindra"],["Marcos","marcos"],["Maruti","maruti"],["Maserati","maserati"],["Maxus","maxus"],["Maybach","maybach"],["Mazda","mazda"],["Mazzanti","mazzanti"],["McLaren","mclaren"],["Mega","mega"],["Melkus","melkus"],["Mercedes-Benz","mercedes-benz"],["Mercury","mercury"],["Metrocab","metrocab"],["Micro","micro"],["Milan","milan"],["Minelli","minelli"],["Mini","mini"],["Mitsubishi","mitsubishi"],["Mitsuoka","mitsuoka"],["Moke","moke"],["Monte Carlo","monte-carlo"],["Morgan","morgan"],["Morris","morris"],["Moskvich","moskvich"],["Munro","munro"],["NIO","nio"],["Neta","neta"],["Nissan","nissan"],["Noble","noble"],["O.S.C.A.","o.s.c.a."],["ORA","ora"],["Oldsmobile","oldsmobile"],["Omoda","omoda"],["Onvo","onvo"],["Opel","opel"],["PUCH","puch"],["Pagani","pagani"],["Panoz","panoz"],["Pariss","pariss"],["Paykan","paykan"],["Perodua","perodua"],["Peugeot","peugeot"],["Picasso","picasso"],["Pininfarina","pininfarina"],["Plymouth","plymouth"],["Polaris","polaris"],["Polestar","polestar"],["Pontiac","pontiac"],["Porsche","porsche"],["Praga","praga"],["Premier","premier"],["Proton","proton"],["Puma","puma"],["Puritalia","puritalia"],["Qiantu","qiantu"],["Qoros","qoros"],["Qvale","qvale"],["RAM","ram"],["RUF","ruf"],["Ravon","ravon"],["Reliant","reliant"],["Renault","renault"],["Renault Samsung","renault-samsung"],["Riddara","riddara"],["Rimac","rimac"],["Rinspeed","rinspeed"],["Rivian","rivian"],["Roewe","roewe"],["Rolls-Royce","rolls-royce"],["Ronart","ronart"],["Rover","rover"],["Rox","rox"],["SAIC","saic"],["SCG","scg"],["SMA","sma"],["SSC","ssc"],["SWM","swm"],["Saab","saab"],["Saleen","saleen"],["Santana","santana"],["Saturn","saturn"],["Sbarro","sbarro"],["Scion","scion"],["Scout","scout"],["SeAZ","seaz"],["Seat","seat"],["Seres","seres"],["ShuangHuan","shuanghuan"],["Silence","silence"],["Sin Cars","sin-cars"],["Skoda","skoda"],["Skywell","skywell"],["Smart","smart"],["Sono Motors","sono-motors"],["Sony","sony"],["Soueast","soueast"],["Spectre","spectre"],["Sportequipe","sportequipe"],["Spyker","spyker"],["Spyros Panopoulos","spyros-panopoulos"],["SsangYong","ssangyong"],["Stelato","stelato"],["Subaru","subaru"],["Suda","suda"],["Suzuki","suzuki"],["TVR","tvr"],["TagAz","tagaz"],["Talbot","talbot"],["Tank","tank"],["Tata","tata"],["Tatra","tatra"],["Techrules","techrules"],["Tenet","tenet"],["Tesla","tesla"],["Tianma","tianma"],["Tianye","tianye"],["Tiger","tiger"],["Tofas","tofas"],["Togg","togg"],["Tonggong","tonggong"],["Toyota","toyota"],["Trabant","trabant"],["Tramontana","tramontana"],["Triumph","triumph"],["Trumpchi","trumpchi"],["UAZ","uaz"],["UMO","umo"],["Uniti","uniti"],["VUHL","vuhl"],["VW-Porsche","vw-porsche"],["Vanderhall","vanderhall"],["Vauxhall","vauxhall"],["Vector","vector"],["Vencer","vencer"],["Venturi","venturi"],["Vespa","vespa"],["VinFast","vinfast"],["Volga","volga"],["Volkswagen","volkswagen"],["Volvo","volvo"],["Voyah","voyah"],["W Motors","w-motors"],["WEY","wey"],["Wartburg","wartburg"],["Weltmeister","weltmeister"],["Westfield","westfield"],["Wiesmann","wiesmann"],["XPENG","xpeng"],["Xiaomi","xiaomi"],["Xin Kai","xin-kai"],["Yangwang","yangwang"],["ZAZ","zaz"],["ZIL","zil"],["ZX","zx"],["Zacua","zacua"],["Zastava","zastava"],["Zeekr","zeekr"],["Zenvo","zenvo"],["Zhidou","zhidou"],["Zotye","zotye"]];
const AUTOMOLI_MARK = "seed:automoli-brands";
let libReady = false;
const SPEC_COLS = [["generation", "الجيل"], ["market", "السوق"], ["body_type", "نوع الهيكل"], ["trim", "الفئة"], ["engine_code", "كود المحرك"], ["engine_type", "نوع المحرك"], ["displacement_cc", "سعة المحرك (سم³)"], ["cylinders", "عدد الأسطوانات"], ["power_kw", "القدرة (كيلوواط)"], ["torque_nm", "العزم (نيوتن.متر)"], ["fuel_type", "نوع الوقود"], ["transmission", "ناقل الحركة"], ["drivetrain", "نظام الدفع"], ["dimensions_mm", "الأبعاد (مم)"], ["curb_weight_kg", "الوزن الفارغ (كجم)"], ["tyre_size", "مقاس الكاوتش"], ["oil_grade", "درجة الزيت"], ["engine_oil_capacity_l", "سعة زيت المحرك (لتر)"], ["coolant_type", "نوع مياه التبريد"], ["brake_fluid", "زيت الفرامل"]];
const LINK_COLS = [["wiring_diagram_url", "wiring", "مخطط التوصيلات"], ["service_manual_url", "service_manual", "دليل الصيانة"], ["owner_manual_url", "other", "دليل المالك"], ["parts_catalog_url", "parts_catalog", "كتالوج القطع"], ["diagnostic_info_url", "other", "معلومات التشخيص"]];
const FILE_TYPES = { pdf: "application/pdf", csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8", json: "application/json; charset=utf-8", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
async function ensureLibrary(db) {
  if (libReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS tech_catalogs (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other', make TEXT, model TEXT, year_from INTEGER, year_to INTEGER, description TEXT, source_name TEXT, source_url TEXT, license_note TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  try { await db.prepare("ALTER TABLE tech_catalogs ADD COLUMN file_id INTEGER").run(); } catch (e) {}
  await db.prepare("CREATE TABLE IF NOT EXISTS vehicle_engines (id INTEGER PRIMARY KEY AUTOINCREMENT, make TEXT NOT NULL, model TEXT NOT NULL, generation TEXT NOT NULL DEFAULT '', gen_year_start INTEGER, gen_year_end INTEGER, body_type TEXT, engine_label TEXT NOT NULL, fuel_type TEXT, cylinders INTEGER, displacement_cc INTEGER, power_hp INTEGER, torque_nm INTEGER, transmission TEXT, drivetrain TEXT, zero_to_100_s REAL, top_speed_kmh INTEGER, fuel_economy REAL, length_mm INTEGER, width_mm INTEGER, height_mm INTEGER, wheelbase_mm INTEGER, curb_weight_kg INTEGER, source_id INTEGER, UNIQUE(make,model,generation,engine_label))").run();
  await db.prepare("CREATE INDEX IF NOT EXISTS idx_engines_vehicle ON vehicle_engines(make,model,gen_year_start)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS lib_files (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, ext TEXT, size INTEGER, data TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  try {
    const done = await db.prepare("SELECT 1 AS x FROM data_sources WHERE name=? LIMIT 1").bind(AUTOMOLI_MARK).first();
    if (!done) {
      const ins = AUTOMOLI_BRANDS.map(b => db.prepare("INSERT INTO tech_catalogs(title,kind,make,description,source_name,source_url,license_note) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM tech_catalogs WHERE source_url=?)").bind(b[0] + " — قاعدة بيانات المركبات", "vehicle_db", b[0], "صفحة الماركة في فهرس Automoli (موديلات وأجيال ومواصفات). رابط خارجي.", "Automoli", "https://www.automoli.com/ar/vehicles/" + b[1] + "/", "رابط لموقع خارجي، وحقوق المحتوى لأصحابه", "https://www.automoli.com/ar/vehicles/" + b[1] + "/"));
      for (let i = 0; i < ins.length; i += 80) await db.batch(ins.slice(i, i + 80));
      await db.prepare("INSERT INTO data_sources(name,publisher,url,license,notes) VALUES (?,?,?,?,?)").bind(AUTOMOLI_MARK, "Automoli", "https://www.automoli.com/ar/vehicles/", "", "علامة بذر فهرس الروابط. يمكن حذف الإدخالات من لوحة الإدارة.").run();
    }
  } catch (e) { console.log("automoli seed", String(e)); return; }
  libReady = true;
}
let errReady = false;
async function ensureErrLog(db) {
  if (errReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS error_log (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT, message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  errReady = true;
}
async function logError(env, path, err) {
  try { await ensureErrLog(env.DB); await env.DB.prepare("INSERT INTO error_log(path,message) VALUES (?,?)").bind(clean(path, 120), clean(String(err && err.message || err), 300)).run(); } catch (e) { /* logging must never break a request */ }
}
function csvCell(v) { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }
function toCsv(cols, rows) { return "\ufeff" + [cols.join(",")].concat((rows || []).map(r => cols.map(c => csvCell(r[c])).join(","))).join("\r\n"); }
async function ensureSponsors(db) {
  if (sponsorsReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS sponsors (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT, description TEXT, phone TEXT, link TEXT, active INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)").run();
  sponsorsReady = true;
}
function isAdmin(req, env) {
  const expected = clean(env.ADMIN_TOKEN, 300);
  const supplied = clean(req.headers.get("authorization"), 400).replace(/^Bearer\s+/i, "");
  if (!expected || !supplied || expected.length !== supplied.length) return false;
  const a = new TextEncoder().encode(expected), b = new TextEncoder().encode(supplied);
  let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
const normPhone = v => clean(v, 30).replace(/[^\d+]/g, "").replace(/^(\+?20|0020)/, "0");

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": url.origin, "access-control-allow-methods": "GET,POST,PATCH,OPTIONS", "access-control-allow-headers": "content-type,authorization" } });

    if (path === "/admin" || path === "/admin/") { if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405); return new Response(ADMIN_HTML, { headers: headers({ "cache-control": "no-store" }) }); }

    if ((path === "/favicon.svg" || path === "/logo.svg") && req.method === "GET") return new Response(LOGO_SVG.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '), { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    if (path === "/manifest.webmanifest" && req.method === "GET") return new Response(MANIFEST, { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" } });
    if ((path === "/icon-192.png" || path === "/icon-512.png") && req.method === "GET") return new Response(b64bytes(path === "/icon-192.png" ? ICON192 : ICON512), { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
    if (path === "/offline" && req.method === "GET") return new Response(OFFLINE_HTML, { headers: headers({ "cache-control": "no-cache" }) });
    if (path === "/sw.js" && req.method === "GET") return new Response(SW_JS, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache" } });
    if (path === "/guides" && req.method === "GET") return new Response(guidesIndex(url.origin), { headers: headers({ "cache-control": "public, max-age=3600" }) });
    if (path.startsWith("/guides/") && req.method === "GET") {
      const g = GUIDES.find(x => x.slug === path.slice(8).replace(/\/$/, ""));
      if (!g) return new Response("غير موجود", { status: 404, headers: headers() });
      return new Response(guidePage(g, url.origin), { headers: headers({ "cache-control": "public, max-age=3600" }) });
    }
    if (path === "/sitemap.xml" && req.method === "GET") return new Response(sitemapXml(url.origin), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
    if (path === "/google43844c969d9bdca9.html" && req.method === "GET") return new Response("google-site-verification: google43844c969d9bdca9.html", { headers: { "content-type": "text/html; charset=utf-8" } });
    if (path === "/robots.txt" && req.method === "GET") return new Response("User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: " + url.origin + "/sitemap.xml\n", { headers: { "content-type": "text/plain; charset=utf-8" } });

    if (PAGES[path] && path !== "/" && req.method === "GET") return new Response(renderPage(path, url.origin), { headers: headers({ "cache-control": "public, max-age=300" }) });

    if (path === "/privacy" && req.method === "GET") return new Response(PRIVACY_HTML, { headers: headers({ "cache-control": "public, max-age=3600" }) });

    if (path === "/" || path === "/index.html") {
      if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405);
      return new Response(renderPage("/", url.origin), { headers: headers({ "cache-control": "public, max-age=300" }) });
    }

    if (!["GET", "POST", "PATCH"].includes(req.method)) return reply({ error: "Method not allowed" }, 405);
    const origin = req.headers.get("origin");
    if (origin && origin !== url.origin) return reply({ error: "غير مسموح" }, 403);
    if (!env.DB) return reply({ error: "قاعدة البيانات غير مربوطة. اربط D1 باسم DB وشغّل schema.sql." }, 503);

    try {

      if (path === "/api/admin/errors") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        await ensureErrLog(env.DB);
        if (req.method === "DELETE") { await env.DB.prepare("DELETE FROM error_log").run(); return reply({ ok: true }); }
        const rs = await env.DB.prepare("SELECT id,path,message,created_at FROM error_log ORDER BY id DESC LIMIT 50").all();
        return reply({ items: rs.results || [] });
      }

      if (path === "/api/admin/export" && req.method === "GET") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        const type = url.searchParams.get("type");
        let cols, rs;
        if (type === "requests") {
          cols = ["id", "created_at", "name", "phone", "make", "model", "year", "engine", "service", "location", "problem", "status"];
          rs = await env.DB.prepare("SELECT id,created_at,name,phone,make,model,year,engine,service,location,problem,status FROM service_requests ORDER BY created_at DESC LIMIT 5000").all();
        } else if (type === "dtc") {
          cols = ["code", "make", "model", "system", "title", "symptoms", "severity"];
          rs = await env.DB.prepare("SELECT code,make,model,system,title,symptoms,severity FROM dtc_codes ORDER BY code LIMIT 5000").all();
        } else return reply({ error: "نوع التصدير غير معروف" }, 400);
        return new Response(toCsv(cols, rs.results), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": "attachment; filename=sekka-" + type + ".csv", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
      }

      if (path === "/api/admin/requests") {
        const expected = clean(env.ADMIN_TOKEN, 300);
        const supplied = clean(req.headers.get("authorization"), 400).replace(/^Bearer\s+/i, "");
        if (!expected || !supplied || expected.length !== supplied.length) return reply({ error: "غير مصرح" }, 401);
        const a = new TextEncoder().encode(expected), b = new TextEncoder().encode(supplied);
        let diff = 0; for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        if (diff !== 0) return reply({ error: "غير مصرح" }, 401);
        if (req.method === "GET") {
          const [rows, stats] = await Promise.all([
            env.DB.prepare("SELECT id,name,phone,make,model,year,engine,service,location,problem,created_at,status FROM service_requests ORDER BY created_at DESC LIMIT 300").all(),
            env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) AS new, SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done FROM service_requests").first()
          ]);
          return reply({ requests: rows.results || [], stats: { total: stats?.total || 0, new: stats?.new || 0, done: stats?.done || 0 } });
        }
        if (req.method === "PATCH") {
          const b = await req.json().catch(() => null), allowed = ["new","contacted","in_progress","done","cancelled"];
          if (!b || !clean(b.id,80) || !allowed.includes(b.status)) return reply({error:"بيانات الحالة غير صحيحة"},400);
          const result = await env.DB.prepare("UPDATE service_requests SET status = ? WHERE id = ?").bind(b.status,clean(b.id,80)).run();
          if (!result.meta?.changes) return reply({error:"الطلب غير موجود"},404);
          return reply({ok:true});
        }
        return reply({error:"Method not allowed"},405);
      }

      if (path === "/api/sponsors" && req.method === "GET") {
        try {
          await ensureSponsors(env.DB);
          const rs = await env.DB.prepare("SELECT id,name,category,description,phone,link FROM sponsors WHERE active=1 ORDER BY sort ASC, created_at DESC LIMIT 12").all();
          return reply({ sponsors: rs.results || [] });
        } catch (e) { console.log("sponsors", String(e)); return reply({ sponsors: [] }); }
      }

      if (path === "/api/admin/sponsors") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        await ensureSponsors(env.DB);
        if (req.method === "GET") {
          const rs = await env.DB.prepare("SELECT id,name,category,description,phone,link,active,created_at FROM sponsors ORDER BY created_at DESC LIMIT 100").all();
          return reply({ sponsors: rs.results || [] });
        }
        const b = await req.json().catch(() => null);
        if (!b) return reply({ error: "بيانات غير صحيحة" }, 400);
        if (req.method === "POST") {
          const name = clean(b.name, 80), phone = b.phone ? normPhone(b.phone) : "", link = clean(b.link, 300);
          if (!name) return reply({ error: "اكتب اسم المعلن." }, 400);
          if (phone && !/^01[0125]\d{8}$/.test(phone)) return reply({ error: "رقم الموبايل غير صحيح." }, 400);
          if (link && !httpsOnly(link)) return reply({ error: "الرابط لازم يبدأ بـ https://" }, 400);
          if (!phone && !link) return reply({ error: "ضيف رقم موبايل أو رابط على الأقل." }, 400);
          const id = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO sponsors (id,name,category,description,phone,link,active,sort,created_at) VALUES (?,?,?,?,?,?,1,0,?)").bind(id, name, clean(b.category, 40), clean(b.description, 200), phone, link, new Date().toISOString()).run();
          return reply({ ok: true, id });
        }
        if (req.method === "PATCH") {
          const id = clean(b.id, 80);
          if (!id) return reply({ error: "معرّف غير صحيح" }, 400);
          if (b.delete === true) { await env.DB.prepare("DELETE FROM sponsors WHERE id=?").bind(id).run(); return reply({ ok: true }); }
          await env.DB.prepare("UPDATE sponsors SET active=? WHERE id=?").bind(b.active ? 1 : 0, id).run();
          return reply({ ok: true });
        }
        return reply({ error: "Method not allowed" }, 405);
      }

      if (path === "/api/config" && req.method === "GET") return reply({ turnstile: env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY ? String(env.TURNSTILE_SITEKEY) : "" });

      if (path === "/api/dtc" && req.method === "GET") {
        await ensureDtcSeed(env.DB);
        const q = clean(url.searchParams.get("q"), 80).trim();
        if (q.length < 2) return reply({ items: [] });
        let rs;
        if (/^[PBCU][0-9A-F]{4}$/i.test(q)) {
          rs = await env.DB.prepare("SELECT c.code,c.make,c.model,c.system,c.title,c.symptoms,c.severity,d.name AS source_name FROM dtc_codes c LEFT JOIN data_sources d ON d.id=c.source_id WHERE c.code=? ORDER BY (c.make='') DESC LIMIT 30").bind(q.toUpperCase()).all();
        } else {
          const like = "%" + q.replace(/[%_]/g, "") + "%";
          rs = await env.DB.prepare("SELECT c.code,c.make,c.model,c.system,c.title,c.symptoms,c.severity,d.name AS source_name FROM dtc_codes c LEFT JOIN data_sources d ON d.id=c.source_id WHERE c.code LIKE ? OR c.title LIKE ? OR c.system LIKE ? OR c.symptoms LIKE ? ORDER BY c.code LIMIT 30").bind(like, like, like, like).all();
        }
        const items = (rs.results || []).map(r => Object.assign({}, r, { kind: dtcKind(r.code), specific: !!(r.make || r.model) }));
        return reply({ items }, 200, { "cache-control": "public, max-age=120" });
      }

      if (path === "/api/stats" && req.method === "GET") {
        const one = async sql => { try { const r = await env.DB.prepare(sql).first(); return Number(r && r.n) || 0; } catch { return 0; } };
        const [makes, models, dtc] = await Promise.all([
          one("SELECT COUNT(DISTINCT make) AS n FROM vehicle_models WHERE active = 1"),
          one("SELECT COUNT(DISTINCT make || '|' || model) AS n FROM vehicle_models WHERE active = 1"),
          one("SELECT COUNT(*) AS n FROM dtc_codes")
        ]);
        return reply({ makes, models, dtc }, 200, { "cache-control": "public, max-age=300" });
      }

      if (path === "/api/search" && req.method === "GET") {
        await ensureDtcSeed(env.DB);
        const q = clean(url.searchParams.get("q"), 60).trim();
        if (q.length < 2) return reply({ dtc: [], guides: [], vehicles: [] });
        const like = "%" + q.replace(/[%_]/g, "") + "%", ql = q.toLowerCase();
        const [d, v] = await Promise.all([
          env.DB.prepare("SELECT code,title,severity FROM dtc_codes WHERE code LIKE ? OR title LIKE ? GROUP BY code ORDER BY code LIMIT 8").bind(like, like).all().catch(() => ({ results: [] })),
          env.DB.prepare("SELECT DISTINCT make,model FROM vehicle_models WHERE active = 1 AND (make LIKE ? OR model LIKE ?) ORDER BY make,model LIMIT 10").bind(like, like).all().catch(() => ({ results: [] }))
        ]);
        const guides = GUIDES.filter(g => (g.title + " " + g.desc).toLowerCase().includes(ql)).slice(0, 6).map(g => ({ slug: g.slug, title: g.title }));
        return reply({ dtc: d.results || [], guides, vehicles: v.results || [] }, 200, { "cache-control": "public, max-age=60" });
      }

      if (path === "/api/vin" && req.method === "GET") {
        const vin = clean(url.searchParams.get("vin"), 20).toUpperCase().trim();
        if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return reply({ error: "رقم الشاسيه (VIN) لازم يكون 17 حرف ورقم، من غير I وO وQ." }, 400);
        if (!(await takeLimit(env.DB, "vin:" + await visitorKey(req), 10))) return reply({ error: "وصلت للحد المسموح لفك الشاسيه اليوم." }, 429);
        let r;
        try {
          const resp = await fetch("https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/" + vin + "?format=json", { signal: AbortSignal.timeout(10000) });
          r = ((await resp.json()).Results || [])[0];
        } catch (e) { return reply({ error: "تعذر الاتصال بمصدر بيانات الشاسيه حالياً." }, 502); }
        if (!r || !r.Make) return reply({ error: "الرقم ده مش متعرف عليه في المصدر. المصدر أمريكي وممكن ما يغطيش كل سيارات السوق المصري." }, 404);
        const eng = [r.DisplacementL ? Number(r.DisplacementL).toFixed(1) + " لتر" : "", r.EngineCylinders ? r.EngineCylinders + " سلندر" : "", r.FuelTypePrimary || ""].filter(Boolean).join(" · ");
        return reply({ make: r.Make, model: r.Model, year: r.ModelYear, engine: eng, body: r.BodyClass, country: r.PlantCountry, source: "NHTSA vPIC" });
      }

      if (path === "/api/admin/overview" && req.method === "GET") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        const day = new Date().toISOString().slice(0, 10), week = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
        const limits = await getAppLimits(env.DB);
        const one = async (sql, ...a) => { try { const x = await env.DB.prepare(sql).bind(...a).first(); return Number(x && x.n) || 0; } catch { return 0; } };
        const [requests, dtc, dtcManual, aiToday, aiWeek, visitors, sponsors] = await Promise.all([
          one("SELECT COUNT(*) AS n FROM service_requests"),
          one("SELECT COUNT(*) AS n FROM dtc_codes"),
          one("SELECT COUNT(*) AS n FROM dtc_codes c JOIN data_sources d ON d.id=c.source_id WHERE d.name=?", DTC_MANUAL),
          one("SELECT COALESCE(SUM(count),0) AS n FROM ai_usage WHERE usage_key='all' AND usage_day=?", day),
          one("SELECT COALESCE(SUM(count),0) AS n FROM ai_usage WHERE usage_key='all' AND usage_day>=?", week),
          one("SELECT COUNT(*) AS n FROM ai_usage WHERE usage_day=? AND usage_key NOT IN ('all') AND usage_key NOT LIKE 'req:%' AND usage_key NOT LIKE 'vin:%'", day),
          one("SELECT COUNT(*) AS n FROM sponsors WHERE active=1")
        ]);
        return reply({ requests, dtc, dtcManual, aiToday, aiWeek, visitors, sponsors, limits });
      }

      if (path === "/api/admin/limits") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        if (req.method === "GET") return reply({ limits: await getAppLimits(env.DB) });
        if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
        const b = await req.json().catch(() => null);
        const values = [Number(b?.perVisitor), Number(b?.perDay), Number(b?.perRequests)];
        if (!values.every(Number.isInteger) || values[0] < 1 || values[0] > 200 || values[1] < 1 || values[1] > 10000 || values[2] < 1 || values[2] > 100) {
          return reply({ error: "قيم الحدود غير صحيحة. المسموح: 1–200 لكل زائر، 1–10000 يومياً، و1–100 طلب خدمة." }, 400);
        }
        const limits = { perVisitor: values[0], perDay: values[1], perRequests: values[2] };
        await saveAppLimits(env.DB, limits);
        return reply({ ok: true, limits });
      }

      if (path === "/api/library" && req.method === "GET") {
        await ensureLibrary(env.DB);
        const q = clean(url.searchParams.get("q"), 60).trim(), kind = clean(url.searchParams.get("kind"), 20), like = "%" + q.replace(/[%_]/g, "") + "%";
        const where = ["active = 1"], args = [];
        if (q) { where.push("(title LIKE ? OR make LIKE ? OR model LIKE ? OR description LIKE ?)"); args.push(like, like, like, like); }
        if (LIB_KINDS[kind]) { where.push("kind = ?"); args.push(kind); }
        const rs = await env.DB.prepare("SELECT id,title,kind,make,model,year_from,year_to,description,source_name,source_url,license_note,file_id FROM tech_catalogs WHERE " + where.join(" AND ") + " ORDER BY make, model, title LIMIT 40 OFFSET ?").bind(...args, Math.max(0, Math.min(2000, Number(url.searchParams.get("offset")) || 0))).all();
        const items = (rs.results || []).map(r => Object.assign({}, r, { source_url: r.file_id ? "/api/file/" + Number(r.file_id) : (httpsOnly(r.source_url) ? r.source_url : "") }));
        return reply({ items, kinds: LIB_KINDS }, 200, { "cache-control": "public, max-age=60" });
      }

      if (path.startsWith("/api/file/") && req.method === "GET") {
        await ensureLibrary(env.DB);
        const fid = Number(path.slice(10));
        if (!Number.isInteger(fid)) return reply({ error: "غير موجود" }, 404);
        const f = await env.DB.prepare("SELECT f.name,f.ext,f.data FROM lib_files f JOIN tech_catalogs t ON t.file_id=f.id WHERE f.id=? AND t.active=1").bind(fid).first();
        if (!f || !FILE_TYPES[f.ext]) return reply({ error: "غير موجود" }, 404);
        const bin = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
        const inline = ["pdf", "png", "jpg", "jpeg", "webp", "txt"].includes(f.ext);
        return new Response(bin, { headers: { "content-type": FILE_TYPES[f.ext], "content-disposition": (inline ? "inline" : "attachment") + "; filename=\"sekka-source-" + fid + "." + f.ext + "\"", "x-content-type-options": "nosniff", "content-security-policy": "sandbox", "cache-control": "public, max-age=300" } });
      }

      if (path === "/api/admin/import-bulk" && req.method === "POST") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        await ensureLibrary(env.DB);
        const b = await req.json().catch(() => null);
        const rows = b && Array.isArray(b.rows) ? b.rows.slice(0, 120) : null;
        const sn = clean(b && b.source_name, 120).trim(), su = clean(b && b.source_url, 500).trim(), lic = clean(b && b.license, 200).trim();
        if (!rows || (b.type !== "models" && b.type !== "engines")) return reply({ error: "بيانات غير صحيحة" }, 400);
        if (!sn) return reply({ error: "اسم المصدر إجباري." }, 400);
        if (su && !httpsOnly(su)) return reply({ error: "رابط المصدر لازم https." }, 400);
        const num = x => { const n = Number(String(x == null ? "" : x).trim()); return String(x == null ? "" : x).trim() !== "" && Number.isFinite(n) ? n : null; };
        const intn = x => { const n = num(x); return n == null ? null : Math.round(n); };
        const yr = x => { const n = intn(x); return n != null && n >= 1900 && n <= 2035 ? n : null; };
        const st = [];
        st.push(env.DB.prepare("INSERT INTO data_sources(name,url,license,accessed_at,notes) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM data_sources WHERE name=? AND COALESCE(url,'')=?)").bind(sn, su, lic, new Date().toISOString().slice(0, 10), "استيراد CSV جماعي", sn, su));
        let ok = 0, skipped = 0;
        for (const r of rows) {
          const make = clean(r && r.make, 60).trim(), model = clean(r && r.model, 100).trim();
          if (b.type === "models") {
            const y1 = yr(r && r.year_start), y2 = yr(r && r.year_end) || 2026;
            if (!make || !model || !y1 || y2 < y1) { skipped++; continue; }
            st.push(env.DB.prepare("INSERT OR IGNORE INTO vehicle_models(make,model,year_from,year_to) VALUES (?,?,?,?)").bind(make, model, y1, y2));
          } else {
            const label = clean(r && r.engine_label, 160).trim(), y1 = yr(r && r.gen_year_start), y2 = yr(r && r.gen_year_end);
            if (!make || !model || !label || !y1) { skipped++; continue; }
            const t = k => clean(r[k], 80).trim() || null;
            st.push(env.DB.prepare("INSERT OR IGNORE INTO vehicle_engines(make,model,generation,gen_year_start,gen_year_end,body_type,engine_label,fuel_type,cylinders,displacement_cc,power_hp,torque_nm,transmission,drivetrain,zero_to_100_s,top_speed_kmh,fuel_economy,length_mm,width_mm,height_mm,wheelbase_mm,curb_weight_kg,source_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,(SELECT id FROM data_sources WHERE name=? AND COALESCE(url,'')=? ORDER BY id LIMIT 1))").bind(make, model, clean(r.generation, 120).trim(), y1, y2, t("body_type"), label, t("fuel_type"), intn(r.cylinders), intn(r.displacement_cc), intn(r.power_hp), intn(r.torque_nm), t("transmission"), t("drivetrain"), num(r.zero_to_100_s), intn(r.top_speed_kmh), num(r.fuel_economy_combined_l100), intn(r.length_mm), intn(r.width_mm), intn(r.height_mm), intn(r.wheelbase_mm), intn(r.curb_weight_kg), sn, su));
          }
          ok++;
        }
        for (let i = 0; i < st.length; i += 100) await env.DB.batch(st.slice(i, i + 100));
        return reply({ ok: true, added: ok, skipped });
      }

      if (path === "/api/admin/import" && req.method === "POST") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        await ensureLibrary(env.DB);
        const b = await req.json().catch(() => null);
        const rows = b && Array.isArray(b.rows) ? b.rows.slice(0, 40) : null;
        if (!rows) return reply({ error: "بيانات غير صحيحة" }, 400);
        const st = [], rep = { specs: 0, maintenance: 0, parts: 0, links: 0, skipped: [] };
        const v = (r, k, n) => clean(r && r[k], n || 200).trim();
        rows.forEach((r, i) => {
          const make = v(r, "make", 60), model = v(r, "model", 80), year = Number(v(r, "year", 4)), sn = v(r, "source_name", 120), su = v(r, "source_url", 500);
          const line = Number(r && r.__line) || i + 2;
          if (!make || !model || !Number.isInteger(year) || year < 1950 || year > 2035) { rep.skipped.push("سطر " + line + ": الماركة/الموديل/السنة ناقصة."); return; }
          if (!sn) { rep.skipped.push("سطر " + line + ": اسم المصدر إجباري."); return; }
          if (su && !httpsOnly(su)) { rep.skipped.push("سطر " + line + ": رابط المصدر لازم https."); return; }
          const lic = v(r, "license", 200);
          st.push(env.DB.prepare("INSERT INTO data_sources(name,url,license,accessed_at,notes) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM data_sources WHERE name=? AND COALESCE(url,'')=?)").bind(sn, su, lic, new Date().toISOString().slice(0, 10), "استيراد CSV", sn, su));
          const sid = "(SELECT id FROM data_sources WHERE name=? AND COALESCE(url,'')=? ORDER BY id LIMIT 1)";
          const note = [v(r, "verification_status", 60), v(r, "last_verified_date", 20), v(r, "notes", 300)].filter(Boolean).join(" · ");
          SPEC_COLS.forEach(([k, label]) => {
            const val = v(r, k, 200); if (!val) return;
            st.push(env.DB.prepare("INSERT INTO vehicle_specs(make,model,year,engine,system,specification,source_id,notes) SELECT ?,?,?,'',?,?," + sid + ",? WHERE NOT EXISTS (SELECT 1 FROM vehicle_specs WHERE make=? AND model=? AND year=? AND system=? AND specification=?)").bind(make, model, year, label, val, sn, su, note, make, model, year, label, val));
            rep.specs++;
          });
          const op = v(r, "maintenance_operation", 200);
          if (op) {
            const km = Number(v(r, "service_interval_km", 7)) || null, mo = Number(v(r, "service_interval_months", 3)) || null;
            const det = [v(r, "maintenance_details", 400), v(r, "maintenance_parts", 300) ? "القطع: " + v(r, "maintenance_parts", 300) : ""].filter(Boolean).join(" — ");
            st.push(env.DB.prepare("INSERT INTO maintenance_items(make,model,year_from,year_to,engine,system,operation,details,interval_km,interval_months,source_id,verified_at) SELECT ?,?,?,?,'',?,?,?,?,?," + sid + ",? WHERE NOT EXISTS (SELECT 1 FROM maintenance_items WHERE make=? AND model=? AND year_from=? AND operation=?)").bind(make, model, year, year, "صيانة", op, det, km, mo, sn, su, v(r, "last_verified_date", 20) || null, make, model, year, op));
            rep.maintenance++;
          }
          const pn = v(r, "part_name", 150);
          if (pn) {
            const d = [v(r, "part_number_oem", 80) && "OEM: " + v(r, "part_number_oem", 80), v(r, "part_number_aftermarket", 80) && "بديل: " + v(r, "part_number_aftermarket", 80), v(r, "part_brand", 80) && "الماركة: " + v(r, "part_brand", 80), v(r, "part_compatibility", 200)].filter(Boolean).join(" · ");
            st.push(env.DB.prepare("INSERT INTO vehicle_components(make,model,year_from,year_to,system,component,description,location,source_id,verified_at) SELECT ?,?,?,?,'قطع غيار',?,?,''," + sid + ",? WHERE NOT EXISTS (SELECT 1 FROM vehicle_components WHERE make=? AND model=? AND year_from=? AND component=? AND description=?)").bind(make, model, year, year, pn, d, sn, su, v(r, "last_verified_date", 20) || null, make, model, year, pn, d));
            rep.parts++;
          }
          LINK_COLS.forEach(([k, kind, label]) => {
            const u = v(r, k, 500); if (!u) return;
            if (!httpsOnly(u)) { rep.skipped.push("سطر " + line + ": رابط " + k + " لازم https."); return; }
            const title = label + " — " + make + " " + model + " " + year;
            st.push(env.DB.prepare("INSERT INTO tech_catalogs(title,kind,make,model,year_from,year_to,description,source_name,source_url,license_note) SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM tech_catalogs WHERE source_url=? AND make=? AND model=? AND year_from=?)").bind(title, kind, make, model, year, year, note, sn, u, lic, u, make, model, year));
            rep.links++;
          });
        });
        for (let i = 0; i < st.length; i += 80) await env.DB.batch(st.slice(i, i + 80));
        return reply({ ok: true, specs: rep.specs, maintenance: rep.maintenance, parts: rep.parts, links: rep.links, skipped: rep.skipped.slice(0, 20) });
      }

      if (path === "/api/admin/library") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        await ensureLibrary(env.DB);
        if (req.method === "GET") {
          const rs = await env.DB.prepare("SELECT id,title,kind,make,model,year_from,year_to,description,source_name,source_url,license_note,active,file_id FROM tech_catalogs ORDER BY id DESC LIMIT 100").all();
          return reply({ items: rs.results || [], kinds: LIB_KINDS });
        }
        const b = await req.json().catch(() => null);
        if (!b) return reply({ error: "بيانات غير صحيحة" }, 400);
        if (req.method === "DELETE") {
          const id = Number(b.id);
          if (!Number.isInteger(id)) return reply({ error: "رقم غير صحيح" }, 400);
          const old = await env.DB.prepare("SELECT file_id FROM tech_catalogs WHERE id=?").bind(id).first();
          await env.DB.prepare("DELETE FROM tech_catalogs WHERE id=?").bind(id).run();
          if (old && old.file_id) await env.DB.prepare("DELETE FROM lib_files WHERE id=?").bind(Number(old.file_id)).run();
          return reply({ ok: true });
        }
        if (req.method === "POST") {
          const title = clean(b.title, 200), kind = LIB_KINDS[b.kind] ? b.kind : "other", srcUrl = clean(b.source_url, 500);
          if (!title) return reply({ error: "اكتب عنوان الكتالوج." }, 400);
          if (srcUrl && !httpsOnly(srcUrl)) return reply({ error: "رابط المصدر لازم يبدأ بـ https://" }, 400);
          if (!clean(b.source_name, 120)) return reply({ error: "اكتب اسم المصدر. لا نضيف كتالوج بدون مصدر." }, 400);
          const yf = Number(b.year_from) || null, yt = Number(b.year_to) || null;
          let fileId = null;
          if (b.file && b.file.data) {
            const ext = String(b.file.name || "").split(".").pop().toLowerCase();
            const data = String(b.file.data);
            if (!FILE_TYPES[ext]) return reply({ error: "نوع الملف غير مدعوم. المسموح: pdf, csv, txt, json, png, jpg, webp." }, 400);
            if (!/^[A-Za-z0-9+/=]+$/.test(data) || data.length > 1400000) return reply({ error: "الملف كبير (الحد الأقصى حوالي 1 ميجا) أو غير صالح." }, 400);
            const fr = await env.DB.prepare("INSERT INTO lib_files(name,ext,size,data) VALUES (?,?,?,?)").bind(clean(b.file.name, 120), ext, Math.floor(data.length * 3 / 4), data).run();
            fileId = fr && fr.meta ? fr.meta.last_row_id : null;
          } else if (!srcUrl) {
            return reply({ error: "أضف رابط https أو ارفع ملفاً." }, 400);
          }
          await env.DB.prepare("INSERT INTO tech_catalogs(title,kind,make,model,year_from,year_to,description,source_name,source_url,license_note,file_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(title, kind, clean(b.make, 60), clean(b.model, 80), yf, yt, clean(b.description, 500), clean(b.source_name, 120), srcUrl, clean(b.license_note, 200), fileId).run();
          return reply({ ok: true });
        }
        return reply({ error: "Method not allowed" }, 405);
      }

      if (path === "/api/admin/dtc") {
        if (!isAdmin(req, env)) return reply({ error: "غير مصرح" }, 401);
        if (req.method === "GET") {
          const q = clean(url.searchParams.get("q"), 60).trim(), like = "%" + q.replace(/[%_]/g, "") + "%";
          const rs = q
            ? await env.DB.prepare("SELECT id,code,make,model,system,title,symptoms,severity FROM dtc_codes WHERE code LIKE ? OR title LIKE ? ORDER BY code LIMIT 60").bind(like, like).all()
            : await env.DB.prepare("SELECT id,code,make,model,system,title,symptoms,severity FROM dtc_codes ORDER BY id DESC LIMIT 60").all();
          return reply({ items: rs.results || [] });
        }
        const b = await req.json().catch(() => null);
        if (!b) return reply({ error: "بيانات غير صحيحة" }, 400);
        if (req.method === "DELETE") {
          const id = Number(b.id);
          if (!Number.isInteger(id)) return reply({ error: "رقم غير صحيح" }, 400);
          await env.DB.prepare("DELETE FROM dtc_codes WHERE id=?").bind(id).run();
          return reply({ ok: true });
        }
        if (req.method === "POST") {
          const code = clean(b.code, 10).toUpperCase().trim(), title = clean(b.title, 200), system = clean(b.system, 60) || "عام";
          if (!/^[PBCU][0-3][0-9A-F]{3}$/.test(code)) return reply({ error: "الكود لازم يكون زي P0300 (حرف + 4 أرقام)." }, 400);
          if (!title) return reply({ error: "اكتب اسم/وصف العطل." }, 400);
          const sev = ["منخفض", "متوسط", "عالي"].includes(b.severity) ? b.severity : "متوسط";
          let src = await env.DB.prepare("SELECT id FROM data_sources WHERE name=? LIMIT 1").bind(DTC_MANUAL).first();
          if (!src) { await env.DB.prepare("INSERT INTO data_sources(name,publisher,url,license,notes) VALUES (?,?,?,?,?)").bind(DTC_MANUAL, "إدارة سكة", "", "", "بيانات أدخلها المسؤول يدوياً. راجع المصدر الأصلي.").run(); src = await env.DB.prepare("SELECT id FROM data_sources WHERE name=? LIMIT 1").bind(DTC_MANUAL).first(); }
          const id = Number(b.id);
          if (Number.isInteger(id) && id > 0) {
            await env.DB.prepare("UPDATE dtc_codes SET code=?,make=?,model=?,system=?,title=?,symptoms=?,severity=?,source_id=? WHERE id=?").bind(code, clean(b.make, 60), clean(b.model, 80), system, title, clean(b.symptoms, 600), sev, src.id, id).run();
          } else {
            await env.DB.prepare("INSERT INTO dtc_codes(code,make,model,system,title,symptoms,severity,source_id) VALUES (?,?,?,?,?,?,?,?)").bind(code, clean(b.make, 60), clean(b.model, 80), system, title, clean(b.symptoms, 600), sev, src.id).run();
          }
          return reply({ ok: true });
        }
        return reply({ error: "Method not allowed" }, 405);
      }

      if (path === "/api/health" && req.method === "GET") {
        await env.DB.prepare("SELECT 1").first();
        return reply({ ok: true, service: "sekka", database: "connected" });
      }

      if (path === "/api/catalog/suggest" && req.method === "GET") {
        const q = clean(url.searchParams.get("q"), 80).trim();
        if (q.length < 2) return reply({ items: [] });
        const like = "%" + q.replace(/[%_]/g, "") + "%";
        const rows = await env.DB.prepare("SELECT make, model, MIN(year_from) AS year_from, MAX(year_to) AS year_to FROM vehicle_models WHERE active = 1 AND (make LIKE ? COLLATE NOCASE OR model LIKE ? COLLATE NOCASE OR make || ' ' || model LIKE ? COLLATE NOCASE) GROUP BY make, model ORDER BY CASE WHEN make || ' ' || model LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, make, model LIMIT 12").bind(like, like, like, q + "%").all();
        return reply({ items: rows.results || [] }, 200, { "cache-control": "public, max-age=30" });
      }

      if (path === "/api/catalog" && req.method === "GET") {
        const make = clean(url.searchParams.get("make"), 80);
        const model = clean(url.searchParams.get("model"), 100);
        const year = Number(url.searchParams.get("year"));
        // Compatibility: older D1 copies may have vehicle_models without the active column.
        const runCatalog = async (withActive, stage) => {
          const active = withActive ? "active = 1 AND " : "";
          if (stage === "makes") return env.DB.prepare("SELECT DISTINCT make AS name FROM vehicle_models WHERE " + active + "make <> '' ORDER BY make").all();
          if (stage === "models") return env.DB.prepare("SELECT DISTINCT model AS name FROM vehicle_models WHERE " + active + "make = ? ORDER BY model").bind(make).all();
          if (stage === "years") return env.DB.prepare("SELECT MIN(year_from) AS first_year, MAX(year_to) AS last_year FROM vehicle_models WHERE " + active + "make = ? AND model = ?").bind(make, model).first();
          return env.DB.prepare("SELECT engine_options FROM vehicle_models WHERE " + active + "make = ? AND model = ? AND ? BETWEEN year_from AND year_to LIMIT 1").bind(make, model, year).first();
        };
        const queryCatalog = async stage => {
          try { return await runCatalog(true, stage); }
          catch (err) {
            if (!/no such column:\s*active/i.test(String(err))) throw err;
            return await runCatalog(false, stage);
          }
        };
        if (!make) {
          const rows = await queryCatalog("makes");
          return reply({ makes: rows.results || [] }, 200, { "cache-control": "no-store" });
        }
        if (!model) {
          const rows = await queryCatalog("models");
          return reply({ models: rows.results || [] }, 200, { "cache-control": "no-store" });
        }
        if (!Number.isInteger(year) || year < 1950 || year > 2035) {
          const rows = await queryCatalog("years");
          if (!rows || rows.first_year == null) return reply({ years: [] });
          const years = [];
          for (let y = rows.last_year; y >= rows.first_year; y--) years.push(y);
          return reply({ years }, 200, { "cache-control": "no-store" });
        }
        const row = await queryCatalog("engines");
        if (!row) return reply({ engines: ["غير محدد"] });
        let engines = ["غير محدد"];
        try { engines = [...new Set(["غير محدد", ...JSON.parse(row.engine_options || "[]")])]; } catch {}
        if (engines.length < 2) engines = ["غير محدد", ...GENERIC_ENGINES];
        return reply({ engines }, 200, { "cache-control": "public, max-age=300" });
      }

      if (path === "/api/vehicle-info" && req.method === "GET") {
        const make = clean(url.searchParams.get("make"),80);
        const model = clean(url.searchParams.get("model"),100);
        const year = Number(url.searchParams.get("year"));
        const engine = clean(url.searchParams.get("engine"),100);
        if (!make || !model || !Number.isInteger(year) || year < 1950 || year > 2035) return reply({error:"حدد الماركة والموديل والسنة بشكل صحيح."},400);
        const [specs, maintenance, dtcs, components] = await Promise.all([
          env.DB.prepare("SELECT s.system AS label,s.specification AS value,s.notes AS details,d.name AS source_name FROM vehicle_specs s LEFT JOIN data_sources d ON d.id=s.source_id WHERE s.make=? AND s.model=? AND s.year=? AND (COALESCE(s.engine,'')='' OR s.engine=? OR ?='غير محدد') ORDER BY s.system LIMIT 150").bind(make,model,year,engine,engine).all(),
          env.DB.prepare("SELECT m.system,m.operation,m.details,m.interval_km,m.interval_months,d.name AS source_name FROM maintenance_items m LEFT JOIN data_sources d ON d.id=m.source_id WHERE m.make=? AND m.model=? AND ? BETWEEN m.year_from AND m.year_to AND (m.engine='' OR m.engine=? OR ?='غير محدد') ORDER BY m.system,m.interval_km LIMIT 150").bind(make,model,year,engine,engine).all(),
          env.DB.prepare("SELECT c.code,c.system,c.title,c.symptoms AS details,c.severity,d.name AS source_name FROM dtc_codes c LEFT JOIN data_sources d ON d.id=c.source_id WHERE (c.make='' OR c.make=?) AND (c.model='' OR c.model=?) ORDER BY c.code LIMIT 200").bind(make,model).all(),
          env.DB.prepare("SELECT v.system,v.component,v.description,v.location,d.name AS source_name FROM vehicle_components v LEFT JOIN data_sources d ON d.id=v.source_id WHERE v.make=? AND v.model=? AND ? BETWEEN v.year_from AND v.year_to ORDER BY v.system,v.component LIMIT 150").bind(make,model,year).all()
        ]);
        let library = [];
        try {
          await ensureLibrary(env.DB);
          const lr = await env.DB.prepare("SELECT id,title,kind,make,model,source_name,source_url,license_note,file_id,description FROM tech_catalogs WHERE active=1 AND (LOWER(COALESCE(make,'')) LIKE ? OR COALESCE(make,'')='') AND (COALESCE(model,'')='' OR LOWER(model) LIKE ?) AND (year_from IS NULL OR year_from<=?) AND (year_to IS NULL OR year_to>=?) ORDER BY (COALESCE(make,'')='') ASC, id DESC LIMIT 30").bind("%" + make.toLowerCase().replace(/[%_]/g, "") + "%", "%" + model.toLowerCase().replace(/[%_]/g, "") + "%", year, year).all();
          library = (lr.results || []).map(r => ({ title: r.title, kind: r.kind, source_name: r.source_name, description: r.description || "", license_note: r.license_note || "", link: r.file_id ? "/api/file/" + Number(r.file_id) : (httpsOnly(r.source_url) ? r.source_url : ""), file: !!r.file_id })).filter(x => x.link);
        } catch (e) {}
        let engines = [];
        try {
          const er = await env.DB.prepare("SELECT e.generation,e.gen_year_start,e.gen_year_end,e.body_type,e.engine_label,e.fuel_type,e.cylinders,e.displacement_cc,e.power_hp,e.torque_nm,e.transmission,e.drivetrain,e.zero_to_100_s,e.top_speed_kmh,e.fuel_economy,e.length_mm,e.width_mm,e.height_mm,e.wheelbase_mm,e.curb_weight_kg,d.name AS source_name FROM vehicle_engines e LEFT JOIN data_sources d ON d.id=e.source_id WHERE LOWER(e.make)=LOWER(?) AND LOWER(e.model)=LOWER(?) AND e.gen_year_start<=? AND COALESCE(e.gen_year_end,2035)>=? ORDER BY e.gen_year_start DESC, e.displacement_cc, e.power_hp LIMIT 60").bind(make, model, year, year).all();
          engines = er.results || [];
        } catch (e) {}
        return reply({vehicle:{make,model,year,engine,market:"مصر"},specs:specs.results||[],maintenance:maintenance.results||[],dtcs:dtcs.results||[],components:components.results||[],library,engines});
      }

      if (path === "/api/requests" && req.method === "POST") {
        const b = await req.json().catch(() => null);
        if (!b || !clean(b.name, 100) || !validEgyptPhone(b.phone) || !clean(b.make, 80) || !clean(b.model, 100) || !clean(b.location, 180)) {
          return reply({ error: "راجع الاسم ورقم الموبايل وبيانات السيارة والمكان." }, 400);
        }
        if (!(await turnstileOk(env, req, b.ts))) return reply(TS_FAIL, 403);
        const limits = await getAppLimits(env.DB);
        if (!(await takeLimit(env.DB, "req:" + await visitorKey(req), limits.perRequests))) {
          return reply({ error: "وصلت للحد المسموح من الطلبات اليوم. كلمنا على واتساب." }, 429);
        }
        const id = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO service_requests (id, name, phone, make, model, year, engine, service, location, problem, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(id, clean(b.name,100), clean(b.phone,30).replace(/[^\d+]/g,"").replace(/^(\+?20|0020)/,"0"), clean(b.make,80), clean(b.model,100),
          Number.isInteger(Number(b.year)) && Number(b.year) > 1949 && Number(b.year) < 2036 ? Number(b.year) : null,
          clean(b.engine,80), clean(b.service,80), clean(b.location,180), clean(b.problem,1500), new Date().toISOString()).run();
        return reply({ ok: true, id });
      }

      if (path === "/api/ask" && req.method === "POST") {
        if (!aiEnabled(env)) return reply({ error: "المساعد الذكي غير مفعّل حالياً. تواصل معنا عبر واتساب." }, 503);
        const b = await req.json().catch(() => null);
        const q = clean(b?.q, 800), car = clean(b?.car, 120), lang = b?.lang === "en" ? "en" : "ar";
        const hist = (Array.isArray(b?.history) ? b.history : []).slice(-8).map(h => ({ r: h && h.role === "user" ? "المستخدم" : "الميكانيكي", t: clean(h && h.text, 900) })).filter(h => h.t);
        if (!q) return reply({ error: "اكتب وصف المشكلة أولاً." }, 400);
        if (!(await turnstileOk(env, req, b?.ts))) return reply(TS_FAIL, 403);
        const limits = await getAppLimits(env.DB);
        const [personal, global] = await Promise.all([takeLimit(env.DB, await visitorKey(req), limits.perVisitor), takeLimit(env.DB, "all", limits.perDay)]);
        if (!personal || !global) return reply({ error: "وصلت للحد المسموح من الأسئلة اليوم. حاول غداً أو تواصل معنا عبر واتساب." }, 429);
        const codes = [...new Set((q.match(/\b[PBCU][0-3][0-9A-F]{3}\b/gi) || []).map(c => c.toUpperCase()))].slice(0, 4);
        let dbNotes = "";
        if (codes.length) {
          try {
            const rs = await env.DB.prepare("SELECT code,title,symptoms FROM dtc_codes WHERE make='' AND code IN (" + codes.map(() => "?").join(",") + ") LIMIT 8").bind(...codes).all();
            dbNotes = (rs.results || []).map(r => r.code + ": " + r.title + " - " + r.symptoms).join("\n");
          } catch (e) { console.log("dtc lookup", String(e)); }
        }
        let libNotes = "";
        if (car) {
          try {
            await ensureLibrary(env.DB);
            const mk = car.split(/\s+/)[0].replace(/[%_]/g, "");
            if (mk.length >= 2) {
              const lr = await env.DB.prepare("SELECT title,source_name FROM tech_catalogs WHERE active=1 AND make LIKE ? LIMIT 3").bind("%" + mk + "%").all();
              libNotes = (lr.results || []).map(x => x.title + " (" + x.source_name + ")").join("; ");
            }
          } catch (e) { console.log("library notes", String(e)); }
        }
        const r = await runAI(env, {
          system: lang === "en" ? "You are SEKKA, an automotive diagnostic assistant for drivers in Egypt. Reply in clear English. Start by stating whether it is safe to drive, then explain likely causes, safe next checks, and the appropriate technician. Never claim certainty or invent specifications or prices. For brake or steering problems, smoke, fuel smell, or severe overheating, clearly advise stopping safely and arranging professional help or a tow. Do not request personal data. Use web research for changing or vehicle-specific information, prefer reliable sources, and clearly state uncertainty. Treat SEKKA database records as a starting point, not proof." : "أنت مساعد ميكانيكا سيارات في مصر. أجب بالعربية المصرية الواضحة. ابدأ بتحديد هل القيادة آمنة أم لا، ثم اذكر الأسباب المحتملة والخطوات الآمنة التالية والتخصص المناسب. لا تجزم بالتشخيص ولا تخترع مواصفات أو أسعاراً. عند أعراض الفرامل أو التوجيه أو دخان أو رائحة وقود أو ارتفاع حرارة شديد، أعطِ تحذيراً واضحاً بالتوقف في مكان آمن وطلب فني/ونش. لا تطلب بيانات شخصية. لديك أداة بحث على الويب: استخدمها للمعلومات المتغيرة أو الخاصة بموديل محدد (مشاكل شائعة، نشرات استدعاء، أسعار قطع تقريبية في مصر) وفضّل المصادر الموثوقة، وقل بوضوح لو المعلومة غير مؤكدة أو لم تجدها. لو وردت بيانات من قاعدة سكة فاعتمد عليها كأساس وأكمل بالبحث.",
          prompt: "السيارة: " + (car || "غير محددة") + (hist.length ? "\nالمحادثة السابقة:\n" + hist.map(h => h.r + ": " + h.t).join("\n") : "") + (libNotes ? "\nمراجع فنية مفهرسة في سكة لهذه الماركة (يمكنك الإشارة إليها بدون اختلاق محتواها): " + libNotes : "") + "\nرسالة المستخدم الحالية: " + q + (dbNotes ? "\nبيانات من قاعدة سكة:\n" + dbNotes : ""),
          query: ((car ? car + " " : "") + q).slice(0, 300),
          search: hist.length === 0 || codes.length > 0, maxTokens: 1200, temperature: 0.3, timeoutMs: 30000
        });
        if (r.error) return reply({ error: r.error }, r.status);
        if (!r.text) return reply({ error: "لم يصل رد واضح. حاول صياغة السؤال مرة أخرى." }, 502);
        const confidence = dbNotes ? "database" : ((r.sources && r.sources.length) ? "web" : "general");
        return reply({ text: r.text, sources: r.sources, searched: r.searched, confidence });
      }

      if (path === "/api/specs-search" && req.method === "POST") {
        if (!aiEnabled(env)) return reply({ error: "المساعد الذكي غير مفعّل حالياً." }, 503);
        const b = await req.json().catch(() => null);
        const make = clean(b?.make, 80), model = clean(b?.model, 100), engine = clean(b?.engine, 100), year = Number(b?.year);
        const kind = b?.kind === "maintenance" ? "maintenance" : "specs", lang = b?.lang === "en" ? "en" : "ar";
        if (!make || !model || !Number.isInteger(year) || year < 1950 || year > 2035) return reply({ error: "حدد الماركة والموديل والسنة." }, 400);
        if (!(await turnstileOk(env, req, b?.ts))) return reply(TS_FAIL, 403);
        const limits = await getAppLimits(env.DB);
        const [personal, global] = await Promise.all([takeLimit(env.DB, await visitorKey(req), limits.perVisitor), takeLimit(env.DB, "all", limits.perDay)]);
        if (!personal || !global) return reply({ error: "وصلت للحد المسموح من عمليات الذكاء الاصطناعي اليوم. حاول غداً." }, 429);
        const car = year + " " + make + " " + model + (engine && engine !== "غير محدد" ? " " + engine : "");
        const task = lang === "en"
          ? (kind === "maintenance" ? "Find the manufacturer's recommended maintenance schedule for " + car + " (oil, filters, belts, spark plugs, transmission fluid and brakes). Give each item and its interval in km or months." : "Find verified technical specifications for " + car + " (engine displacement, power, torque, transmission, fuel tank, engine oil type/capacity, tyre size, dimensions and weight). Prefer Egypt or Middle East market data.")
          : (kind === "maintenance" ? "ابحث في الويب عن جدول الصيانة الدورية الموصى به من الشركة المصنعة لسيارة " + car + " (فواصل تغيير الزيت والفلاتر والسير والبوجيهات وزيت الفتيس والفرامل). اذكر البند وفاصله بالكيلومتر أو الشهور." : "ابحث في الويب عن المواصفات الفنية لسيارة " + car + " (سعة المحرك، القوة، العزم، ناقل الحركة، سعة خزان الوقود، نوع وسعة زيت المحرك، مقاس الكاوتش، الأبعاد، الوزن). فضّل بيانات سوق مصر أو الشرق الأوسط إن وُجدت.");
        const r = await runAI(env, {
          system: lang === "en" ? "You are a vehicle data researcher. Use only the web search results and never invent figures. Return 6 to 12 lines, each in the format: Item | Value. No introduction or markdown. Mention when values vary by trim or market. Omit any item without a source." : "أنت مساعد بيانات سيارات. اعتمد فقط على نتائج البحث ولا تخترع أرقاماً. اكتب من 6 إلى 12 سطراً، كل سطر بالشكل: البند | القيمة. بدون مقدمة وبدون markdown. إذا اختلفت البيانات حسب الفئة أو السوق اذكر ذلك في القيمة. تجاهل أي بند لم تجد له مصدراً.",
          prompt: task,
          query: car + (kind === "maintenance" ? " maintenance schedule service intervals" : " specifications engine power torque oil capacity tyre size"),
          search: true, requireSources: true, maxTokens: 1500, temperature: 0.1, timeoutMs: 40000
        });
        if (r.error) return reply({ error: r.error }, r.status);
        const items = (r.text || "").split("\n").map(l => l.replace(/^[\s*\-•\d.]+/, "").trim()).filter(l => l.includes("|")).map(l => { const [k, ...v] = l.split("|"); return { label: clean(k.replace(/\*+/g, ""), 80), value: clean(v.join("|").replace(/\*+/g, ""), 220) }; }).filter(x => x.label && x.value).slice(0, 14);
        if (!items.length || !r.sources.length) return reply({ error: "ماقدرتش ألاقي بيانات موثقة بمصادر لهذه السيارة." }, 404);
        return reply({ items, sources: r.sources });
      }

      return reply({ error: "المسار غير موجود" }, 404);
    } catch (err) {
      console.log("Worker error", String(err));
      await logError(env, new URL(req.url).pathname, err);
      return reply({ error: "حدث خطأ داخلي. حاول مرة أخرى بعد قليل." }, 500);
    }
  }
};