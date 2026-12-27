"""SQLite account service. One JSON request per process, over private stdin/stdout."""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import time
from pathlib import Path

SCHEMA = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, nickname TEXT NOT NULL,
 target TEXT NOT NULL, salt BLOB NOT NULL, password_hash BLOB NOT NULL,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
 digest BLOB PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS study_items(
 user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 item TEXT NOT NULL, revision INTEGER NOT NULL, value TEXT, updated_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,item)
);
CREATE TABLE IF NOT EXISTS review_attempts(
 user_id INTEGER NOT NULL, item TEXT NOT NULL, sequence INTEGER NOT NULL,
 answered_at INTEGER NOT NULL, choice TEXT NOT NULL, correct INTEGER NOT NULL,
 grade INTEGER NOT NULL CHECK(grade BETWEEN 1 AND 4), due INTEGER NOT NULL,
 PRIMARY KEY(user_id,item,sequence),
 FOREIGN KEY(user_id,item) REFERENCES study_items(user_id,item) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS review_history ON review_attempts(user_id,answered_at);
"""
NAMES = {"jp203." + k for k in ("reading.v1", "n2exam.v1", "quiz.v1", "notequiz.v1", "chat.v1", "explain.v1",
         "exam-review.v1", "translation.v1", "exam-date", "lexicon.on", "last-lesson", "plan.v1")}
TTL = 7 * 86400


class Failure(Exception):
    def __init__(self, status, message):
        self.status, self.message = status, message


def require(ok, message="请检查提交的数据。"):
    if not ok:
        raise Failure(400, message)


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3,
                          maxmem=64 * 1024**2, dklen=32)


def digest(token):
    return hashlib.sha256(token.encode()).digest()


def profile(data):
    name = data.get("nickname", "")
    target = data.get("target", "N2")
    require(isinstance(name, str) and 1 <= len(name.strip()) <= 24 and name.strip().isprintable(),
            "昵称需要 1 至 24 个可见字符。")
    require(target in ("N1", "N2", "N3", "N4", "N5", "203"), "请选择学习目标。")
    return name.strip(), target


def authenticate(db, action, data, now, old):
    raw = data.get("username")
    password = data.get("password")
    require(isinstance(raw, str) and re.fullmatch(r"[a-zA-Z0-9_]{3,32}", raw.strip()),
            "用户名需为 3 至 32 位字母、数字或下划线。")
    require(isinstance(password, str) and 8 <= len(password) <= 128 and password.strip(),
            "密码长度需为 8 至 128 个字符。")
    username = raw.strip().lower()
    if action == "register":
        nickname, target = profile({**data, "nickname": data.get("nickname") or username[:24]})
        salt = secrets.token_bytes(16)
        encoded = password_hash(password, salt)
        try:
            uid = db.execute("INSERT INTO users(username,nickname,target,salt,password_hash,created_at) "
                             "VALUES(?,?,?,?,?,?)", (username, nickname, target, salt, encoded, now)).lastrowid
        except sqlite3.IntegrityError:
            raise Failure(409, "该用户名已注册，请登录或更换用户名。") from None
    else:
        row = db.execute("SELECT id,salt,password_hash FROM users WHERE username=?", (username,)).fetchone()
        encoded = password_hash(password, row["salt"] if row else secrets.token_bytes(16))
        if not row or not hmac.compare_digest(row["password_hash"], encoded):
            raise Failure(401, "用户名或密码不正确。")
        uid = row["id"]
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires_at<=? OR digest=?", (now, old))
    db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), uid, now + TTL))
    return {"cookie": token, "ttl": TTL, "body": {"ok": True}}


def snapshot(db, uid):
    items = {r["item"]: {"version": r["revision"], "value": r["value"]}
             for r in db.execute("SELECT item,revision,value FROM study_items WHERE user_id=?", (uid,))}
    history = {}
    for r in db.execute("SELECT * FROM review_attempts WHERE user_id=? ORDER BY item,sequence", (uid,)):
        attempt = dict(at=r["answered_at"], choice=r["choice"],
                       correct=bool(r["correct"]), grade=r["grade"], due=r["due"])
        if r["mode"]:
            attempt["mode"] = r["mode"]
        history.setdefault(r["item"], []).append(attempt)
    for key, attempts in history.items():
        value = json.loads(items[key]["value"])
        items[key]["value"] = json.dumps({**value, "attempts": attempts}, ensure_ascii=False)
    return items


def save(db, uid, changes, now):
    require(isinstance(changes, list) and 0 < len(changes) <= 1000)
    versions = {}
    for change in changes:
        require(isinstance(change, dict))
        key, version, value = (change.get(k) for k in ("key", "version", "value"))
        require(isinstance(key, str) and 1 <= len(key) <= 200 and key not in versions)
        require(key in NAMES or key.startswith(("note/", "image/", "jlpt/")))
        require(type(version) is int and 0 <= version < 2**53 and "value" in change)
        require(value is None or isinstance(value, str))
        old = db.execute("SELECT revision FROM study_items WHERE user_id=? AND item=?", (uid,key)).fetchone()
        if version != (old[0] if old else 0):
            raise Failure(409, "另一页面已更新相同记录，请先导出未保存的更改，再刷新页面。")
        attempts = None
        if key.startswith("jlpt/"):
            require(value is not None)
            obj = json.loads(value)
            require(isinstance(obj, dict))
            attempts = obj.pop("attempts", [])
            require(isinstance(attempts, list))
            require(not attempts or isinstance(obj.get("card"), dict))
            value = json.dumps(obj, ensure_ascii=False)
        elif value is not None and key not in ("jp203.exam-date", "jp203.lexicon.on", "jp203.last-lesson"):
            require(isinstance(json.loads(value), dict))
        db.execute("""INSERT INTO study_items VALUES(?,?,?,?,?)
            ON CONFLICT(user_id,item) DO UPDATE SET revision=excluded.revision,
            value=excluded.value, updated_at=excluded.updated_at""", (uid,key,version+1,value,now))
        versions[key] = version + 1
        if attempts is None:
            continue
        count = db.execute("SELECT count(*) FROM review_attempts WHERE user_id=? AND item=?", (uid,key)).fetchone()[0]
        require(len(attempts) >= count)
        for i, a in enumerate(attempts[count:], count):
            require(isinstance(a, dict) and isinstance(a.get("choice"), str) and type(a.get("correct")) is bool)
            require(all(type(a.get(k)) is int and 0 <= a[k] < 2**53 for k in ("at","due","grade")))
            require(1 <= a["grade"] <= 4 and a["correct"] == (a["grade"] != 1))
            mode = a.get("mode")
            require(mode is None or mode in ("recall", "cloze", "kana", "dictation", "order",
                                              "translation", "flash", "answer", "choice"))
            db.execute("""INSERT INTO review_attempts
                       (user_id,item,sequence,answered_at,choice,correct,grade,due,mode)
                       VALUES(?,?,?,?,?,?,?,?,?)""",
                       (uid,key,i,a["at"],a["choice"],a["correct"],a["grade"],a["due"],mode))
    return versions


def process(db, action, data, token, marker):
    now = int(time.time())
    key = digest(token)
    require(isinstance(data, dict))
    if action in ("register", "login"):
        return authenticate(db, action, data, now, key)
    db.execute("BEGIN" if action == "session" else "BEGIN IMMEDIATE")
    row = db.execute("""SELECT u.id,u.username,u.nickname,u.target FROM sessions s JOIN users u ON u.id=s.user_id
                      WHERE s.digest=? AND s.expires_at>?""", (key,now)).fetchone()
    if not row:
        if action == "session":
            return {"body": {"user": None}}
        raise Failure(401, "登录已过期，请重新登录。")
    uid = row["id"]
    stamp = hashlib.sha256(("page:" + token).encode()).hexdigest()
    if action == "session":
        return {"body": {"user": dict(row), "marker": stamp, "items": snapshot(db, uid)}}
    if not hmac.compare_digest(marker.encode(), stamp.encode()):
        raise Failure(401, "当前账号已切换，请刷新页面。")
    if action == "logout":
        db.execute("DELETE FROM sessions WHERE digest=?", (key,))
        return {"cookie": "", "ttl": 0, "body": {"ok": True}}
    if action == "profile":
        nickname, target = profile(data)
        db.execute("UPDATE users SET nickname=?,target=? WHERE id=?", (nickname,target,uid))
        return {"body": {"user": {**dict(row), "nickname": nickname, "target": target}}}
    if action == "save":
        return {"body": {"versions": save(db, uid, data.get("changes"), now)}}
    raise Failure(404, "未知操作。")


def main():
    os.umask(0o077)
    path = Path(sys.argv[1])
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    request = json.load(sys.stdin)
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    try:
        db.executescript(SCHEMA)
        # 旧记录来自篇后选择题。保留空值，前端按选择题解释。
        with db:
            if not any(r["name"] == "mode" for r in db.execute("PRAGMA table_info(review_attempts)")):
                db.execute("BEGIN IMMEDIATE")
                if not any(r["name"] == "mode" for r in db.execute("PRAGMA table_info(review_attempts)")):
                    db.execute("ALTER TABLE review_attempts ADD COLUMN mode TEXT")
        with db:
            return process(db, **request)
    except Failure as exc:
        return {"status": exc.status, "body": {"message": exc.message}}
    except (ValueError, OverflowError):
        return {"status": 400, "body": {"message": "记录格式无效。"}}
    finally:
        db.close()


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False))
