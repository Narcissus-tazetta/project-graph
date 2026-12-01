const DISPATCH_URL =
  "https://api.github.com/repos/Narcissus-tazetta/project-graph/actions/workflows/update.yml/dispatches";

export default {
  async scheduled(controller, env) {
    const res = await fetch(DISPATCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "project-graph-trigger",
      },
      body: JSON.stringify({ ref: "main" }),
    });
    if (!res.ok) {
      // 失敗を Workers Logs の実行結果に残すため、握りつぶさず投げる
      throw new Error(`workflow dispatch failed: ${res.status} ${await res.text()}`);
    }
    console.log(JSON.stringify({ event: "dispatched", cron: controller.cron }));
  },
} satisfies ExportedHandler<Env>;
