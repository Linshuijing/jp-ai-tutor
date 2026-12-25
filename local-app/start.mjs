/**
 * 启动引导：平台不允许把 .env 打进运行包，模型配置改存页面数据库的 model_config 表。
 * 先把这些变量注入 process.env，再启动主服务；读取失败就原样启动（退回演示模式）。
 *
 * 由 scripts/prepare-publish.mjs 一并复制进发布目录，作为动态页的启动入口。
 */
const SCHEMA_FALLBACK = "tenant_aba5ea39-d5c7-4085-beab-6bf828a74843_schema";

const baseUrl = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const anonKey = process.env.SUPABASE_ANON_KEY || "";

async function readConfigRows() {
  if (!baseUrl || !anonKey) return null;
  const profiles = [
    process.env.SUPABASE_SCHEMA,
    SCHEMA_FALLBACK,
    process.env.SUPABASE_INSTANCE_ID,
    null,
  ].filter((value, index, list) => value !== undefined && list.indexOf(value) === index);

  for (const profile of profiles) {
    const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
    if (profile) headers["Accept-Profile"] = profile;
    try {
      const response = await fetch(`${baseUrl}/rest/v1/model_config?select=name,value`, { headers });
      if (!response.ok) continue;
      const rows = await response.json();
      if (Array.isArray(rows) && rows.length > 0) return rows;
    } catch {
      // 换下一个 profile 再试
    }
  }
  return null;
}

let loaded = 0;
try {
  const rows = await readConfigRows();
  for (const row of rows ?? []) {
    if (row && typeof row.name === "string" && typeof row.value === "string" && row.value !== "") {
      process.env[row.name] = row.value;
      loaded += 1;
    }
  }
} catch {
  // 读取异常时保持演示模式，不阻塞启动
}

console.log(`[boot] model config from database: ${loaded} item(s), configured=${Boolean(process.env.MODEL_API_KEY)}`);

await import("./server.mjs");
