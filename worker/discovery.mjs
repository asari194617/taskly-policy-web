const catalogPath = "/data/catalog.json";
const searchPath = "/.well-known/search";
const conditions = "Search the titles and descriptions of currently effective Taskly policies.";
export const discoveryLink =
  '</.well-known/api-catalog>; rel="api-catalog", </.well-known/ai-catalog.json>; rel="ai-catalog", </data/catalog.json>; rel="service-desc"';

export function wantsMarkdown(request) {
  return (request.headers.get("Accept") ?? "").split(",").some((range) => {
    const [type, ...parameters] = range.toLowerCase().split(";");
    const quality = parameters.find((parameter) => parameter.trim().startsWith("q="));
    return (
      type.trim() === "text/markdown" &&
      (quality === undefined || Number(quality.trim().slice(2)) > 0)
    );
  });
}

export function currentPolicies(catalog) {
  return Object.entries(catalog.current).map(([slug, version]) => ({
    slug,
    version,
    title: catalog.documents[slug].title,
    description: catalog.documents[slug].description ?? "",
  }));
}

function result(request, text, type, headers, extras = {}) {
  return new Response(request.method === "HEAD" ? null : text, {
    headers: { ...headers, "Content-Type": type, "Cache-Control": "no-store", ...extras },
  });
}

export async function discovery(request, url, env, headers) {
  const origin = url.origin;
  const catalogURL = new URL(catalogPath, origin).href;
  const path = url.pathname;
  const open = { "Access-Control-Allow-Origin": "*" };
  if (path === "/.well-known/agent-card.json") {
    return Response.redirect("https://taskly.iy0306.com/.well-known/agent-card.json", 307);
  }
  if (path === "/mcp/server-card" || path === "/.well-known/mcp/server-card.json") {
    const card = {
      $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
      name: "com.iy0306.taskly/policies",
      title: "Taskly Policies",
      version: "1.0.0",
      description: "Read the current published Taskly terms and policies.",
      remotes: [{ type: "streamable-http", url: `${origin}/mcp` }],
    };
    return result(request, JSON.stringify(card), "application/mcp-server-card+json", headers, open);
  }
  if (path === "/.well-known/api-catalog") {
    const linkset = [
      {
        anchor: catalogURL,
        "service-doc": [{ href: `${origin}/`, type: "text/html" }],
        "service-desc": [{ href: catalogURL, type: "application/json" }],
      },
    ];
    return result(request, JSON.stringify({ linkset }), "application/linkset+json", headers, open);
  }
  if (path === "/.well-known/ai-catalog.json" || path === "/.well-known/ard.json") {
    const entries = [
      {
        identifier: "urn:air:policies.taskly.iy0306.com:policy-catalog",
        type: "application/json",
        url: catalogURL,
        displayName: "Taskly policy catalog",
        description: "Effective versions and revision history of the public Taskly policies.",
        representativeQueries: [
          "Find the current Taskly terms",
          "When did the privacy policy change?",
        ],
      },
      {
        identifier: "urn:air:policies.taskly.iy0306.com:policy-mcp",
        type: "application/mcp-server-card+json",
        url: `${origin}/mcp/server-card`,
        displayName: "Taskly Policies MCP",
        representativeQueries: [
          "Read the current Taskly privacy policy",
          "List the current Taskly policies",
        ],
      },
    ];
    return result(
      request,
      JSON.stringify({ specVersion: "1.0", entries }),
      "application/ai-catalog+json",
      headers,
      open,
    );
  }
  if (path !== searchPath && path !== "/sitemap.xml" && (path !== "/" || !wantsMarkdown(request)))
    return;

  const object = await env.POLICY_ASSETS.get("data/catalog.json");
  if (!object) return new Response("Service Unavailable", { status: 503, headers });
  const policies = currentPolicies(await object.json());
  if (path === "/sitemap.xml") {
    const paths = ["/", "/account-data/", "/versions/", ...policies.map(({ slug }) => `/${slug}/`)];
    const xml = paths.map((entry) => `<url><loc>${new URL(entry, origin)}</loc></url>`).join("\n");
    return result(
      request,
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xml}\n</urlset>\n`,
      "application/xml",
      headers,
    );
  }
  const listing = ({ slug, title, version }) =>
    `- [${title}](${origin}/${slug}/) ([Markdown](${origin}/${slug}/${version}.md))`;
  if (path === searchPath) {
    const query = (url.searchParams.get("q") ?? "").normalize("NFKC").trim().toLowerCase();
    if (query.length > 200) return new Response(null, { status: 400, headers });
    const words = query.split(/\s+/);
    const matches = policies.filter(({ slug, title, description }) => {
      const text = `${slug} ${title} ${description}`.normalize("NFKC").toLowerCase();
      return words.every((word) => text.includes(word));
    });
    return result(
      request,
      [
        "# Search results",
        "",
        ...(matches.length ? matches.map(listing) : ["該当する文書はありません。"]),
        "",
      ].join("\n"),
      "text/markdown; charset=utf-8",
      headers,
      { "Accept-Query": "q" },
    );
  }
  const body = [
    "---",
    "agent:",
    `  endpoint: "${origin}${searchPath}?q={query}"`,
    "  method: GET",
    `  instructions: "${conditions}"`,
    `  documentation: "${origin}/"`,
    "---",
    "",
    "# Taskly の規約とポリシー",
    "",
    ...policies.map(listing),
    "",
    `- [退会後のデータ取扱い](${origin}/account-data/)`,
    "",
  ].join("\n");
  return result(request, body, "text/markdown; charset=utf-8", headers, {
    Vary: "Accept",
    Link: discoveryLink,
  });
}
