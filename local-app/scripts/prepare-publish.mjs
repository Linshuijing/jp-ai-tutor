import { access, cp, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";


const projectRoot = new URL("../", import.meta.url);
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);


async function requireFile(relativePath) {
  const url = new URL(relativePath, projectRoot);
  await access(url);
  return url;
}


await Promise.all([
  requireFile("web/index.html"),
  requireFile("server.mjs"),
  requireFile("server/accounts.py"),
  requireFile("server/account-api.mjs"),
  requireFile("start.mjs"),
  requireFile("package.json"),
  requireFile("package-lock.json"),
  requireFile("data/articles.json"),
  requireFile("data/exam-answers.json"),
  requireFile("data/points.json"),
  requireFile("data/qbank.json"),
  requireFile("shared/explain-text.mjs"),
  requireFile("shared/jlpt.mjs"),
  requireFile("shared/n2.mjs"),
  requireFile("shared/qbank.mjs"),
  requireFile("shared/question-points.mjs"),
  requireFile("shared/point-index.mjs"),
  requireFile("shared/point-items.mjs"),
  requireFile("shared/point-analysis.mjs"),
  requireFile("shared/quiz-context.mjs"),
  requireFile("shared/note-stats.mjs"),
  requireFile("shared/note-merge.mjs"),
  requireFile("shared/qbank-shuffle.mjs"),
  requireFile("shared/note-extract.mjs"),
  requireFile("shared/learning-merge.mjs"),
  requireFile("shared/note-extract.mjs"),
  requireFile("shared/learning-merge.mjs"),
  requireFile("shared/note-quiz.mjs"),
  requireFile("shared/compound-verbs.mjs"),
  requireFile("shared/qrcode.mjs"),
  requireFile("shared/handoff.mjs"),
]);


/**
 * 重置发布目录。
 *
 * 直接 rm 在部分环境会失败：Windows 上若删除被重定向到回收站而回收站不可用，
 * 或旧产物仍被进程占用，rm 会整体抛错并让构建中断。这里退化为重命名，
 * 保证构建继续，同时避免旧产物与新产物混在一起（旧 assets 残留会导致 404）。
 */
async function resetPublishRoot(root) {
  const base = new URL("../.qw-pages/", root);

  // 顺手清理历次降级遗留的目录；环境恢复后它们会被真正删除，清理失败则忽略
  try {
    for (const entry of await readdir(base)) {
      if (entry.startsWith("publish-stale-")) {
        await rm(new URL(entry, base), { force: true, recursive: true }).catch(() => {});
      }
    }
  } catch {
    // 目录尚不存在或不可读，继续走正常流程
  }

  try {
    await rm(root, { force: true, recursive: true });
  } catch {
    await rename(root, new URL(`publish-stale-${Date.now()}/`, base)).catch(() => {});
  }
  await mkdir(root, { recursive: true });
}


await resetPublishRoot(publishRoot);


await Promise.all([
  cp(new URL("web/", projectRoot), new URL("web/", publishRoot), {
    recursive: true,
  }),
  cp(new URL("server.mjs", projectRoot), new URL("server.mjs", publishRoot)),
  // 启动入口：平台注入的数据库地址与 Key 由它读进 process.env
  cp(new URL("start.mjs", projectRoot), new URL("start.mjs", publishRoot)),
  cp(new URL("package.json", projectRoot), new URL("package.json", publishRoot)),
  cp(
    new URL("package-lock.json", projectRoot),
    new URL("package-lock.json", publishRoot),
  ),
  cp(new URL("data/", projectRoot), new URL("data/", publishRoot), {
    recursive: true,
  }),
  cp(new URL("shared/", projectRoot), new URL("shared/", publishRoot), {
    recursive: true,
  }),
]);


try {
  await access(new URL("server/", projectRoot));
  await cp(new URL("server/", projectRoot), new URL("server/", publishRoot), {
    recursive: true,
  });
} catch (error) {
  if (error?.code !== "ENOENT") {
    throw error;
  }
}


const packageJson = JSON.parse(
  await readFile(new URL("package.json", publishRoot), "utf8"),
);
if (packageJson.type !== "module") {
  throw new Error('Dynamic publish package must use "type": "module"');
}

