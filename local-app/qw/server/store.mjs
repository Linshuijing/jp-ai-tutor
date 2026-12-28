import { createSupabaseStore } from "./store-supabase.mjs";
import { createFileStore } from "./store-file.mjs";
import { DEV_MODE, schemaName, localDataFile } from "./config.mjs";

export function createStore() {
  const env = process.env;
  if (env.SUPABASE_URL && env.SUPABASE_ANON_KEY) {
    return createSupabaseStore({
      baseUrl: env.SUPABASE_URL,
      anonKey: env.SUPABASE_ANON_KEY,
      schema: schemaName || env.SUPABASE_INSTANCE_ID || "",
    });
  }
  if (!DEV_MODE) throw Error("平台数据库配置缺失，禁止切换为本地存储");
  return createFileStore(localDataFile);
}
