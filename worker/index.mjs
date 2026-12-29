import { discovery, discoveryLink, wantsMarkdown } from "./discovery.mjs";
import { policyMcp } from "./mcp.mjs";
import { cacheControl, contentType, objectKey, policyRoute } from "./routing.mjs";

const sharedHeaders = {
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
};

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/mcp") return policyMcp(request, env.POLICY_ASSETS);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { ...sharedHeaders, Allow: "GET, HEAD" },
      });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const requestedVersions = url.searchParams.getAll("v");
    const isAccountDataPage = path === "/account-data" || path === "/account-data/";
    if (
      requestedVersions.length &&
      (isAccountDataPage || (path !== "/" && !/^\/[a-z][a-z0-9-]*\/?$/.test(path)))
    ) {
      return new Response("Invalid version URL", { status: 400, headers: sharedHeaders });
    }
    const requestedKey = objectKey(path);
    if (requestedKey === null)
      return new Response("Bad Request", { status: 400, headers: sharedHeaders });

    try {
      if (!requestedVersions.length) {
        const publicResponse = await discovery(request, url, env, sharedHeaders);
        if (publicResponse) return publicResponse;
      }
      let key = requestedKey;
      let currentAlias = false;
      // The account data guide is a standalone HTML page outside the versioned catalog.
      const versionedPath =
        ((path === "/" && requestedVersions.length > 0) ||
          /^\/[a-z][a-z0-9-]*(?:$|\/|\.md$)/.test(path)) &&
        !/^\/(data|viewer|_next)(?:\/|$)/.test(path);
      if (!isAccountDataPage && (versionedPath || path === "/llms.txt")) {
        const catalogObject = await env.POLICY_ASSETS.get("data/catalog.json");
        if (!catalogObject)
          return new Response("Service Unavailable", { status: 503, headers: sharedHeaders });
        const catalog = await catalogObject.json();
        if (requestedVersions.length) {
          if (requestedVersions.length !== 1) {
            return new Response("Invalid version URL", { status: 400, headers: sharedHeaders });
          }
          const version = requestedVersions[0];
          if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(version)) {
            return new Response("Invalid version", { status: 400, headers: sharedHeaders });
          }
          const release = catalog.releases?.find((entry) => entry.version === version);
          const slug = path.split("/").filter(Boolean)[0];
          if (!slug) {
            if (!release) return notFound(request, env);
            return redirect(`/versions/${version}/`);
          }
          const edition =
            release?.policies.find((entry) => entry.slug === slug)?.revision ?? version;
          if (!Object.hasOwn(catalog.documents?.[slug]?.versions ?? {}, edition)) {
            return notFound(request, env);
          }
          return redirect(`/${slug}/${edition}/`);
        }
        if (path === "/llms.txt") {
          const base = new URL(request.url).origin;
          const lines = [
            "# Taskly policies",
            "",
            "Official Japanese policy documents, available as HTML and Markdown.",
            "",
          ];
          for (const [slug, version] of Object.entries(catalog.current)) {
            const document = catalog.documents[slug];
            lines.push(
              `- [${document.title}](${base}/${slug}/): [Markdown](${base}/${slug}/${version}.md)`,
            );
          }
          return new Response(request.method === "HEAD" ? null : `${lines.join("\n")}\n`, {
            headers: {
              ...sharedHeaders,
              "Content-Type": "text/plain; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }
        const route = policyRoute(path, catalog);
        if (route?.missing) return notFound(request, env);
        if (route?.key) {
          key = route.key;
          currentAlias = Boolean(route.currentAlias);
          const [slug, revision, historyRevision] = path.split("/").filter(Boolean);
          const edition =
            revision === "history" ? historyRevision : (revision ?? catalog.current?.[slug]);
          if (key === "viewer/index.html" && edition && wantsMarkdown(request)) {
            key = `${slug}/${edition}.md`;
            currentAlias = revision === undefined;
          }
        }
      }
      const isPolicyData =
        key.startsWith("data/") ||
        (key.endsWith(".md") && !key.startsWith(".well-known/agent-skills/"));
      if (!isPolicyData) {
        const response = await staticAsset(request, env, key);
        if (response.status !== 404) {
          if (path === "/") response.headers.set("Link", discoveryLink);
          if (path === "/" || key === "viewer/index.html")
            response.headers.append("Vary", "Accept");
          return response;
        }
        // Older open pages can still request immutable chunks from R2.
        if (!key.startsWith("_next/static/")) return notFound(request, env);
      }
      const asset = await env.POLICY_ASSETS.get(key);
      if (asset) {
        const headers = new Headers(sharedHeaders);
        asset.writeHttpMetadata(headers);
        headers.set("Content-Type", contentType(key));
        headers.set(
          "Cache-Control",
          currentAlias || key === "data/catalog.json" ? "no-store" : cacheControl(key),
        );
        if (key.endsWith(".md") && !path.endsWith(".md")) headers.append("Vary", "Accept");
        headers.set("ETag", asset.httpEtag);
        return new Response(request.method === "HEAD" ? null : asset.body, { headers });
      }
      return notFound(request, env);
    } catch (error) {
      console.error(JSON.stringify({ event: "policy_asset_failure", path, error: String(error) }));
      return new Response("Service Unavailable", { status: 503, headers: sharedHeaders });
    }
  },
};

function redirect(location) {
  return new Response(null, {
    status: 308,
    headers: { ...sharedHeaders, Location: location, "Cache-Control": "no-store" },
  });
}

async function staticAsset(request, env, key) {
  const url = new URL(`/${key}`, request.url);
  const response = await env.UI_ASSETS.fetch(new Request(url, request));
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(sharedHeaders)) headers.set(name, value);
  headers.set("Cache-Control", cacheControl(key));
  return new Response(response.body, { status: response.status, headers });
}

async function notFound(request, env) {
  const fallback = await staticAsset(request, env, "404.html");
  return new Response(
    fallback.status === 200 ? fallback.body : request.method === "HEAD" ? null : "Not Found",
    {
      status: 404,
      headers: { ...sharedHeaders, "Content-Type": "text/html; charset=utf-8" },
    },
  );
}
