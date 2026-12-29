(async () => {
  const properties = {
    title: "Search Taskly policies",
    description: "Search currently effective Taskly policy documents.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", maxLength: 200, description: "Words to search for" } },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
  };
  const name = "search_taskly_policies";
  async function execute({ query }) {
    if (typeof query !== "string" || query.length > 200) throw new Error("Invalid search query");
    const params = new URLSearchParams({ q: query });
    const response = await fetch(`/.well-known/search?${params}`, { credentials: "omit" });
    if (!response.ok) throw new Error("Taskly policy search failed");
    return { content: [{ type: "text", text: await response.text() }] };
  }
  if (typeof window.toolManager?.registerTool === "function") {
    await window.toolManager.registerTool({ name, naturalLanguageProperties: properties, execute });
  } else {
    const modelContext = document.modelContext ?? navigator.modelContext;
    await modelContext?.registerTool({ name, ...properties, execute });
  }
})().catch((error) => console.warn("Taskly policy tool could not be registered", error));
