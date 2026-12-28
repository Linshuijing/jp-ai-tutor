function createSupabaseStore({ baseUrl, anonKey, schema }) {
  const base = String(baseUrl).replace(/\/+$/, "");
  const profile = String(schema || "");

  async function rest(path, { method = "GET", body, prefer } = {}) {
    const headers = {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      Accept: "application/json",
      "Accept-Profile": profile,
      "Content-Profile": profile,
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    const response = await fetch(`${base}/rest/v1/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      const error = new Error(`store_http_${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  return {
    kind: "supabase",

    async hasAdmin() {
      const rows = await rest("chidoku_admins?select=id&limit=1");
      return Array.isArray(rows) && rows.length > 0;
    },

    async getAdminByUsername(username) {
      const rows = await rest(
        `chidoku_admins?username=eq.${encodeURIComponent(username)}&select=id,username,password_hash&limit=1`
      );
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async createAdmin({ id, username, passwordHash }) {
      try {
        await rest("chidoku_admins", {
          method: "POST",
          body: { id, username, password_hash: passwordHash },
          prefer: "return=minimal",
        });
        return true;
      } catch (error) {
        if (error?.status === 409) return false;
        throw error;
      }
    },

    async createSession({ tokenHash, adminId, expiresAt, userAgent }) {
      await rest("chidoku_sessions", {
        method: "POST",
        body: {
          token_hash: tokenHash,
          admin_id: adminId,
          expires_at: expiresAt,
          user_agent: userAgent || null,
        },
        prefer: "return=minimal",
      });
    },

    async getSession(tokenHash, nowIso) {
      const rows = await rest(
        `chidoku_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&expires_at=gt.${encodeURIComponent(nowIso)}&select=token_hash,admin_id,expires_at&limit=1`
      );
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async deleteSession(tokenHash) {
      await rest(`chidoku_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, {
        method: "DELETE",
        prefer: "return=minimal",
      });
    },

    async purgeExpiredSessions(nowIso) {
      await rest(`chidoku_sessions?expires_at=lt.${encodeURIComponent(nowIso)}`, {
        method: "DELETE",
        prefer: "return=minimal",
      });
    },

    async getSetting(key) {
      const rows = await rest(
        `chidoku_settings?key=eq.${encodeURIComponent(key)}&select=key,value,updated_at&limit=1`
      );
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async putSetting(key, value) {
      const updatedAt = new Date().toISOString();
      const filter = `chidoku_settings?key=eq.${encodeURIComponent(key)}`;
      const patch = () =>
        rest(filter, {
          method: "PATCH",
          body: { value, updated_at: updatedAt },
          prefer: "return=representation",
        });
      const patched = await patch();
      if (Array.isArray(patched) && patched.length > 0) return;
      try {
        await rest("chidoku_settings", {
          method: "POST",
          body: { key, value, updated_at: updatedAt },
          prefer: "return=minimal",
        });
      } catch (error) {
        if (error?.status === 409) {
          const retried = await patch();
          if (Array.isArray(retried) && retried.length > 0) return;
        }
        throw error;
      }
    },

    async close() {},
  };
}

export { createSupabaseStore };
