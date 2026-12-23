"use strict";
/* Until We Remember - prototype
   JavaScript mengurus gerak dan animasi real-time.
   Python (Flask) mengurus skill khusus, gacha Clown, dan database. */

// ------------------------------------------------------------ pengaturan
const W = 960, H = 540, GROUND_Y = 470;
const PLAYER_NAME = "demo";
const PARTY_CODES = ["colombina", "harleyquin"];   // maksimal 3, harus ada di tabel characters
const CLOWN_AUTO_SECONDS = 25;                      // Clown muncul sendiri tiap sekian detik
const WALK_SPEED = 220, JUMP_V = -650, GRAVITY = 1800;
const DASH_SPEED = 700, DASH_TIME = 0.15, DASH_COOLDOWN = 2;

// Dipakai kalau animations.json belum ada. Ganti jumlah frame sesuai gambarmu.
const DEFAULT_ANIMS = {
  idle:   { frames: 4,  fps: 6,  loop: true  },
  walk:   { frames: 6,  fps: 10, loop: true  },
  jump:   { frames: 3,  fps: 8,  loop: false },
  skill1: { frames: 6,  fps: 14, loop: false },
  skill2: { frames: 8,  fps: 14, loop: false },
  skill3: { frames: 8,  fps: 14, loop: false },
  ult:    { frames: 12, fps: 14, loop: false },
};
const CLOWN_ANIMS = {
  idle: { frames: 4, fps: 6,  loop: true  },
  act:  { frames: 6, fps: 10, loop: false },
};
// Warna cadangan per karakter (nomor 01 merah, 02 oranye, dst).
const FALLBACK_COLOR = {
  colombina: "#c0392b", harleyquin: "#e67e22", burattino: "#f1c40f",
  doctor: "#27ae60", pierrot: "#2980b9", pantalone: "#8e44ad", rosaura: "#e84393",
};

// ------------------------------------------------------------ helper API
async function api(path, body) {
  const opt = body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : {};
  const res = await fetch(path, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// -------------------------------------------------------------- Animator
class Animator {
  constructor(folder, config, color, label, loadImages) {
    this.folder = folder;
    this.config = config;
    this.color = color;
    this.label = label;
    this.loadImages = loadImages;
    this.images = {};
    this.current = "idle";
    this.frame = 0;
    this.timer = 0;
    this.finished = false;
    this.scale = 1;
    if (loadImages) {
      for (const [name, a] of Object.entries(config)) {
        this.images[name] = [];
        for (let i = 0; i < a.frames; i++) {
          const img = new Image();
          img.src = `${folder}/${name}/${name}_${String(i).padStart(2, "0")}.png`;
          this.images[name].push(img);
        }
      }
    }
  }

  // Kalau animations.json ada -> pakai gambar. Kalau tidak -> kotak pengganti.
  static async create(folder, color, label, defaults) {
    try {
      const res = await fetch(`${folder}/animations.json`);
      if (res.ok) return new Animator(folder, await res.json(), color, label, true);
    } catch (e) { /* abaikan, pakai pengganti */ }
    return new Animator(folder, defaults, color, label, false);
  }

  play(name, restart = false) {
    if (!this.config[name]) name = "idle";
    if (name === this.current && !restart) return;
    this.current = name;
    this.frame = 0;
    this.timer = 0;
    this.finished = false;
  }

  update(dt) {
    const a = this.config[this.current];
    this.timer += dt;
    while (this.timer >= 1 / a.fps) {
      this.timer -= 1 / a.fps;
      this.frame++;
      if (this.frame >= a.frames) {
        if (a.loop) this.frame = 0;
        else { this.frame = a.frames - 1; this.finished = true; }
      }
    }
  }

  draw(ctx, x, y, flip) {
    const a = this.config[this.current];
    const img = this.loadImages ? this.images[this.current]?.[this.frame] : null;
    if (img && img.complete && img.naturalWidth > 0) {
      const w = img.width * this.scale, h = img.height * this.scale;
      ctx.save();
      ctx.translate(x, y);                 // (x, y) = titik kaki karakter
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(img, -w / 2, -h, w, h);
      ctx.restore();
      return;
    }
    // kotak pengganti
    const w = 64, h = 104, dir = flip ? -1 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = this.color;
    ctx.fillRect(-w / 2, -h, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "#efe6d2";
    ctx.lineWidth = 2;
    ctx.strokeRect(-w / 2, -h, w, h);
    ctx.fillStyle = "#efe6d2";
    ctx.beginPath();                        // penanda arah hadap
    ctx.moveTo(dir * (w / 2), -h + 20);
    ctx.lineTo(dir * (w / 2 + 12), -h + 28);
    ctx.lineTo(dir * (w / 2), -h + 36);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#efe6d2";
    ctx.font = "12px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText(this.label, x, y - h - 18);
    ctx.fillText(`${this.current} ${this.frame + 1}/${a.frames}`, x, y - h - 4);
  }
}

// ---------------------------------------------------------------- Member
class Member {
  constructor(info, animator, color) {
    this.code = info.code;
    this.name = info.name;
    this.number = info.number ?? 0;
    this.maxHp = info.max_hp;
    this.hp = info.max_hp;
    this.cooldownSec = info.special_cooldown;
    this.specialCd = 0;
    this.anim = animator;
    this.color = color;
  }
  get alive() { return this.hp > 0; }
}

// ----------------------------------------------------------------- state
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const keys = {};
let party = [];
let activeIdx = 0;
let clownAnim = null;
let ready = false;
let x = 300, y = GROUND_Y, vy = 0, onGround = true, facingLeft = false;
let dashT = 0, dashCd = 0, clownTimer = 0;
const messages = [];

const active = () => party[activeIdx];
const hpMap = () => Object.fromEntries(party.map(m => [m.code, m.hp]));
const isLocked = () => {
  const m = active();
  return m && /^(skill|ult)/.test(m.anim.current) && !m.anim.finished;
};

function log(text) {
  messages.push({ text, t: 6 });
  if (messages.length > 5) messages.shift();
}

function applyHp(map) {
  for (const m of party) if (map[m.code] !== undefined) m.hp = map[m.code];
  if (party.length && !active().alive) {
    const next = party.findIndex(m => m.alive);
    if (next >= 0) activeIdx = next;
  }
}

// ------------------------------------------------------------- sesi game
async function startSession() {
  ready = false;
  try {
    const infos = await Promise.all(PARTY_CODES.map(c => api(`/api/character/${c}`)));
    const members = [];
    for (const info of infos) {
      const color = info.color || FALLBACK_COLOR[info.code] || "#888888";
      const anim = await Animator.create(`/static/${info.sprite_folder}`, color, info.name, DEFAULT_ANIMS);
      members.push(new Member(info, anim, color));
    }
    clownAnim = await Animator.create("/static/assets/00_clown", "#d9d2c0", "Clown", CLOWN_ANIMS);
    const s = await api("/api/session", { player_name: PLAYER_NAME, party: PARTY_CODES });
    party = members;
    activeIdx = 0;
    applyHp(s.hp);
    clownTimer = 0;
    ready = true;
    log("Sesi dimulai. Tekan G untuk memanggil Clown.");
  } catch (e) {
    log("Gagal terhubung ke server: " + e.message);
  }
}

// -------------------------------------------------- aksi yang ke server
async function useSpecial() {
  const m = active();
  if (!ready || !m) return;
  try {
    const r = await api("/api/special", { player_name: PLAYER_NAME, caster: m.code, hp: hpMap() });
    applyHp(r.hp);
    const res = r.result;
    if (res.ok) {
      m.specialCd = m.cooldownSec;
      if (res.effect === "rewind") log(`${m.name} memutar waktu: ${res.target} hidup kembali!`);
      else if (res.effect === "reveal_hidden") log(`${m.name}: platform tersembunyi terlihat (${res.seconds} detik).`);
      else log(`${m.name} memakai skill khusus.`);
    } else if (res.reason === "cooldown") {
      m.specialCd = res.remaining;
      log(`Skill khusus masih cooldown ${res.remaining} detik.`);
    } else if (res.reason === "nobody_to_revive") {
      log("Tidak ada rekan yang perlu dihidupkan.");
    } else {
      log("Skill tidak bisa dipakai: " + res.reason);
    }
  } catch (e) { log("Error: " + e.message); }
}

async function clownAct() {
  if (!ready) return;
  clownTimer = 0;
  try {
    const r = await api("/api/clown", { player_name: PLAYER_NAME, hp: hpMap() });
    clownAnim.play("act", true);
    applyHp(r.hp);
    const res = r.result;
    if (res.effect === "heal") log(`Clown melempar pie apel: +${res.healed} HP!`);
    else if (res.effect === "buff") log(`Clown memberi buff serangan +${res.value} selama ${res.buff.seconds} detik.`);
    else if (res.effect === "bomb") log(`BOM! Clown kaget. Semua kena ${res.value} damage.`);
    else log("Clown merogoh saku... kosong. Zonk.");
  } catch (e) { log("Error: " + e.message); }
}

// -------------------------------------------------------------- input
addEventListener("keydown", e => {
  if (["Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === "KeyR") { startSession(); return; }
  if (!ready) return;
  const m = active();
  if (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3") {
    const i = Number(e.code.slice(-1)) - 1;
    if (party[i] && party[i].alive && !isLocked()) activeIdx = i;
    return;
  }
  if (e.code === "KeyQ") { useSpecial(); return; }
  if (e.code === "KeyG") { clownAct(); return; }
  if (e.code === "KeyH") { m.hp = Math.max(0, m.hp - 20); applyHp(hpMap()); return; }
  if (isLocked()) return;                           // skill tidak bisa dipotong
  if (e.code === "KeyJ") m.anim.play("skill1", true);
  if (e.code === "KeyK") m.anim.play("skill2", true);
  if (e.code === "KeyL") m.anim.play("skill3", true);
  if (e.code === "KeyI") m.anim.play("ult", true);
  if (e.code === "Space" && onGround) { vy = JUMP_V; onGround = false; }
  if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && dashCd === 0) {
    dashT = DASH_TIME;
    dashCd = DASH_COOLDOWN;
  }
});
addEventListener("keyup", e => { keys[e.code] = false; });

// ------------------------------------------------------------- update
function update(dt) {
  for (const msg of messages) msg.t -= dt;
  while (messages.length && messages[0].t <= 0) messages.shift();
  if (!ready) return;

  dashCd = Math.max(0, dashCd - dt);
  for (const m of party) m.specialCd = Math.max(0, m.specialCd - dt);

  const m = active();
  if (!m.alive) { clownAnim.update(dt); return; }   // semua gugur

  if (dashT > 0) {
    dashT -= dt;
    x += (facingLeft ? -1 : 1) * DASH_SPEED * dt;
  } else if (!isLocked()) {
    let moving = false;
    if (keys.KeyA || keys.ArrowLeft)  { x -= WALK_SPEED * dt; facingLeft = true;  moving = true; }
    if (keys.KeyD || keys.ArrowRight) { x += WALK_SPEED * dt; facingLeft = false; moving = true; }
    if (!onGround) m.anim.play("jump");
    else m.anim.play(moving ? "walk" : "idle");
  }
  x = Math.max(50, Math.min(W - 50, x));

  vy += GRAVITY * dt;
  y += vy * dt;
  if (y >= GROUND_Y) { y = GROUND_Y; vy = 0; onGround = true; }

  m.anim.update(dt);
  clownAnim.update(dt);
  if (clownAnim.current === "act" && clownAnim.finished) clownAnim.play("idle");

  clownTimer += dt;
  if (clownTimer >= CLOWN_AUTO_SECONDS) clownAct();
}

// --------------------------------------------------------------- draw
function drawStage() {
  ctx.fillStyle = "#14101a";
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 12; i++) {                    // tirai bergaris di kedua sisi
    ctx.fillStyle = i % 2 ? "#6a1a25" : "#7a1f2b";
    ctx.fillRect(i * 14, 0, 14, H);
    ctx.fillRect(W - (i + 1) * 14, 0, 14, H);
  }
  ctx.fillStyle = "#2a2030";
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = "#c9a24b";
  ctx.fillRect(0, GROUND_Y, W, 3);
}

function drawHud() {
  ctx.textAlign = "left";
  party.forEach((m, i) => {
    const px = 190, py = 18 + i * 46;
    const isActive = i === activeIdx;
    ctx.fillStyle = isActive ? "rgba(0,0,0,0.65)" : "rgba(0,0,0,0.4)";
    ctx.fillRect(px, py, 250, 40);
    ctx.fillStyle = m.color;
    ctx.fillRect(px, py, 6, 40);
    ctx.fillStyle = "#efe6d2";
    ctx.font = (isActive ? "bold " : "") + "13px Georgia, serif";
    const cd = m.specialCd > 0 ? `  Q: ${m.specialCd.toFixed(0)} detik` : "  Q siap";
    ctx.fillText(`${i + 1}  ${m.name}${cd}`, px + 14, py + 16);
    ctx.fillStyle = "#3a2f40";
    ctx.fillRect(px + 14, py + 24, 220, 8);
    ctx.fillStyle = m.alive ? "#c9a24b" : "#555";
    ctx.fillRect(px + 14, py + 24, 220 * (m.hp / m.maxHp), 8);
  });
  ctx.fillStyle = "#efe6d2";
  ctx.font = "13px Georgia, serif";
  ctx.fillText(dashCd > 0 ? `Dash: ${dashCd.toFixed(1)} detik` : "Dash siap", 190, 18 + party.length * 46 + 12);

  ctx.textAlign = "right";
  messages.forEach((msg, i) => {
    ctx.globalAlpha = Math.min(1, msg.t);
    ctx.fillStyle = "#efe6d2";
    ctx.fillText(msg.text, W - 190, 30 + i * 20);
  });
  ctx.globalAlpha = 1;
}

function draw() {
  drawStage();
  if (!ready) {
    ctx.fillStyle = "#efe6d2";
    ctx.font = "16px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("Menghubungkan ke server...", W / 2, H / 2);
    drawHud();
    return;
  }
  const m = active();
  const dir = facingLeft ? 1 : -1;
  const bob = Math.sin(performance.now() / 300) * 4;
  clownAnim.draw(ctx, Math.max(60, Math.min(W - 60, x + dir * 90)), GROUND_Y + bob * 0.5, facingLeft);
  if (m.alive) m.anim.draw(ctx, x, y, facingLeft);
  else {
    ctx.fillStyle = "#efe6d2";
    ctx.font = "20px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("Semua gugur. Tekan R untuk mengulang.", W / 2, H / 2);
  }
  drawHud();
}

// --------------------------------------------------------------- loop
let last = performance.now();
function loop(t) {
  const dt = Math.min((t - last) / 1000, 0.05);
  last = t;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

startSession();
requestAnimationFrame(loop);