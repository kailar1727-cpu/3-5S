import { useState, useEffect, useRef, useCallback } from "react";
import { Camera, Check, ChevronDown, Trash2, Trophy, X, Plus, LogOut, Lock } from "lucide-react";

// ============================================================
// Supabase 연결 정보
// ============================================================
const SUPABASE_URL = "https://vneneqlkiurxfroagqeu.supabase.co";
const ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZuZW5lcWxraXVyeGZyb2FncWV1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc4Mjk2MTYsImV4cCI6MjEwMzQwNTYxNn0.ZQmr_sZNbeTgnMy67GKrd-A6viend5rho_Ov1YTrc_A";

async function authLogin(email, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || "로그인 실패");
  return data; // { access_token, user: {id, email} }
}

function rest(path, token) {
  return {
    async get() {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    async post(body, opts = {}) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}${opts.onConflict ? `?on_conflict=${opts.onConflict}` : ""}`, {
        method: "POST",
        headers: {
          apikey: ANON_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Prefer: opts.merge ? "resolution=merge-duplicates,return=representation" : "return=representation",
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    async patch(body) {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        method: "PATCH",
        headers: {
          apikey: ANON_KEY,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    async del() {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        method: "DELETE",
        headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` },
      });
      if (!r.ok) throw new Error(await r.text());
    },
  };
}

async function uploadPhoto(token, path, blob) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/inspection-photos/${path}`, {
    method: "POST",
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg", "x-upsert": "true" },
    body: blob,
  });
  if (!r.ok) throw new Error(await r.text());
  return `${SUPABASE_URL}/storage/v1/object/public/inspection-photos/${path}`;
}

function compressImage(file, maxDim = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ============================================================
// 체크리스트 정의
// ============================================================
const CATEGORIES = [
  { key: "정위치", items: ["물품의 위치 표시(라벨, 바닥선 등)가 명확한가?", "물품이 지정된 위치에 정확히 보관되어 있는가?", "물품 위치 변경 시 기록 및 공유가 잘 이루어지는가?"] },
  { key: "정품", items: ["지정된 품목 외 타 품목이 혼재되어 있지 않은가?", "불필요한 물품, 폐기대상 물품이 즉시 분리·처리되는가?"] },
  { key: "정량", items: ["재고 수량에 대한 최소/최대 기준이 세워져 있는가?", "재고 수량이 최소/최대 기준 내에 있는가?", "재고 부족/과잉 시 신속히 조치되고 있는가?"] },
  { key: "정리", items: ["불필요한 물품, 포장재, 쓰레기 등이 즉시 제거되는가?", "통로 및 작업공간이 장애물 없이 확보되어 있는가?"] },
  { key: "정돈", items: ["물품이 종류별로 체계적으로 배치되어 있는가?", "물품이 높이, 크기, 무게 등에 따라 적절히 정렬되어 있는가?", "자재/도구가 사용 후 제자리에 잘 정돈되어 있는가?"] },
  { key: "청소", items: ["바닥, 선반, 장비, 출입문 등 청소상태가 양호한가?", "청소도구가 잘 정돈·보관되어 있는가?"] },
  { key: "청결", items: ["작업자 개인 위생(복장, 장갑 등)이 잘 유지되고 있는가?", "먼지, 오염, 누수 등 위생상 문제가 없는가?"] },
  { key: "습관화", items: ["3정 5S 관련 규정이 잘 지켜지고 있는가?", "개선사항이 발견될 경우 즉시 조치되고 있는가?", "전 직원이 3정 5S 활동에 적극적으로 참여하고 있는가?"] },
];
const ALL_ITEMS = CATEGORIES.flatMap((c) => c.items.map((label) => ({ cat: c.key, label })));
const RATINGS = [{ v: 5, l: "매우양호" }, { v: 4, l: "양호" }, { v: 3, l: "보통" }, { v: 2, l: "미흡" }, { v: 1, l: "불량" }];

const COLORS = {
  ink: "#1C2B36", inkSoft: "#4A5A64", bg: "#F3F5F4", surface: "#FFFFFF",
  border: "#DDE3E1", orange: "#E0672A", orangeSoft: "#FCE7DA", green: "#2E7D5C", amber: "#C08A1E",
};
const fontStack = `-apple-system,"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif`;
const monoStack = `"JetBrains Mono","SFMono-Regular",Menlo,monospace`;

const NOW = new Date();
const YEAR = NOW.getFullYear();
const QUARTER = Math.ceil((NOW.getMonth() + 1) / 3);

// ============================================================
// 로그인 화면
// ============================================================
function LoginScreen({ onLogin }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!email || !password) { setErr("이메일과 비밀번호를 입력해주세요."); return; }
    setErr(""); setLoading(true);
    try {
      const data = await authLogin(email, password);
      onLogin(data);
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ fontFamily: fontStack, minHeight: "100%", background: COLORS.ink, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div style={{ background: COLORS.surface, borderRadius: 16, padding: "32px 28px", width: "100%", maxWidth: 340 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <Lock size={16} color={COLORS.orange} />
          <span style={{ fontSize: 11, letterSpacing: 1, color: COLORS.inkSoft, fontFamily: monoStack, textTransform: "uppercase" }}>중부사업본부</span>
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: COLORS.ink, marginBottom: 22 }}>3정5S 현장점검 로그인</div>
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="이메일" type="email"
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          style={{ width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: 9, border: `1px solid ${COLORS.border}`, marginBottom: 10, fontSize: 14, fontFamily: fontStack }} />
        <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="비밀번호" type="password"
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          style={{ width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: 9, border: `1px solid ${COLORS.border}`, marginBottom: 14, fontSize: 14, fontFamily: fontStack }} />
        {err && <div style={{ fontSize: 12.5, color: "#B94A4A", marginBottom: 12 }}>{err}</div>}
        <button onClick={submit} disabled={loading} style={{
          width: "100%", padding: "12px", borderRadius: 9, border: "none", background: COLORS.orange, color: "#fff",
          fontWeight: 700, fontSize: 14, cursor: "pointer", opacity: loading ? 0.7 : 1,
        }}>
          {loading ? "로그인 중..." : "로그인"}
        </button>
      </div>
    </div>
  );
}

// ============================================================
// 메인 앱
// ============================================================
export default function App() {
  const [session, setSession] = useState(null); // { access_token, user }
  const [profile, setProfile] = useState(null); // { name, role, center_id, centers:{name} }
  const [centers, setCenters] = useState([]);
  const [activeCenterId, setActiveCenterId] = useState(null);
  const [tab, setTab] = useState("checklist");
  const [inspection, setInspection] = useState(null);
  const [scores, setScores] = useState({});
  const [tasks, setTasks] = useState([]);
  const [selfItems, setSelfItems] = useState([]);
  const [notes, setNotes] = useState({ good_note: "", improve_note: "" });
  const [dashboardRows, setDashboardRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const token = session?.access_token;
  const isInspector = profile?.role === "inspector";
  const activeCenter = centers.find((c) => c.id === activeCenterId);

  // 로그인 후 프로필 + 센터 목록 로드
  useEffect(() => {
    if (!token) return;
    (async () => {
      const [profRows, centerRows] = await Promise.all([
        rest(`profiles?id=eq.${session.user.id}&select=*,centers(name)`, token).get(),
        rest(`centers?select=*&order=name`, token).get(),
      ]);
      const p = profRows[0];
      setProfile(p);
      setCenters(centerRows);
      setActiveCenterId(p.role === "center_manager" ? p.center_id : centerRows[0]?.id);
    })();
  }, [token]);

  // 센터/분기 바뀔 때 점검 데이터 로드
  const loadInspection = useCallback(async () => {
    if (!token || !activeCenterId) return;
    setBusy(true);
    try {
      let rows = await rest(`inspections?center_id=eq.${activeCenterId}&year=eq.${YEAR}&quarter=eq.${QUARTER}&select=*`, token).get();
      let insp = rows[0];
      if (!insp && isInspector) {
        const created = await rest("inspections", token).post({ center_id: activeCenterId, year: YEAR, quarter: QUARTER, inspector_id: session.user.id });
        insp = created[0];
      }
      setInspection(insp || null);
      setNotes({ good_note: insp?.good_note || "", improve_note: insp?.improve_note || "" });

      if (insp) {
        const [scoreRows, taskRows] = await Promise.all([
          rest(`inspection_scores?inspection_id=eq.${insp.id}&select=*`, token).get(),
          rest(`improvement_tasks?inspection_id=eq.${insp.id}&select=*&order=id`, token).get(),
        ]);
        const sMap = {};
        scoreRows.forEach((r) => { sMap[r.item_index] = r.score; });
        setScores(sMap);
        setTasks(taskRows);
      } else {
        setScores({}); setTasks([]);
      }
      const selfRows = await rest(`self_improvements?center_id=eq.${activeCenterId}&year=eq.${YEAR}&quarter=eq.${QUARTER}&select=*&order=created_at.desc`, token).get();
      setSelfItems(selfRows);
    } finally {
      setBusy(false);
    }
  }, [token, activeCenterId, isInspector, session]);

  useEffect(() => { loadInspection(); }, [loadInspection]);

  // 집계 대시보드 로드
  const loadDashboard = useCallback(async () => {
    if (!token) return;
    const insRows = await rest(`inspections?year=eq.${YEAR}&quarter=eq.${QUARTER}&select=id,center_id,centers(name),inspection_scores(score),improvement_tasks(done)`, token).get();
    const selfRows = await rest(`self_improvements?year=eq.${YEAR}&quarter=eq.${QUARTER}&select=center_id`, token).get();
    const selfCountByCenter = {};
    selfRows.forEach((r) => { selfCountByCenter[r.center_id] = (selfCountByCenter[r.center_id] || 0) + 1; });

    const rows = insRows.map((ins) => {
      const rawSum = ins.inspection_scores.reduce((a, s) => a + (s.score || 0), 0);
      const rawMax = ALL_ITEMS.length * 5;
      const fieldScore = rawMax ? (rawSum / rawMax) * 50 : 0;
      const total = ins.improvement_tasks.length;
      const done = ins.improvement_tasks.filter((t) => t.done).length;
      const completionRate = total ? done / total : 0;
      const improveScore = completionRate * 30;
      const selfCount = selfCountByCenter[ins.center_id] || 0;
      const selfScore = Math.min(selfCount * 5, 20);
      return { center: ins.centers?.name || "?", fieldScore, improveScore, selfScore, completionRate, sum: fieldScore + improveScore + selfScore };
    }).sort((a, b) => b.sum - a.sum);
    setDashboardRows(rows);
  }, [token]);

  useEffect(() => { if (tab === "dashboard") loadDashboard(); }, [tab, loadDashboard]);

  // ---- 액션들 ----
  const setScore = async (idx, val) => {
    setScores((s) => ({ ...s, [idx]: val }));
    const item = ALL_ITEMS[idx];
    await rest("inspection_scores", token).post(
      { inspection_id: inspection.id, item_index: idx, category: item.cat, item_label: item.label, score: val },
      { onConflict: "inspection_id,item_index", merge: true }
    );
  };

  const saveNotes = async () => {
    await rest(`inspections?id=eq.${inspection.id}`, token).patch(notes);
  };

  const addTask = async () => {
    const created = await rest("improvement_tasks", token).post({ inspection_id: inspection.id, center_id: activeCenterId, location: "", description: "" });
    setTasks((t) => [...t, created[0]]);
  };
  const patchTask = async (id, patch) => {
    setTasks((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    await rest(`improvement_tasks?id=eq.${id}`, token).patch(patch);
  };
  const deleteTask = async (id) => {
    setTasks((t) => t.filter((x) => x.id !== id));
    await rest(`improvement_tasks?id=eq.${id}`, token).del();
  };
  const uploadTaskPhoto = async (task, file, field) => {
    const blob = await compressImage(file);
    const path = `${activeCenter?.name}/${YEAR}-Q${QUARTER}/task_${task.id}_${field}_${Date.now()}.jpg`;
    const url = await uploadPhoto(token, path, blob);
    const patch = field === "before" ? { before_photo_url: url } : { after_photo_url: url, done: true };
    await patchTask(task.id, patch);
  };

  const addSelfItem = async () => {
    const created = await rest("self_improvements", token).post({ center_id: activeCenterId, year: YEAR, quarter: QUARTER, title: "새 자체개선 사례", description: "" });
    setSelfItems((s) => [created[0], ...s]);
  };
  const patchSelf = async (id, patch) => {
    setSelfItems((s) => s.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    await rest(`self_improvements?id=eq.${id}`, token).patch(patch);
  };
  const deleteSelf = async (id) => {
    setSelfItems((s) => s.filter((x) => x.id !== id));
    await rest(`self_improvements?id=eq.${id}`, token).del();
  };
  const uploadSelfPhoto = async (item, file) => {
    const blob = await compressImage(file);
    const path = `${activeCenter?.name}/${YEAR}-Q${QUARTER}/self_${item.id}_${Date.now()}.jpg`;
    const url = await uploadPhoto(token, path, blob);
    await patchSelf(item.id, { photo_url: url });
  };

  if (!session) return <LoginScreen onLogin={setSession} />;
  if (!profile) return <div style={{ padding: 40, fontFamily: fontStack, color: COLORS.inkSoft }}>불러오는 중...</div>;

  const canEditTaskFields = isInspector;
  const canEditSelf = profile.role === "center_manager";

  return (
    <div style={{ fontFamily: fontStack, background: COLORS.bg, minHeight: "100%", color: COLORS.ink }}>
      {/* Header */}
      <div style={{ background: COLORS.ink, color: "#fff", padding: "16px 20px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div>
            <div style={{ fontSize: 10.5, letterSpacing: 1.3, color: "#9FB0B8", fontFamily: monoStack, textTransform: "uppercase" }}>
              {YEAR}년 {QUARTER}분기 · {profile.name} ({isInspector ? "점검자" : "센터담당자"})
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, marginTop: 2 }}>3정5S 현장점검</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {isInspector ? (
              <div style={{ position: "relative" }}>
                <button onClick={() => setPickerOpen((o) => !o)} style={{ display: "flex", alignItems: "center", gap: 5, background: "#2B3D48", border: "1px solid #445560", color: "#fff", borderRadius: 8, padding: "8px 11px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  {activeCenter?.name || "센터"} <ChevronDown size={14} />
                </button>
                {pickerOpen && (
                  <div style={{ position: "absolute", right: 0, top: "110%", background: "#fff", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.25)", overflow: "hidden", zIndex: 10, minWidth: 130 }}>
                    {centers.map((c) => (
                      <button key={c.id} onClick={() => { setActiveCenterId(c.id); setPickerOpen(false); }} style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 13px", border: "none", background: c.id === activeCenterId ? COLORS.orangeSoft : "#fff", cursor: "pointer", fontSize: 13.5, color: COLORS.ink }}>{c.name}</button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <span style={{ fontSize: 13, fontWeight: 700, background: "#2B3D48", padding: "8px 11px", borderRadius: 8 }}>{activeCenter?.name}</span>
            )}
            <button onClick={() => { setSession(null); setProfile(null); }} style={{ background: "none", border: "none", color: "#9FB0B8", cursor: "pointer", display: "flex" }}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", background: COLORS.surface, borderBottom: `1px solid ${COLORS.border}`, position: "sticky", top: 0, zIndex: 5 }}>
        {[
          { key: "checklist", label: "점검 체크리스트" },
          { key: "tasks", label: "개선과제" },
          { key: "self", label: "자체개선" },
          { key: "dashboard", label: "집계 현황" },
        ].map(({ key, label }) => (
          <button key={key} onClick={() => setTab(key)} style={{
            flex: 1, padding: "12px 6px", border: "none", background: "transparent", cursor: "pointer",
            fontSize: 12.5, fontWeight: 600, color: tab === key ? COLORS.orange : COLORS.inkSoft,
            borderBottom: tab === key ? `2.5px solid ${COLORS.orange}` : "2.5px solid transparent",
          }}>{label}</button>
        ))}
      </div>

      <div style={{ padding: "18px 16px 40px", maxWidth: 720, margin: "0 auto" }}>
        {busy && <div style={{ fontSize: 12, color: COLORS.inkSoft, marginBottom: 10 }}>불러오는 중...</div>}

        {tab === "checklist" && (
          !inspection ? (
            <EmptyState text={isInspector ? "점검 데이터를 불러오는 중이거나 생성에 실패했습니다." : "이번 분기 점검이 아직 등록되지 않았습니다. 점검자가 현장점검을 진행하면 여기 표시됩니다."} />
          ) : (
            <>
              <div style={{ background: COLORS.surface, borderRadius: 12, border: `1px solid ${COLORS.border}`, padding: "12px 16px", marginBottom: 16, fontSize: 13, fontFamily: monoStack, color: COLORS.orange, fontWeight: 700 }}>
                총점 {(() => {
                  const rawSum = Object.values(scores).reduce((a, b) => a + (b || 0), 0);
                  return ((rawSum / (ALL_ITEMS.length * 5)) * 100).toFixed(1);
                })()} / 100
              </div>
              {CATEGORIES.map((cat, ci) => (
                <div key={cat.key} style={{ marginBottom: 14 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "baseline", marginBottom: 8 }}>
                    <span style={{ fontSize: 11, fontFamily: monoStack, color: COLORS.orange, fontWeight: 700 }}>{String(ci + 1).padStart(2, "0")}</span>
                    <span style={{ fontSize: 14.5, fontWeight: 700 }}>{cat.key}</span>
                  </div>
                  <div style={{ background: COLORS.surface, borderRadius: 12, border: `1px solid ${COLORS.border}`, overflow: "hidden" }}>
                    {cat.items.map((label, ii) => {
                      const idx = ALL_ITEMS.findIndex((it) => it.cat === cat.key && it.label === label);
                      return (
                        <div key={ii} style={{ padding: "11px 14px", borderTop: ii ? `1px solid ${COLORS.border}` : "none" }}>
                          <div style={{ fontSize: 13, marginBottom: 7, lineHeight: 1.4 }}>{label}</div>
                          <div style={{ display: "flex", gap: 5 }}>
                            {RATINGS.map((r) => (
                              <button key={r.v} disabled={!isInspector} onClick={() => setScore(idx, r.v)} style={{
                                flex: 1, padding: "6px 2px", borderRadius: 7, fontSize: 11, cursor: isInspector ? "pointer" : "default",
                                border: `1px solid ${scores[idx] === r.v ? COLORS.orange : COLORS.border}`,
                                background: scores[idx] === r.v ? COLORS.orange : "#fff",
                                color: scores[idx] === r.v ? "#fff" : COLORS.inkSoft,
                                fontWeight: scores[idx] === r.v ? 700 : 500, opacity: isInspector ? 1 : 0.75,
                              }}>{r.l}</button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5, color: COLORS.green }}>우수사항</div>
                <textarea disabled={!isInspector} value={notes.good_note} onChange={(e) => setNotes((n) => ({ ...n, good_note: e.target.value }))} onBlur={saveNotes} rows={2}
                  style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: 10, fontSize: 13, fontFamily: fontStack, resize: "vertical" }} />
              </div>
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 5, color: COLORS.orange }}>개선사항</div>
                <textarea disabled={!isInspector} value={notes.improve_note} onChange={(e) => setNotes((n) => ({ ...n, improve_note: e.target.value }))} onBlur={saveNotes} rows={2}
                  style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: 10, fontSize: 13, fontFamily: fontStack, resize: "vertical" }} />
              </div>
            </>
          )
        )}

        {tab === "tasks" && (
          !inspection ? <EmptyState text="이번 분기 점검이 아직 등록되지 않았습니다." /> : (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>개선과제 ({tasks.length}건)</div>
                {canEditTaskFields && (
                  <button onClick={addTask} style={{ display: "flex", alignItems: "center", gap: 5, background: COLORS.ink, color: "#fff", border: "none", borderRadius: 8, padding: "8px 13px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                    <Plus size={14} /> 과제 추가
                  </button>
                )}
              </div>
              {tasks.length === 0 && <EmptyState text="등록된 개선과제가 없습니다." />}
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {tasks.map((t, i) => (
                  <div key={t.id} style={{ background: COLORS.surface, borderRadius: 14, border: `1px solid ${COLORS.border}`, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 9 }}>
                      <span style={{ fontSize: 11, fontFamily: monoStack, color: COLORS.inkSoft }}>#{i + 1}</span>
                      {canEditTaskFields && (
                        <button onClick={() => deleteTask(t.id)} style={{ border: "none", background: "none", cursor: "pointer", color: "#B94A4A", display: "flex" }}><Trash2 size={14} /></button>
                      )}
                    </div>
                    {canEditTaskFields ? (
                      <>
                        <input value={t.location} onChange={(e) => setTasks((ts) => ts.map((x) => x.id === t.id ? { ...x, location: e.target.value } : x))} onBlur={(e) => patchTask(t.id, { location: e.target.value })} placeholder="위치"
                          style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, marginBottom: 7 }} />
                        <textarea value={t.description} onChange={(e) => setTasks((ts) => ts.map((x) => x.id === t.id ? { ...x, description: e.target.value } : x))} onBlur={(e) => patchTask(t.id, { description: e.target.value })} placeholder="개선 필요 내역" rows={2}
                          style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, marginBottom: 9, resize: "vertical" }} />
                      </>
                    ) : (
                      <div style={{ fontSize: 13, marginBottom: 9 }}>
                        <div style={{ color: COLORS.inkSoft, fontSize: 11.5, marginBottom: 2 }}>{t.location || "위치 미입력"}</div>
                        <div>{t.description || "내용 없음"}</div>
                      </div>
                    )}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <PhotoField label="관련사진 (개선 전)" color={COLORS.orange} url={t.before_photo_url} onPick={(f) => uploadTaskPhoto(t, f, "before")} />
                      <PhotoField label="개선사진 (완료 후)" color={COLORS.green} url={t.after_photo_url} onPick={(f) => uploadTaskPhoto(t, f, "after")} />
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 9, fontSize: 12.5, cursor: "pointer" }}>
                      <input type="checkbox" checked={!!t.done} onChange={(e) => patchTask(t.id, { done: e.target.checked })} />
                      <span style={{ color: t.done ? COLORS.green : COLORS.inkSoft, fontWeight: t.done ? 700 : 500, display: "flex", alignItems: "center", gap: 4 }}>{t.done && <Check size={12} />} 완료 처리</span>
                    </label>
                  </div>
                ))}
              </div>
            </>
          )
        )}

        {tab === "self" && (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>자체개선 내역 ({selfItems.length}건)</div>
              {canEditSelf && (
                <button onClick={addSelfItem} style={{ display: "flex", alignItems: "center", gap: 5, background: COLORS.ink, color: "#fff", border: "none", borderRadius: 8, padding: "8px 13px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
                  <Plus size={14} /> 사례 추가
                </button>
              )}
            </div>
            {selfItems.length === 0 && <EmptyState text="등록된 자체개선 사례가 없습니다." />}
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {selfItems.map((it) => (
                <div key={it.id} style={{ background: COLORS.surface, borderRadius: 14, border: `1px solid ${COLORS.border}`, padding: 14 }}>
                  {canEditSelf ? (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7 }}>
                        <input value={it.title} onChange={(e) => setSelfItems((s) => s.map((x) => x.id === it.id ? { ...x, title: e.target.value } : x))} onBlur={(e) => patchSelf(it.id, { title: e.target.value })}
                          style={{ flex: 1, border: "none", borderBottom: `1px solid ${COLORS.border}`, fontSize: 14, fontWeight: 700, padding: "3px 0", marginRight: 8 }} />
                        <button onClick={() => deleteSelf(it.id)} style={{ border: "none", background: "none", cursor: "pointer", color: "#B94A4A" }}><Trash2 size={14} /></button>
                      </div>
                      <textarea value={it.description} onChange={(e) => setSelfItems((s) => s.map((x) => x.id === it.id ? { ...x, description: e.target.value } : x))} onBlur={(e) => patchSelf(it.id, { description: e.target.value })} rows={2} placeholder="개선 내용을 적어주세요"
                        style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${COLORS.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, marginBottom: 9, resize: "vertical" }} />
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{it.title}</div>
                      <div style={{ fontSize: 13, color: COLORS.inkSoft, marginBottom: 9 }}>{it.description}</div>
                    </>
                  )}
                  <div style={{ width: 160 }}>
                    <PhotoField label="사진" color={COLORS.green} url={it.photo_url} onPick={(f) => canEditSelf && uploadSelfPhoto(it, f)} disabled={!canEditSelf} />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "dashboard" && (
          !dashboardRows ? <div style={{ color: COLORS.inkSoft, fontSize: 13 }}>불러오는 중...</div> : (
            <Dashboard rows={dashboardRows} />
          )
        )}
      </div>
    </div>
  );
}

function EmptyState({ text }) {
  return <div style={{ textAlign: "center", padding: "50px 20px", color: "#4A5A64", fontSize: 13, background: "#fff", borderRadius: 12, border: "1px dashed #DDE3E1" }}>{text}</div>;
}

function PhotoField({ label, color, url, onPick, disabled }) {
  const inputRef = useRef(null);
  return (
    <div>
      <div style={{ fontSize: 10.5, color, fontWeight: 700, marginBottom: 5 }}>{label}</div>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} disabled={disabled} />
      {url ? (
        <img src={url} alt="" onClick={() => !disabled && inputRef.current?.click()} style={{ width: "100%", aspectRatio: "4/3", objectFit: "cover", borderRadius: 10, border: "1px solid #DDE3E1", cursor: disabled ? "default" : "pointer" }} />
      ) : (
        <button onClick={() => !disabled && inputRef.current?.click()} disabled={disabled} style={{
          width: "100%", aspectRatio: "4/3", borderRadius: 10, border: "1.5px dashed #DDE3E1", background: "#F7FAF9",
          cursor: disabled ? "default" : "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 5, color: "#4A5A64", fontSize: 11, opacity: disabled ? 0.5 : 1,
        }}>
          <Camera size={19} color={color} /> {disabled ? "권한 없음" : "업로드"}
        </button>
      )}
    </div>
  );
}

function Dashboard({ rows }) {
  const maxSum = Math.max(...rows.map((r) => r.sum), 1);
  const top = rows[0];
  return (
    <div>
      {top && top.sum > 0 && (
        <div style={{ background: `linear-gradient(135deg, ${COLORS.ink}, #2B3D48)`, borderRadius: 16, padding: 18, color: "#fff", display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div>
            <div style={{ fontSize: 10.5, color: "#9FB0B8", fontFamily: monoStack, letterSpacing: 1 }}>최고 득점 센터</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 3 }}>{top.center} 물류팀</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <Trophy size={22} color={COLORS.orange} style={{ marginBottom: 3 }} />
            <div style={{ fontFamily: monoStack, fontSize: 21, fontWeight: 700 }}>{top.sum.toFixed(1)}</div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        {rows.map((r, i) => (
          <div key={r.center} style={{ display: "flex", alignItems: "center", gap: 10, background: "#fff", border: "1px solid #DDE3E1", borderRadius: 11, padding: "9px 13px" }}>
            <span style={{ fontFamily: monoStack, fontSize: 12.5, fontWeight: 700, color: i === 0 ? COLORS.orange : COLORS.inkSoft, width: 16 }}>{i + 1}</span>
            <span style={{ fontSize: 13, fontWeight: 600, width: 56, flexShrink: 0 }}>{r.center}</span>
            <div style={{ flex: 1, height: 7, background: COLORS.bg, borderRadius: 4, overflow: "hidden" }}>
              <div style={{ width: `${(r.sum / maxSum) * 100}%`, height: "100%", background: i === 0 ? COLORS.orange : COLORS.ink }} />
            </div>
            <span style={{ fontFamily: monoStack, fontSize: 12.5, fontWeight: 700, width: 42, textAlign: "right" }}>{r.sum.toFixed(1)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
