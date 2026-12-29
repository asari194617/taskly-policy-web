---

name: taskly-policies
description: Find and cite the currently effective Taskly policies and their published revisions.
---

# Taskly policies

Start from the [public policy index](https://policies.taskly.iy0306.com/). For automated access, connect to the read-only Streamable HTTP MCP at https://policies.taskly.iy0306.com/mcp.

1. Call `list_current_policies` to identify the relevant document and its slug.
2. Call `read_current_policy` with that slug to retrieve its published Japanese Markdown and revision URL.
3. Cite the revision URL. Check the effective date and scope in the document before using it to describe a Taskly service.
