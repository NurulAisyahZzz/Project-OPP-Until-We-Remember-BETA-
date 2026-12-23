"""Backend Flask: menyajikan game (static/) dan API yang memakai kelas OOP di models.py.

Jalankan:
    1) mysql -u root -p < schema.sql
    2) pip install -r requirements.txt
    3) set DB_PASSWORD=...   (Windows)  /  export DB_PASSWORD=...  (Linux/Mac)
    4) python app.py   ->   buka http://localhost:5000
"""
import json
import os

import mysql.connector
from flask import Flask, jsonify, request, send_from_directory

from models import CHARACTER_CLASSES, Clown, Party

app = Flask(__name__, static_folder="static", static_url_path="/static")

# Sesi pemain disimpan di memori (cukup untuk demo satu pemain/offline).
SESSIONS = {}


# ------------------------------------------------------------------ database
def get_db():
    return mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "until_we_remember"),
    )


def query(sql, params=(), one=False):
    conn = get_db()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(sql, params)          # selalu parameterized (anti SQL injection)
        rows = cur.fetchall()
        return (rows[0] if rows else None) if one else rows
    finally:
        conn.close()


def execute(sql, params=()):
    conn = get_db()
    try:
        cur = conn.cursor()
        cur.execute(sql, params)
        conn.commit()
    finally:
        conn.close()


# ------------------------------------------------------------------- helpers
def build_party(codes):
    members = []
    for code in codes:
        row = query("SELECT * FROM characters WHERE code=%s", (code,), one=True)
        if row is None or code not in CHARACTER_CLASSES:
            raise KeyError(code)
        members.append(CHARACTER_CLASSES[code](row["max_hp"], row["special_cooldown"]))
    return Party(members)


def sync_hp(party, hp_map):
    """HP real-time dihitung di JavaScript; server menyamakan sebelum menghitung efek."""
    for code, hp in (hp_map or {}).items():
        member = party.get(code)
        if member is not None:
            member.restore_hp(hp)


def party_state(party):
    return {m.code: m.hp for m in party.members}


def get_session(player):
    session = SESSIONS.get(player)
    if session is None:
        raise KeyError("session belum dibuat")
    return session


@app.errorhandler(KeyError)
def handle_key_error(err):
    return jsonify(error=f"data tidak ditemukan: {err}"), 400


# -------------------------------------------------------------------- routes
@app.get("/")
def index():
    return send_from_directory("static", "index.html")


@app.get("/api/character/<code>")
def get_character(code):
    row = query("SELECT * FROM characters WHERE code=%s", (code,), one=True)
    if row is None:
        return jsonify(error="karakter tidak ada"), 404
    return jsonify(row)


@app.post("/api/session")
def start_session():
    data = request.get_json(force=True)
    player = data["player_name"]
    loot = query("SELECT outcome, effect_type, value, weight, is_good "
                 "FROM loot_table WHERE support_code=%s", ("clown",))
    SESSIONS[player] = {"party": build_party(data["party"]), "clown": Clown(loot)}
    return jsonify(ok=True, hp=party_state(SESSIONS[player]["party"]))


@app.post("/api/special")
def special():
    data = request.get_json(force=True)
    session = get_session(data["player_name"])
    party = session["party"]
    sync_hp(party, data.get("hp"))
    caster = party.get(data["caster"])
    if caster is None:
        return jsonify(error="caster tidak ada di party"), 400
    result = caster.use_special(party)            # polymorphism terjadi di sini
    return jsonify(result=result, hp=party_state(party))


@app.post("/api/clown")
def clown_act():
    data = request.get_json(force=True)
    session = get_session(data["player_name"])
    party = session["party"]
    sync_hp(party, data.get("hp"))
    result = session["clown"].act(party)
    return jsonify(result=result, hp=party_state(party),
                   bad_streak=session["clown"].bad_streak)


@app.post("/api/save")
def save_game():
    data = request.get_json(force=True)
    session = get_session(data["player_name"])
    sync_hp(session["party"], data.get("hp"))
    execute(
        "INSERT INTO save_data (player_name, slot, stage, party_json, clown_bad_streak) "
        "VALUES (%s, %s, %s, %s, %s) "
        "ON DUPLICATE KEY UPDATE stage=VALUES(stage), party_json=VALUES(party_json), "
        "clown_bad_streak=VALUES(clown_bad_streak)",
        (data["player_name"], data.get("slot", 1), data.get("stage", 1),
         json.dumps(party_state(session["party"])), session["clown"].bad_streak),
    )
    return jsonify(ok=True)


@app.get("/api/save/<player>/<int:slot>")
def load_game(player, slot):
    row = query("SELECT stage, party_json, clown_bad_streak FROM save_data "
                "WHERE player_name=%s AND slot=%s", (player, slot), one=True)
    if row is None:
        return jsonify(error="save tidak ada"), 404
    row["party_json"] = json.loads(row["party_json"])
    return jsonify(row)


@app.get("/api/lore/<int:stage>")
def lore(stage):
    return jsonify(query("SELECT id, title, body FROM lore_entries WHERE stage<=%s", (stage,)))


if __name__ == "__main__":
    app.run(debug=True, port=5000)