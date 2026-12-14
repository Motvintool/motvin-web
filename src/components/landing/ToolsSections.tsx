'use client';

import Link from 'next/link';
import { ClientGrid } from '@/components/mcp/ClientGrid';
import { PluginBento } from '@/components/plugins/PluginsLanding';
import { FEATURED_CLIENT_IDS, getClient, type McpClient } from '@/lib/mcp/clients';

/**
 * Motvin where you work, on the landing page: the Figma plugins first (where most designers spend their day), then
 * the AI tools that connect over MCP. Both are the same bentos as /plugins' "Get the plugins" and /mcp's "Connect
 * your tool" (plugins.css, mcp.css), so a new plugin or tool shows up here too, each with a link to its full page.
 */

const featured = FEATURED_CLIENT_IDS.map(getClient).filter((client): client is McpClient => Boolean(client));

export function ToolsSections() {
  return (
    <div className="lpi-tools">
      <PluginBento shuffle action={<Link href="/plugins" className="lpi-tools-link">See the plugins</Link>} />

      <section className="mcpp-setup lpi-tools-mcp" aria-labelledby="lpi-mcp-title">
        <div className="lpi-heading">
          <h2 className="lpi-title" id="lpi-mcp-title">Motvin in your AI tool</h2>
          <p className="lpi-lead">Connect Claude, ChatGPT, Cursor and more, then ask for real screens. Pick your tool for a step-by-step guide.</p>
          <Link href="/mcp" className="lpi-tools-link">About Motvin MCP</Link>
        </div>
        <ClientGrid clients={featured} bento shuffle />
      </section>
    </div>
  );
}
