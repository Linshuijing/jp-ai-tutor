import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

function createFileStore(filePath) {
  let state = { admins: [], sessions: {}, settings: {} };
  try {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object") {
        state = {
          admins: Array.isArray(parsed.admins) ? parsed.admins : [],
          sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
          settings: parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {},
        };
      }
    }
  } catch {
    // 本地数据文件损坏时从空状态开始
  }

  function persist() {
    mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ ...state, settings: { ...state.settings } }, null, 2), "utf8");
    renameSync(tmp, filePath);
  }

  return {
    kind: "file",

    async hasAdmin() {
      return state.admins.length > 0;
    },

    async getAdminByUsername(username) {
      const admin = state.admins.find((item) => item.username === username);
      return admin ? { id: admin.id, username: admin.username, password_hash: admin.passwordHash } : null;
    },

    async createAdmin({ id, username, passwordHash }) {
      if (state.admins.some((item) => item.id === id || item.username === username)) return false;
      state.admins.push({ id, username, passwordHash, createdAt: new Date().toISOString() });
      persist();
      return true;
    },

    async createSession({ tokenHash, adminId, expiresAt, userAgent }) {
      state.sessions[tokenHash] = {
        adminId,
        expiresAt,
        createdAt: new Date().toISOString(),
        userAgent: userAgent || null,
      };
      persist();
    },

    async getSession(tokenHash, nowIso) {
      const session = state.sessions[tokenHash];
      if (!session) return null;
      if (!(new Date(session.expiresAt).getTime() > new Date(nowIso).getTime())) return null;
      return { token_hash: tokenHash, admin_id: session.adminId, expires_at: session.expiresAt };
    },

    async deleteSession(tokenHash) {
      if (tokenHash in state.sessions) {
        delete state.sessions[tokenHash];
        persist();
      }
    },

    async purgeExpiredSessions(nowIso) {
      let changed = false;
      for (const [hash, session] of Object.entries(state.sessions)) {
        if (!(new Date(session.expiresAt).getTime() > new Date(nowIso).getTime())) {
          delete state.sessions[hash];
          changed = true;
        }
      }
      if (changed) persist();
    },

    async getSetting(key) {
      const value = state.settings[key];
      if (value === undefined) return null;
      return { key, value: String(value), updated_at: null };
    },

    async putSetting(key, value) {
      state.settings[key] = String(value);
      persist();
    },

    async close() {},
  };
}

export { createFileStore };
