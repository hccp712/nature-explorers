'use strict';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInAnonymously, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import { getFirestore, collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, where } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyDclLj-rtcN0rTYun_I8CLsA5CWAVoAq_M",
  authDomain: "ggoma-nature-explorers.firebaseapp.com",
  projectId: "ggoma-nature-explorers",
  storageBucket: "ggoma-nature-explorers.firebasestorage.app",
  messagingSenderId: "37602500272",
  appId: "1:37602500272:web:ca2bf475ae11b3c510e575"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/drive.file');
googleProvider.setCustomParameters({ prompt: 'select_account' });

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const kst = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' });
const CATS = ['식물', '곤충', '기타', '미확인'];
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

let S = { classes: [], students: [], obs: [] };
let V = { v: 'home' }, N = null, cur = null, T = 'd', F = {}, user = null, loading = false;
let driveToken = sessionStorage.getItem('gd_token') || '';
let driveFolderId = sessionStorage.getItem('gd_folder') || '';

const PANDA = `<svg class="panda" viewBox="0 0 100 100" aria-hidden="true"><circle cx="22" cy="24" r="12" fill="#c1502e"/><circle cx="78" cy="24" r="12" fill="#c1502e"/><circle cx="50" cy="56" r="36" fill="#d9663a"/><ellipse cx="50" cy="66" rx="22" ry="17" fill="#fff"/><circle cx="38" cy="52" r="5" fill="#2d3a24"/><circle cx="62" cy="52" r="5" fill="#2d3a24"/><ellipse cx="50" cy="62" rx="5" ry="3.5" fill="#2d3a24"/><circle cx="77" cy="74" r="12" fill="none" stroke="#8a6a2a" stroke-width="4"/><path d="M86 83l9 9" stroke="#8a6a2a" stroke-width="5" stroke-linecap="round"/></svg>`;

/* 공통 도우미 */
const say = t => new Promise(ok => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'ko-KR'; u.rate = .9; u.onend = u.onerror = ok; speechSynthesis.speak(u); setTimeout(ok, 15000); } catch (e) { ok(); } });
const SP = t => `<button class=sm data-t="${esc(t)}" onclick="say(this.dataset.t)">🔊 다시 듣기</button>`;
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.i); toast.i = setTimeout(() => t.className = '', 3500); };
const go = (v, x = {}) => { V = { v, ...x }; R(); scrollTo(0, 0); };
const C = id => S.classes.find(c => c.id === id);
const St = id => S.students.find(s => s.id === id);
const O = id => S.obs.find(o => o.id === id);
const vis = o => (o.photos || []).filter((b, i) => !(o.hide || []).includes(i));
const shared = cid => S.obs.filter(o => o.classId === cid && o.status === 'shared').sort((a, b) => b.at.localeCompare(a.at));
const mine = () => S.obs.filter(o => o.studentId === cur.id && o.status === 'shared');
const BADGES = [
  ['🌱', '새싹 탐험가', '관찰일지 1개', m => m.length >= 1],
  ['🌸', '꽃 탐험가', '식물 관찰일지 3개', m => m.filter(o => o.cat === '식물').length >= 3],
  ['🐞', '곤충 탐험가', '곤충 관찰일지 3개', m => m.filter(o => o.cat === '곤충').length >= 3],
  ['🎓', '꼬마 자연박사', '관찰일지 10개', m => m.length >= 10],
  ['🌳', '자연의 친구', '관찰일지 30개', m => m.length >= 30]
];
const QS = ['어떤 색이 보여요?', '어떤 모양인지 눈으로 살펴볼까요?', '크기는 내 손보다 큰가요, 작은가요?', '가장 신기한 곳은 어디예요?'];

const out = async () => {
  if (cur?.role === 't') {
    try { await signOut(auth); } catch (e) {}
    driveToken = ''; driveFolderId = '';
    sessionStorage.removeItem('gd_token');
    sessionStorage.removeItem('gd_folder');
  }
  cur = null; N = null; S = { classes: [], students: [], obs: [] }; go('home');
};

/* Google Drive ("내 드라이브/관찰일기") 동기화 */
async function gdFetch(url, opt = {}) {
  const res = await fetch(url, { ...opt, headers: { Authorization: `Bearer ${driveToken}`, ...(opt.headers || {}) } });
  if (res.status === 401) {
    driveToken = ''; sessionStorage.removeItem('gd_token');
    throw new Error('DRIVE_AUTH_EXPIRED');
  }
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(`DRIVE_ERR_${res.status}: ${msg}`);
  }
  return res.json();
}

async function ensureDriveFolder() {
  if (driveFolderId) return driveFolderId;
  const q = encodeURIComponent("name='관찰일기' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const found = await gdFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
  if (found.files && found.files.length) {
    driveFolderId = found.files[0].id;
  } else {
    const created = await gdFetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '관찰일기', mimeType: 'application/vnd.google-apps.folder' })
    });
    driveFolderId = created.id;
  }
  sessionStorage.setItem('gd_folder', driveFolderId);
  return driveFolderId;
}

async function upsertDriveJson(filename, obj) {
  const folderId = await ensureDriveFolder();
  const q = encodeURIComponent(`name='${filename}' and '${folderId}' in parents and trashed=false`);
  const found = await gdFetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
  const content = JSON.stringify(obj, null, 2);
  const meta = found.files?.length ? { name: filename } : { name: filename, parents: [folderId] };
  const boundary = 'ggoma_drive_' + Date.now();
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  const url = found.files?.length
    ? `https://www.googleapis.com/upload/drive/v3/files/${found.files[0].id}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
  const method = found.files?.length ? 'PATCH' : 'POST';
  return gdFetch(url, { method, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
}

async function syncDrive(silent = true) {
  if (!driveToken) {
    if (!silent) toast('구글 드라이브 권한이 만료되었어요. 다시 로그인해 주세요.');
    return false;
  }
  try {
    await upsertDriveJson('학급_학생_정보.json', {
      updatedAt: kst(),
      teacher: cur?.name || '',
      classes: S.classes,
      students: S.students
    });
    await upsertDriveJson('관찰일지_목록.json', {
      updatedAt: kst(),
      observations: S.obs.map(o => ({ ...o, photoCount: (o.photos || []).length }))
    });
    if (!silent) toast('구글 드라이브 "관찰일기" 폴더에 저장했어요!');
    return true;
  } catch (e) {
    console.warn('Drive sync error:', e);
    if (!silent) {
      if (e.message === 'DRIVE_AUTH_EXPIRED') toast('드라이브 인증이 만료되었어요. 다시 Google 로그인해 주세요.');
      else toast('구글 드라이브 저장에 실패했어요. (Drive API 설정을 확인해 주세요)');
    }
    return false;
  }
}

/* Firestore 데이터 로더 */
async function ensureAnonAuth() {
  if (!auth.currentUser) await signInAnonymously(auth);
  return auth.currentUser;
}

async function openStudentLogin() {
  V = { v: 'sl' };
  loading = true;
  S.classes = []; S.students = [];
  R();
  try {
    await ensureAnonAuth();
    const q = query(collection(db, 'classes'), where('open', '==', true));
    const snap = await getDocs(q);
    S.classes = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    say('내가 다니는 반을 골라 주세요.');
  } catch (e) {
    console.error(e);
    toast('학급 정보를 불러오지 못했어요: ' + (e.message || '권한 확인 필요'));
  } finally {
    loading = false; R();
  }
}

async function selectClass(cid) {
  V.c = cid;
  if (!cid) { S.students = []; R(); return; }
  loading = true; R();
  try {
    const q = query(collection(db, 'students'), where('classId', '==', cid));
    const snap = await getDocs(q);
    S.students = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => s.active);
    say('내 이름을 찾아 눌러 주세요.');
  } catch (e) {
    console.error(e);
    toast('학생 목록을 불러오지 못했어요.');
  } finally {
    loading = false; R();
  }
}

async function loadStudentObs(studentId, classId) {
  const uidCur = auth.currentUser?.uid;
  const [sharedSnap, mineSnap] = await Promise.all([
    getDocs(query(collection(db, 'obs'), where('classId', '==', classId), where('status', '==', 'shared'))),
    uidCur ? getDocs(query(collection(db, 'obs'), where('studentUid', '==', uidCur))) : Promise.resolve({ docs: [] })
  ]);
  const map = new Map();
  sharedSnap.docs.forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
  mineSnap.docs.forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
  S.obs = [...map.values()];
}

async function loadTeacherData() {
  if (!user || user.isAnonymous) return;
  loading = true; R();
  try {
    const [cSnap, sSnap] = await Promise.all([
      getDocs(query(collection(db, 'classes'), where('ownerId', '==', user.uid))),
      getDocs(query(collection(db, 'students'), where('ownerId', '==', user.uid)))
    ]);
    S.classes = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    S.students = sSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    const cids = S.classes.map(c => c.id);
    const allObs = [];
    for (let i = 0; i < cids.length; i += 30) {
      const chunk = cids.slice(i, i + 30);
      const oSnap = await getDocs(query(collection(db, 'obs'), where('classId', 'in', chunk)));
      oSnap.docs.forEach(d => allObs.push({ id: d.id, ...d.data() }));
    }
    S.obs = allObs;
  } catch (e) {
    console.error(e);
    toast('선생님 데이터를 불러오는 중 문제가 생겼어요.');
  } finally {
    loading = false; R();
  }
}

async function tSignIn() {
  loading = true; R();
  try {
    const res = await signInWithPopup(auth, googleProvider);
    const cred = GoogleAuthProvider.credentialFromResult(res);
    if (cred?.accessToken) {
      driveToken = cred.accessToken;
      sessionStorage.setItem('gd_token', driveToken);
      driveFolderId = ''; sessionStorage.removeItem('gd_folder');
    }
    user = res.user;
    cur = { role: 't', uid: user.uid, name: user.displayName || user.email };
    await loadTeacherData();
    go('th');
    if (driveToken && S.classes.length) syncDrive(true);
  } catch (e) {
    console.error(e);
    toast('Google 로그인에 실패했어요. 팝업 차단을 확인해 주세요.');
  } finally {
    loading = false; R();
  }
}

/* 화면 */
const VIEWS = {
  home: () => `<section class=c><div>${PANDA}</div><h1>꼬마 자연탐험대</h1><p>오늘의 작은 발견이 내일의 큰 세상이 돼요!</p><button class="b g" ${loading ? 'disabled' : ''} onclick="openStudentLogin()">🧒 어린이</button><button class="b s" ${loading ? 'disabled' : ''} onclick="goTeacher()">👩‍🏫 선생님</button></section>`,

  sl: () => {
    const cs = S.classes.filter(c => c.open), cid = V.c || '', st = S.students.filter(s => s.classId === cid && s.active).sort((a, b) => a.num - b.num);
    return `<section class=c><h2>🏫 내가 다니는 반을 골라 주세요.</h2>${SP('내가 다니는 반을 골라 주세요.')}${loading ? '<p class=tag>불러오는 중…</p>' : ''}<select id=cl onchange="selectClass(this.value)"><option value="">반 고르기</option>${cs.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>${!loading && !cs.length ? '<p>열려 있는 수업이 없어요. 선생님께 알려 주세요.</p>' : ''}${cid ? `<select id=st><option value="">내 이름 고르기</option>${st.map(s => `<option value="${s.id}">${s.num}번 ${esc(s.name)}</option>`).join('')}</select><button class="b g" ${loading ? 'disabled' : ''} onclick="enter()">들어가기</button>` : ''}<button class=sm onclick="go('home')">처음으로</button></section>`;
  },

  sh: () => {
    const m = mine(), me = St(cur.id);
    if (!me) { out(); return ''; }
    const got = BADGES.filter(b => b[3](m)), nw = got.filter(b => !(me.seen || []).includes(b[1]));
    if (nw.length) {
      me.seen = [...(me.seen || []), ...nw.map(b => b[1])];
      updateDoc(doc(db, 'students', me.id), { seen: me.seen }).catch(console.error);
      setTimeout(() => { toast('🎉 새로운 탐험 배지: ' + nw.map(b => b[1]).join(', ')); say('새로운 탐험 배지를 얻었어요!'); }, 300);
    }
    const pend = S.obs.filter(o => o.studentId === cur.id && o.status === 'pending').length;
    return `<section class=c><div>${PANDA}</div><h2>${esc(me.name)} 탐험대원, 안녕!</h2>${pend ? `<p class=tag>선생님이 확인 중인 발견 ${pend}개</p>` : ''}<button class="b g pulse" onclick="newObs()">🔍 새로운 발견</button><button class="b k" onclick="go('sf');say('친구들은 무엇을 발견했을까요?')">👫 친구들의 발견</button><button class="b s" onclick="go('sx')">📖 나만의 도감</button><button class="b p" onclick="go('sb')">🏅 탐험 배지</button></section>`;
  },

  sn: () => {
    const n = N, p = n.photos; const bar = `<p><b>${Math.min(n.step, 4)}/4 단계</b></p>`;
    if (n.step === 1) return `<section class=c>${bar}<h2>📸 발견한 것을 사진으로 찍어 보세요!</h2>${SP('발견한 것을 사진으로 찍어 보세요!')}<p>사람 얼굴이나 이름표는 찍지 않아요.</p><div class=row>${p.map((b, i) => `<div class=tn><img src="${b}" alt="사진 ${i + 1}"><button aria-label="사진 지우기" onclick="rmPhoto(${i})">✕</button></div>`).join('')}</div><label class="b k" style="display:flex;align-items:center;justify-content:center;${p.length >= 5 ? 'opacity:.45;pointer-events:none' : 'cursor:pointer'}">📷 사진 찍기 (${p.length}/5)<input type=file accept="image/*" capture=environment hidden onchange="addPhoto(this)" ${p.length >= 5 ? 'disabled' : ''}></label>${p.length >= 5 ? '<p>사진은 5장까지 찍을 수 있어요.</p>' : ''}<button class="b g" ${p.length ? '' : 'disabled'} onclick="step(2)">다음</button><button class=sm onclick="go('sh')">그만하기</button></section>`;
    if (n.step === 2) return `<section class=c>${bar}<div class=row>${p.map(b => `<img class=tn style="width:80px;height:80px;object-fit:cover;border-radius:12px" src="${b}" alt="">`).join('')}</div><div class=q>${esc(QS[n.q])}</div><p class=tag>기본 질문</p>${SP(QS[n.q])}<button class=sm onclick="nextQ()">다른 질문</button><button class="b g" onclick="step(3)">이야기하러 가기</button></section>`;
    if (n.step === 3) return `<section class=c>${bar}<h2>🎤 무엇을 발견했는지 이야기해 주세요.</h2>${SP('무엇을 발견했는지 이야기해 주세요.')}${n.rec ? `<p class="q pulse">🔴 녹음 중이에요…</p><button class="b p" onclick="recStop()">⏹ 그만 말하기</button>` : `<button class="b s" onclick="recStart()">🎤 ${n.audio ? '다시 녹음하기' : '녹음 시작'}</button>`}${n.audio && !n.rec ? `<audio controls src="${n.audio}"></audio><button class="b g" onclick="step(4)">다음</button>` : ''}<p style="font-size:14px">녹음은 최대 60초예요.</p></section>`;
    if (n.step === 4) return `<section class=c>${bar}<h2>💾 관찰일지를 저장할까요?</h2><div class=row>${p.map(b => `<img class=tn style="width:80px;height:80px;object-fit:cover;border-radius:12px" src="${b}" alt="">`).join('')}</div><p>내가 이야기한 내용을 다시 들어 볼까요?</p>${n.audio ? `<audio controls src="${n.audio}"></audio>` : ''}${n.text ? `<div class=eg>${esc(n.text)}</div>` : '<p class=tag>글자 변환 없음 · 선생님이 확인해 줘요</p>'}<button class="b g" ${n.busy ? 'disabled' : ''} onclick="submit()">${n.busy ? '저장 중…' : '저장하기'}</button><button class=sm onclick="step(3)">다시 녹음</button></section>`;
    return `<section class=c><div>${PANDA}</div><h2>우와! 오늘도 멋진 발견을 했네요!</h2><p>선생님이 확인하면 친구들에게도 보여요.</p><button class="b g" onclick="finishObs()">홈으로</button></section>`;
  },

  sf: () => {
    const l = shared(St(cur.id).classId);
    return `<section><h2>👫 친구들의 발견</h2><div class=row><button class=sm onclick="go('sh')">← 홈</button></div>${l.length ? `<div class=grid>${l.map(o => `<button class=card style="cursor:pointer;font:inherit" onclick="go('sd',{id:'${o.id}'})"><img class=th src="${vis(o)[0] || ''}" alt=""><b>${esc(o.subject || '이름을 모르는 친구')}</b><br><span class=tag>${o.cat}</span> ${o.at.slice(0, 10)}</button>`).join('')}</div>` : '<p>아직 공개된 발견이 없어요.</p>'}</section>`;
  },

  sd: () => {
    const o = O(V.id); if (!o) { V = { v: 'sf' }; return VIEWS.sf(); }
    return `<section class=t><button class=sm style="width:fit-content" onclick="go('sf')">← 목록</button><h2>${esc(o.subject || '이름을 모르는 친구')}</h2><div class=grid>${vis(o).map(b => `<img class=th src="${b}" alt="친구의 발견 사진">`).join('')}</div><div class=card><b>🗣 관찰 이야기</b><p>${esc(o.text || '(이야기가 없어요)')}</p>${o.text ? SP(o.text) : ''}</div>${o.info ? `<div class=eg><b>📚 자연 백과</b><p>${esc(o.info)}</p>${SP(o.info)}</div>` : ''}</section>`;
  },

  sx: () => {
    const g = {}; mine().forEach(o => (g[o.subject || '아직 이름을 몰라요'] ??= []).push(o)); const k = Object.keys(g);
    return `<section><h2>📖 나만의 도감</h2><button class=sm onclick="go('sh')">← 홈</button>${k.length ? `<div class=grid style="margin-top:12px">${k.map(n => `<div class=card><img class=th src="${vis(g[n][0])[0] || ''}" alt=""><b>${esc(n)}</b><br>관찰 ${g[n].length}번</div>`).join('')}</div>` : '<p>선생님이 확인한 발견이 도감에 모여요.</p>'}</section>`;
  },

  sb: () => {
    const m = mine();
    return `<section><h2>🏅 탐험 배지</h2><button class=sm onclick="go('sh')">← 홈</button><div class=grid style="margin-top:12px">${BADGES.map(b => { const y = b[3](m); return `<div class=card style="${y ? 'background:var(--sun)' : ''}"><div style="font-size:48px;${y ? '' : 'filter:grayscale(1);opacity:.5'}">${b[0]}</div><b>${b[1]}</b><br>${b[2]}<br>${y ? '✅ 얻었어요!' : '🔒 아직이에요'}</div>`; }).join('')}</div></section>`;
  },

  tl: () => `<section class=c><h2>👩‍🏫 선생님 로그인</h2><p>Google 계정으로 로그인하여 학급·학생을 관리하고 Google 드라이브(<b>관찰일기</b> 폴더)에 저장하세요.</p><button class="b g" ${loading ? 'disabled' : ''} onclick="tSignIn()">🔐 Google 계정으로 로그인</button><button class=sm onclick="go('home')">처음으로</button></section>`,

  th: () => {
    const tab = (k, n) => `<button class="sm ${T === k ? 'on' : ''}" onclick="setTab('${k}')">${n}</button>`;
    return `<section class=t><div class=row style="justify-content:space-between"><span>👤 ${esc(cur?.name || '')}</span><div class=row><button class=sm onclick="syncDrive(false)">☁️ 드라이브 저장</button><button class=sm onclick="loadTeacherData()">🔄 새로고침</button></div></div><div class=tabs>${tab('d', '대시보드')}${tab('m', '학급·학생')}${tab('l', '일지 목록')}</div>${{ d: tDash, m: tMng, l: tList }[T]()}</section>`;
  },

  td: () => {
    const o = O(V.id); if (!o) { V = { v: 'th' }; return VIEWS.th(); }
    const s = St(o.studentId), c = C(o.classId);
    return `<section class=t><button class=sm style="width:fit-content" onclick="go('th')">← 목록</button><h2>${esc(c?.name)} ${s?.num}번 ${esc(s?.name)} · ${o.at}</h2><span class=tag>${o.status === 'shared' ? '공개' : o.status === 'hidden' ? '비공개' : '검토 대기'}</span>
<p>공개할 사진을 확인해요. 얼굴·이름표가 보이면 체크해서 제외하세요.</p><div class=grid>${(o.photos || []).map((b, i) => `<div class=card><img class=th src="${b}" alt="사진 ${i + 1}"><label><input type=checkbox style="width:auto" ${(o.hide || []).includes(i) ? 'checked' : ''} onchange="hid('${o.id}',${i},this.checked)"> 공개 제외</label></div>`).join('')}</div>
<b>원본 음성</b>${o.audio ? `<audio controls src="${o.audio}"></audio>` : ''}<label>관찰 텍스트 ${o.textSrc ? `<span class=tag>${esc(o.textSrc)}</span>` : ''}<textarea id=tx>${esc(o.text)}</textarea></label><label>대상명<input id=sb value="${esc(o.subject)}" placeholder="예: 무당벌레로 보여요"></label><label>분류<select id=ct>${CATS.map(c => `<option ${c === o.cat ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>자연 백과 <span class=tag>선생님이 쓰거나 확인한 설명</span><textarea id=inf>${esc(o.info)}</textarea></label>
<div class=row><button class="b g" style="width:auto" onclick="tSave('${o.id}')">저장</button><button class="b s" style="width:auto" onclick="tPub('${o.id}','shared')">학급에 공개</button><button class="b k" style="width:auto" onclick="tPub('${o.id}','hidden')">비공개</button><button class="b p" style="width:auto" onclick="tDel('${o.id}')">삭제</button></div></section>`;
  }
};

const tDash = () => S.classes.length ? S.classes.map(c => {
  const os = S.obs.filter(o => o.classId === c.id), n = k => os.filter(o => o.cat === k).length;
  return `<div class=card><h3>${esc(c.name)} ${c.open ? '🟢 수업 열림' : '⚪ 닫힘'}</h3><p>전체 ${os.length} · 검토 대기 <b>${os.filter(o => o.status === 'pending').length}</b> · 공개 ${os.filter(o => o.status === 'shared').length}</p><p>식물 ${n('식물')} · 곤충 ${n('곤충')} · 기타 ${n('기타')} · 미확인 ${n('미확인')}</p><button class=sm onclick="goPending('${c.id}')">검토 대기 보기</button></div>`;
}).join('') : `<div class=card><p>아직 등록된 학급이 없어요. <b>학급·학생</b> 탭에서 첫 학급을 만들어 보세요!</p></div>`;

const tMng = () => `<div class=row><input id=nc placeholder="새 학급 이름" style="width:220px"><button class=sm onclick="addC()">학급 추가</button></div>
<div class=row><select id=sc style="width:160px">${S.classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><input id=sn type=number min=1 placeholder="번호" style="width:90px"><input id=sm placeholder="이름" style="width:160px"><button class=sm onclick="addS()">학생 추가</button></div>
${S.classes.map(c => `<div class=card><h3>${esc(c.name)} <button class=sm onclick="toggleClass('${c.id}')">${c.open ? '수업 닫기' : '수업 열기'}</button></h3><div class=sc><table>${S.students.filter(s => s.classId === c.id).sort((a, b) => a.num - b.num).map(s => `<tr><td>${s.num}번</td><td>${esc(s.name)}</td><td>${s.active ? '사용 중' : '비활성'}</td><td><button class=sm onclick="toggleStudent('${s.id}')">${s.active ? '비활성화' : '다시 사용'}</button></td></tr>`).join('')}</table></div></div>`).join('')}`;

const filt = () => S.obs.filter(o => (!F.c || o.classId === F.c) && (!F.f || o.at.slice(0, 10) >= F.f) && (!F.e || o.at.slice(0, 10) <= F.e) && (!F.k || o.cat === F.k) && (!F.st || o.status === F.st) && (!F.q || ((o.subject || '') + ' ' + (o.text || '')).includes(F.q))).sort((a, b) => b.at.localeCompare(a.at));

const tList = () => {
  const l = filt(), sel = (k, opts) => `<select style="width:150px" onchange="setF('${k}',this.value)"><option value="">전체</option>${opts.map(([v, n]) => `<option value="${v}" ${F[k] === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  return `<div class=row>${sel('c', S.classes.map(c => [c.id, c.name]))}${sel('k', CATS.map(c => [c, c]))}${sel('st', [['pending', '검토 대기'], ['shared', '공개'], ['hidden', '비공개']])}<input type=date value="${F.f || ''}" style="width:160px" onchange="setF('f',this.value)" aria-label="시작일"><input type=date value="${F.e || ''}" style="width:160px" onchange="setF('e',this.value)" aria-label="종료일"><input placeholder="대상·내용 검색" value="${esc(F.q || '')}" style="width:180px" onchange="setF('q',this.value)"><button class="sm" onclick="resetF()">초기화</button><button class="sm on" onclick="exp()">📥 엑셀 내려받기</button></div>
<div class=sc><table><tr><th>날짜</th><th>학급</th><th>학생</th><th>대상</th><th>분류</th><th>상태</th><th></th></tr>${l.map(o => { const s = St(o.studentId); return `<tr><td>${o.at.slice(0, 10)}</td><td>${esc(C(o.classId)?.name)}</td><td>${s?.num}번 ${esc(s?.name)}</td><td>${esc(o.subject || '-')}</td><td>${o.cat}</td><td>${{ pending: '검토 대기', shared: '공개', hidden: '비공개' }[o.status]}</td><td><button class=sm onclick="go('td',{id:'${o.id}'})">열기</button></td></tr>`; }).join('') || '<tr><td colspan=7>일지가 없어요. 어린이 화면에서 발견을 제출하면 여기에 나타나요.</td></tr>'}</table></div>`;
};

function R() {
  $('#top').innerHTML = `<span>${PANDA}꼬마 자연탐험대</span>${cur ? '<button class=sm onclick="out()">나가기</button>' : ''}`;
  $('#app').innerHTML = VIEWS[V.v]();
}

/* UI 헬퍼 */
const setTab = k => { T = k; R(); };
const setF = (k, v) => { F[k] = v; R(); };
const resetF = () => { F = {}; R(); };
const goPending = cid => { F = { c: cid, st: 'pending' }; T = 'l'; R(); };
const rmPhoto = i => { N.photos.splice(i, 1); R(); };
const nextQ = () => { N.q = (N.q + 1) % QS.length; R(); say(QS[N.q]); };
const finishObs = () => { N = null; go('sh'); };

async function goTeacher() {
  if (user && !user.isAnonymous) {
    cur = { role: 't', uid: user.uid, name: user.displayName || user.email };
    await loadTeacherData();
    go('th');
  } else {
    go('tl');
  }
}

/* 학생 동작 */
async function enter() {
  const id = $('#st').value;
  if (!id) return toast('내 이름을 골라 주세요');
  loading = true; R();
  try {
    const st = St(id);
    await loadStudentObs(id, st.classId);
    cur = { role: 's', id, classId: st.classId };
    go('sh');
  } catch (e) {
    console.error(e);
    toast('입장하지 못했어요. 다시 눌러 주세요.');
  } finally {
    loading = false; R();
  }
}

function newObs() { N = { id: uid(), step: 1, photos: [], audio: null, text: '', q: Math.floor(Math.random() * QS.length) }; go('sn'); say('발견한 것을 사진으로 찍어 보세요!'); }
function step(n) { if (N.rec) return; N.step = n; R(); if (n === 2) say(QS[N.q]); if (n === 3) say('무엇을 발견했는지 이야기해 주세요.'); if (n === 4) say('내가 이야기한 내용을 다시 들어 볼까요?'); }

async function addPhoto(el) {
  const f = el.files[0]; el.value = ''; if (!f || N.photos.length >= 5) return;
  try {
    const im = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, 640 / Math.max(im.width, im.height));
    const c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    N.photos.push(c.toDataURL('image/jpeg', 0.65));
    R();
    if (N.photos.length >= 5) say('사진은 5장까지 찍을 수 있어요.');
  } catch (e) { toast('사진을 불러오지 못했어요. 다시 찍어 주세요.'); }
}

const blobToDataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });

async function recStart() {
  try {
    await new Promise(r => { speechSynthesis.cancel(); setTimeout(r, 200); });
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    let mr;
    try { mr = new MediaRecorder(st, { audioBitsPerSecond: 24000 }); }
    catch (e) { mr = new MediaRecorder(st); }
    const ch = [];
    mr.ondataavailable = e => e.data.size && ch.push(e.data);
    mr.onstop = async () => {
      st.getTracks().forEach(t => t.stop()); clearTimeout(N.tm);
      try { N.sr && N.sr.stop(); } catch (e) {}
      const blob = new Blob(ch, { type: mr.mimeType || 'audio/mp4' });
      N.audio = await blobToDataUrl(blob);
      N.rec = 0; R();
    };
    N.mr = mr; N.text = ''; N.audio = null;
    if (SR) try {
      const r = new SR(); r.lang = 'ko-KR'; r.continuous = true;
      r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) N.text += (N.text ? ' ' : '') + e.results[i][0].transcript.trim(); };
      r.onerror = () => {}; r.start(); N.sr = r;
    } catch (e) {}
    mr.start(); N.rec = 1; N.tm = setTimeout(recStop, 60000); R();
  } catch (e) { toast('마이크를 쓸 수 없어요. 권한을 확인하거나 선생님께 말해 주세요.'); }
}
const recStop = () => { if (N.mr && N.mr.state !== 'inactive') N.mr.stop(); };

async function submit() {
  if (N.busy) return; N.busy = 1; R();
  try {
    await ensureAnonAuth();
    const docData = {
      classId: St(cur.id).classId,
      studentId: cur.id,
      studentUid: auth.currentUser.uid,
      at: kst(),
      cat: '미확인',
      subject: '',
      text: N.text,
      textSrc: N.text ? '브라우저 음성 변환 · 선생님 확인 필요' : '',
      photos: N.photos,
      audio: N.audio || null,
      status: 'pending',
      hide: [],
      info: ''
    };
    const approxSize = JSON.stringify(docData).length;
    if (approxSize > 950000) {
      toast('사진이나 녹음이 너무 커요. 사진 수를 줄이거나 짧게 녹음해 주세요.');
      N.busy = 0; R(); return;
    }
    const ref = await addDoc(collection(db, 'obs'), docData);
    S.obs.push({ id: ref.id, ...docData });
    N.step = 5;
  } catch (e) {
    console.error(e);
    toast('저장하지 못했어요. 사진과 녹음은 그대로예요. 다시 눌러 주세요.');
  }
  N.busy = 0; R();
  if (N.step === 5) say('우와! 오늘도 멋진 발견을 했네요!');
}

/* 교사 동작 */
const hid = async (id, i, on) => {
  const o = O(id);
  const next = on ? [...new Set([...(o.hide || []), i])] : (o.hide || []).filter(x => x !== i);
  o.hide = next;
  await updateDoc(doc(db, 'obs', id), { hide: next });
};

async function tSave(id) {
  const o = O(id);
  const patch = { text: $('#tx').value, subject: $('#sb').value.trim(), cat: $('#ct').value, info: $('#inf').value };
  await updateDoc(doc(db, 'obs', id), patch);
  Object.assign(o, patch);
  syncDrive(true);
  toast('저장했어요');
}

async function tPub(id, st) {
  if (st === 'shared' && !confirm('사진·글에 이름, 얼굴, 이름표가 없는지 확인했나요?')) return;
  await tSave(id);
  await updateDoc(doc(db, 'obs', id), { status: st });
  O(id).status = st;
  syncDrive(true);
  toast(st === 'shared' ? '학급에 공개했어요' : '비공개로 바꿨어요');
  go('th');
}

async function tDel(id) {
  if (!confirm('이 일지를 완전히 삭제할까요? 되돌릴 수 없어요.')) return;
  await deleteDoc(doc(db, 'obs', id));
  S.obs = S.obs.filter(o => o.id !== id);
  syncDrive(true);
  go('th');
}

async function addC() {
  const n = $('#nc').value.trim(); if (!n) return toast('학급 이름을 써 주세요');
  try {
    const data = { name: n, open: true, ownerId: user.uid, createdAt: kst() };
    const ref = await addDoc(collection(db, 'classes'), data);
    S.classes.push({ id: ref.id, ...data });
    syncDrive(true);
    toast(`'${n}' 학급을 추가했어요 (수업 열림)`);
    R();
  } catch (e) {
    console.error(e);
    toast('학급 추가에 실패했어요.');
  }
}

async function addS() {
  const c = $('#sc').value, n = +$('#sn').value, m = $('#sm').value.trim();
  if (!c || !n || !m) return toast('학급, 번호, 이름을 모두 써 주세요');
  if (S.students.some(s => s.classId === c && s.num === n)) return toast('이 학급에 같은 번호가 있어요');
  try {
    const data = { classId: c, num: n, name: m, active: true, seen: [], ownerId: user.uid };
    const ref = await addDoc(collection(db, 'students'), data);
    S.students.push({ id: ref.id, ...data });
    syncDrive(true);
    toast(`${n}번 ${m} 학생을 추가했어요`);
    R();
  } catch (e) {
    console.error(e);
    toast('학생 추가에 실패했어요.');
  }
}

async function toggleClass(cid) {
  const c = C(cid); const next = !c.open;
  await updateDoc(doc(db, 'classes', cid), { open: next });
  c.open = next;
  syncDrive(true);
  R();
}

async function toggleStudent(sid) {
  const s = St(sid); const next = !s.active;
  await updateDoc(doc(db, 'students', sid), { active: next });
  s.active = next;
  syncDrive(true);
  R();
}

function exp() {
  const rows = filt(); if (!rows.length) return toast('내보낼 일지가 없어요');
  const sf = v => typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  const d = [['학급', '번호', '학생명', '날짜', '대상명', '분류', '관찰 텍스트', '자연 백과', '사진 수', '관리용 파일 참조']].concat(
    rows.map(o => { const s = St(o.studentId); return [C(o.classId)?.name, s?.num, s?.name, o.at.slice(0, 10), o.subject, o.cat, o.text, o.info, (o.photos || []).length, o.id].map(sf); })
  );
  const nm = `꼬마자연탐험대_${F.c ? C(F.c).name : '전체'}_${F.f || '처음'}_${F.e || kst().slice(0, 10)}`;
  if (window.XLSX) {
    const ws = XLSX.utils.aoa_to_sheet(d), wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '관찰일지'); XLSX.writeFile(wb, nm + '.xlsx');
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + d.map(r => r.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' }));
    a.download = nm + '.csv'; a.click(); toast('엑셀 라이브러리를 못 불러와 CSV로 내려받았어요');
  }
}

/* 전역 바인딩 */
Object.assign(window, {
  go, say, out, openStudentLogin, selectClass, enter, newObs, step, addPhoto, rmPhoto,
  nextQ, recStart, recStop, submit, finishObs, goTeacher, tSignIn, setTab, setF, resetF,
  goPending, hid, tSave, tPub, tDel, addC, addS, toggleClass, toggleStudent, exp, loadTeacherData, syncDrive
});

onAuthStateChanged(auth, u => { user = u; });
R();
