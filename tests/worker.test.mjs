import { describe, expect, it, vi } from "vitest";
import deliveryWorker from "../worker/index.mjs";
import { cacheControl, contentType, objectKey, policyRoute } from "../worker/routing.mjs";

const catalog = {
  current: { terms: "v1" },
  documents: { terms: { title: "利用規約", versions: { v1: {} } } },
  releases: [
    { version: "vrelease1", policies: [{ slug: "terms", revision: "v1", changed: true }] },
  ],
};

function bucket(objects = {}) {
  return {
    get: vi.fn(async (key) => {
      if (!(key in objects)) return null;
      return {
        body: objects[key],
        text: async () => objects[key],
        json: async () => JSON.parse(objects[key]),
        httpEtag: '"etag"',
        writeHttpMetadata: (headers) => headers.set("Content-Language", "ja"),
      };
    }),
  };
}

const worker = {
  fetch(request, env) {
    const UI_ASSETS = {
      async fetch(assetRequest) {
        const key = new URL(assetRequest.url).pathname.slice(1);
        const object = await env.POLICY_ASSETS.get(key);
        if (!object) return new Response(null, { status: 404 });
        const headers = new Headers({ "Content-Type": contentType(key), ETag: object.httpEtag });
        object.writeHttpMetadata(headers);
        return new Response(assetRequest.method === "HEAD" ? null : object.body, { headers });
      },
    };
    return deliveryWorker.fetch(request, { UI_ASSETS, ...env });
  },
};

describe("R2 routing", () => {
  it("maps HTML routes and Markdown objects", () => {
    expect(objectKey("/")).toBe("index.html");
    expect(objectKey("/terms/")).toBe("terms/index.html");
    expect(objectKey("/terms")).toBe("terms/index.html");
    expect(objectKey("/terms/2026-09-22.1/")).toBe("terms/2026-09-22.1/index.html");
    expect(objectKey("/terms/2026-09-22.1.md")).toBe("terms/2026-09-22.1.md");
    expect(objectKey("/../secret")).toBeNull();
    expect(objectKey("/a/%2e%2e/b")).toBeNull();
    expect(objectKey("/日本語")).toBeNull();
  });

  it("assigns safe content types and cache lifetimes", () => {
    expect(contentType("x.html")).toContain("text/html");
    expect(contentType("x.md")).toContain("text/markdown");
    expect(contentType("x.txt")).toContain("text/plain");
    expect(contentType("x.css")).toContain("text/css");
    expect(contentType("x.js")).toContain("text/javascript");
    expect(contentType("x.json")).toContain("application/json");
    expect(contentType("x.svg")).toBe("image/svg+xml");
    expect(contentType("x.woff2")).toBe("font/woff2");
    expect(contentType("x.unknown")).toBe("application/octet-stream");
    expect(cacheControl("_next/static/x.js")).toContain("immutable");
    expect(cacheControl("terms/2026-09-22.1.md")).toContain("immutable");
    expect(cacheControl("viewer/index.html")).toContain("max-age=300");
    expect(cacheControl("terms/index.html")).toContain("max-age=300");
    expect(policyRoute("/terms/v1/", catalog).key).toBe("viewer/index.html");
    expect(policyRoute("/terms/v1.md", catalog).key).toBe("terms/v1.md");
    expect(policyRoute("/terms.md", catalog).key).toBe("terms/v1.md");
    expect(policyRoute("/terms/history/", catalog).key).toBe("viewer/index.html");
    expect(policyRoute("/versions/", catalog).key).toBe("versions/index.html");
    expect(policyRoute("/versions/vrelease1/", catalog).key).toBe("versions/index.html");
    expect(policyRoute("/versions/unknown/", catalog).missing).toBe(true);
    expect(policyRoute("/terms/unknown/", catalog).missing).toBe(true);
    expect(policyRoute("/unknown/", catalog).missing).toBe(true);
    expect(policyRoute("/terms/v1/history/", catalog).missing).toBe(true);
    const archived = {
      ...catalog,
      documents: { ...catalog.documents, notice: { title: "お知らせ", versions: { v1: {} } } },
    };
    expect(policyRoute("/notice/", archived).missing).toBe(true);
    expect(policyRoute("/notice/v1/", archived).key).toBe("viewer/index.html");
    expect(policyRoute("/notice/v1.md", archived).key).toBe("notice/v1.md");
  });
});

describe("R2 Worker responses", () => {
  it("serves the UI from Static Assets and never replaces live policy data with build data", async () => {
    const store = bucket({ "data/catalog.json": JSON.stringify(catalog), "terms/v1.md": "Live" });
    const UI_ASSETS = {
      fetch: vi.fn(async (request) => {
        const path = new URL(request.url).pathname;
        return new Response(path === "/viewer/index.html" ? "Static viewer" : null, {
          status: path === "/viewer/index.html" ? 200 : 404,
        });
      }),
    };
    const env = { POLICY_ASSETS: store, UI_ASSETS };
    const page = await deliveryWorker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/"),
      env,
    );
    expect(await page.text()).toBe("Static viewer");
    expect(store.get).not.toHaveBeenCalledWith("viewer/index.html");
    const data = await deliveryWorker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/v1.md"),
      env,
    );
    expect(await data.text()).toBe("Live");
    expect(UI_ASSETS.fetch).toHaveBeenCalledTimes(1);
  });

  it("serves HTML with noindex header and metadata", async () => {
    const store = bucket({ "index.html": "<h1>Home</h1>" });
    const response = await worker.fetch(new Request("https://policies.taskly.iy0306.com/"), {
      POLICY_ASSETS: store,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Content-Language")).toBe("ja");
    expect(await response.text()).toContain("Home");
  });

  it("serves the account data guide independently of the version catalog", async () => {
    const store = bucket({ "account-data/index.html": "<h1>退会後のデータ取扱い</h1>" });
    const env = { POLICY_ASSETS: store };
    for (const path of ["/account-data", "/account-data/"]) {
      const response = await worker.fetch(
        new Request(`https://policies.taskly.iy0306.com${path}`),
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(await response.text()).toContain("退会後のデータ取扱い");
    }
    expect(store.get).not.toHaveBeenCalledWith("data/catalog.json");
    const version = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/account-data/?v=v1"),
      env,
    );
    expect(version.status).toBe(400);
  });

  it("supports HEAD, real 404 and disallows writes", async () => {
    const store = bucket({
      "404.html": "missing",
      "viewer/index.html": "terms",
      "data/catalog.json": JSON.stringify(catalog),
    });
    const head = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/", { method: "HEAD" }),
      { POLICY_ASSETS: store },
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const missing = await worker.fetch(new Request("https://policies.taskly.iy0306.com/missing"), {
      POLICY_ASSETS: store,
    });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("missing");
    const denied = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/", { method: "POST" }),
      { POLICY_ASSETS: store },
    );
    expect(denied.status).toBe(405);
    expect(denied.headers.get("Allow")).toBe("GET, HEAD");
  });

  it("fails closed on bad paths and storage errors", async () => {
    const store = bucket();
    const bad = await worker.fetch(new Request("https://policies.taskly.iy0306.com/%20"), {
      POLICY_ASSETS: store,
    });
    expect(bad.status).toBe(400);
    const broken = await worker.fetch(new Request("https://policies.taskly.iy0306.com/"), {
      POLICY_ASSETS: {
        get: async () => {
          throw new Error("offline");
        },
      },
    });
    expect(broken.status).toBe(503);
  });

  it("accepts a newly published version without changing Worker code", async () => {
    const updated = {
      current: { terms: "v2" },
      documents: { terms: { title: "利用規約", versions: { v1: {}, v2: {} } } },
    };
    const store = bucket({
      "data/catalog.json": JSON.stringify(updated),
      "viewer/index.html": "viewer",
      "terms/v2.md": "# New terms",
    });
    const html = await worker.fetch(new Request("https://policies.taskly.iy0306.com/terms/v2/"), {
      POLICY_ASSETS: store,
    });
    expect(html.status).toBe(200);
    expect(await html.text()).toBe("viewer");
    const markdown = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms.md"),
      {
        POLICY_ASSETS: store,
      },
    );
    expect(markdown.status).toBe(200);
    expect(await markdown.text()).toBe("# New terms");
    expect(markdown.headers.get("Cache-Control")).toBe("no-store");
  });

  it("accepts v query URLs and rejects ambiguous or unknown versions", async () => {
    const store = bucket({
      "data/catalog.json": JSON.stringify(catalog),
      "404.html": "missing",
    });
    const env = { POLICY_ASSETS: store };
    const query = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/?v=v1"),
      env,
    );
    expect(query.status).toBe(308);
    expect(query.headers.get("Location")).toBe("/terms/v1/");
    expect(query.headers.get("X-Robots-Tag")).toBe("noindex");
    const releaseQuery = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/?v=vrelease1"),
      env,
    );
    expect(releaseQuery.status).toBe(308);
    expect(releaseQuery.headers.get("Location")).toBe("/terms/v1/");
    const indexQuery = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/?v=vrelease1"),
      env,
    );
    expect(indexQuery.status).toBe(308);
    expect(indexQuery.headers.get("Location")).toBe("/versions/vrelease1/");
    const unknown = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/?v=v2"),
      env,
    );
    expect(unknown.status).toBe(404);
    for (const path of ["/terms/?v=", "/terms/?v=v1&v=v2", "/terms/v1/?v=v1"]) {
      const invalid = await worker.fetch(
        new Request(`https://policies.taskly.iy0306.com${path}`),
        env,
      );
      expect(invalid.status).toBe(400);
    }
    const unknownRelease = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/?v=v1"),
      env,
    );
    expect(unknownRelease.status).toBe(404);
  });

  it("serves the live catalog, dynamically generated AI index, and diff routes", async () => {
    const updated = {
      current: { terms: "v2", notice: "v1" },
      documents: {
        terms: {
          title: "利用規約",
          versions: { v1: { effectiveDate: "2026-01-01" }, v2: { effectiveDate: "2026-02-01" } },
        },
        notice: { title: "新しい方針", versions: { v1: {} } },
      },
    };
    const store = bucket({
      "data/catalog.json": JSON.stringify(updated),
      "viewer/index.html": "viewer",
      "404.html": "missing",
    });
    const env = { POLICY_ASSETS: store };
    const catalogResponse = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/data/catalog.json"),
      env,
    );
    expect(catalogResponse.headers.get("Cache-Control")).toBe("no-store");
    expect((await catalogResponse.json()).current.notice).toBe("v1");
    const llms = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/llms.txt"),
      env,
    );
    expect(await llms.text()).toContain("/notice/v1.md");
    expect(llms.headers.get("Cache-Control")).toBe("no-store");
    const newDocument = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/notice/"),
      env,
    );
    expect(newDocument.status).toBe(200);
    const diff = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/history/v2/"),
      env,
    );
    expect(diff.status).toBe(200);
    const noDiff = await worker.fetch(
      new Request("https://policies.taskly.iy0306.com/terms/history/v1/"),
      env,
    );
    expect(noDiff.status).toBe(404);
  });
});

describe("agent discovery", () => {
  const origin = "https://policies.taskly.iy0306.com";
  const store = bucket({
    "data/catalog.json": JSON.stringify(catalog),
    "index.html": "<h1>Taskly policies</h1>",
    "viewer/index.html": "<h1>Policy viewer</h1>",
    "terms/v1.md": "# 利用規約",
  });
  const read = (path, options) =>
    worker.fetch(new Request(origin + path, options), { POLICY_ASSETS: store });

  it("advertises both public catalogs and the current revision in the sitemap", async () => {
    const html = await read("/");
    expect(html.headers.get("Link")).toContain('rel="api-catalog"');
    expect(html.headers.get("Vary")).toContain("Accept");
    const api = await read("/.well-known/api-catalog");
    expect(api.headers.get("Content-Type")).toBe("application/linkset+json");
    expect((await api.json()).linkset[0].anchor).toBe(`${origin}/data/catalog.json`);
    const ard = await read("/.well-known/ai-catalog.json");
    expect(ard.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await ard.json()).entries[0].url).toBe(`${origin}/data/catalog.json`);
    expect(await (await read("/sitemap.xml")).text()).toContain(`${origin}/terms/`);
  });

  it("negotiates Markdown without replacing HTML requests or history listings", async () => {
    const options = { headers: { Accept: "text/markdown" } };
    const home = await read("/", options);
    expect(await home.text()).toContain(`${origin}/terms/v1.md`);
    expect(home.headers.get("X-Robots-Tag")).toContain("noindex");
    const current = await read("/terms/", options);
    expect(await current.text()).toBe("# 利用規約");
    expect(current.headers.get("Vary")).toContain("Accept");
    expect(await (await read("/terms/v1/", options)).text()).toBe("# 利用規約");
    expect(await (await read("/terms/history/", options)).text()).toBe("<h1>Policy viewer</h1>");
    expect(await (await read("/terms/", { headers: { Accept: "text/markdown;q=0" } })).text()).toBe(
      "<h1>Policy viewer</h1>",
    );
  });

  it("searches current policy titles and responds to HEAD without a body", async () => {
    const matches = await read("/.well-known/search?q=terms");
    expect(matches.headers.get("Accept-Query")).toBe("q");
    expect(await matches.text()).toContain("利用規約");
    expect(await (await read("/.well-known/search?q=unknown")).text()).toContain(
      "該当する文書はありません",
    );
    expect((await read(`/.well-known/search?q=${"x".repeat(201)}`)).status).toBe(400);
    expect(await (await read("/sitemap.xml", { method: "HEAD" })).text()).toBe("");
  });
});

describe("read-only policy MCP", () => {
  const origin = "https://policies.taskly.iy0306.com";
  const POLICY_ASSETS = bucket({
    "data/catalog.json": JSON.stringify(catalog),
    "terms/v1.md": "# 利用規約\n\nCurrent text.",
  });
  function request(method, params, requestOrigin) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    };
    if (requestOrigin) headers.Origin = requestOrigin;
    return worker.fetch(
      new Request(`${origin}/mcp`, {
        method: "POST",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
      { POLICY_ASSETS },
    );
  }
  async function result(response) {
    expect(response.status).toBe(200);
    const body = await response.text();
    return JSON.parse(body.match(/^data: (.*)$/m)?.[1] ?? body).result;
  }

  it("serves the MCP card and reads only currently published revisions", async () => {
    const card = await worker.fetch(new Request(`${origin}/mcp/server-card`), { POLICY_ASSETS });
    expect((await card.json()).remotes[0].url).toBe(`${origin}/mcp`);
    const listing = await result(await request("tools/list"));
    expect(listing.tools.map(({ name }) => name)).toEqual([
      "list_current_policies",
      "read_current_policy",
    ]);
    const tools = await result(await request("tools/call", { name: "list_current_policies" }));
    expect(tools.content[0].text).toContain("/terms/v1.md");
    const document = await result(
      await request("tools/call", { name: "read_current_policy", arguments: { slug: "terms" } }),
    );
    expect(document.content[0].text).toContain("# 利用規約\n\nCurrent text.");
    const missing = await result(
      await request("tools/call", { name: "read_current_policy", arguments: { slug: "other" } }),
    );
    expect(missing.isError).toBe(true);
  });

  it("rejects a browser request from an unrelated origin", async () => {
    const response = await request("tools/list", {}, "https://example.net");
    expect(response.status).toBe(403);
  });
});
