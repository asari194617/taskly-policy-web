import { createMcpHandler, fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/server/validators/cf-worker";
import { currentPolicies } from "./discovery.mjs";

const origin = "https://policies.taskly.iy0306.com";
const implementation = { name: "com.iy0306.taskly/policies", version: "1.0.0" };
const readOnly = { readOnlyHint: true };
const inputSchema = fromJsonSchema(
  {
    type: "object",
    properties: { slug: { type: "string", pattern: "^[a-z][a-z0-9-]*$", maxLength: 64 } },
    required: ["slug"],
    additionalProperties: false,
  },
  new CfWorkerJsonSchemaValidator(),
);
const text = (value) => ({ content: [{ type: "text", text: value }] });

function policyServer(bucket) {
  async function catalog() {
    const object = await bucket.get("data/catalog.json");
    if (!object) throw Error("Policy catalog unavailable");
    return object.json();
  }

  const server = new McpServer(implementation);
  server.registerTool(
    "list_current_policies",
    {
      description: "List currently effective public Taskly policies and their revisions.",
      annotations: readOnly,
    },
    async () =>
      text(
        currentPolicies(await catalog())
          .map(
            ({ slug, title, version }) => `- [${title}](${origin}/${slug}/${version}.md) (${slug})`,
          )
          .join("\n"),
      ),
  );
  server.registerTool(
    "read_current_policy",
    {
      description: "Return the exact published Markdown of a currently effective Taskly policy.",
      inputSchema,
      annotations: readOnly,
    },
    async ({ slug }) => {
      const { current } = await catalog();
      if (!Object.hasOwn(current, slug)) return { ...text("Policy not found"), isError: true };
      const policy = await bucket.get(`${slug}/${current[slug]}.md`);
      if (!policy) return { ...text("Published revision unavailable"), isError: true };
      return text(`Source: ${origin}/${slug}/${current[slug]}.md\n\n${await policy.text()}`);
    },
  );
  return server;
}

export function policyMcp(request, bucket) {
  const requestOrigin = request.headers.get("Origin");
  if (requestOrigin && requestOrigin !== origin) return new Response(null, { status: 403 });
  return createMcpHandler(() => policyServer(bucket), { maxRequestBodySize: 8192 }).fetch(request);
}
