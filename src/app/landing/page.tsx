import { ButtonEffects } from '@/components/landing/ButtonEffects';
import { ConsentBanners } from '@/components/landing/ConsentBanners';
import { Faq } from '@/components/landing/Faq';
import { Footer } from '@/components/landing/Footer';
import { Hero } from '@/components/landing/Hero';
import { ClosingCta } from '@/components/landing/inspirations/ClosingCta';
import { InspirationsSections } from '@/components/landing/inspirations/InspirationsSections';
import { LandingAnimations } from '@/components/landing/LandingAnimations';
import { Navbar } from '@/components/landing/Navbar';
import { JsonLd } from '@/components/shared/JsonLd';
import { SITE_JSON_LD } from '@/lib/config/share';
import { INSPIRATIONS_ROUTES } from '@/lib/inspirations/routes';
import { ToolsSections } from '@/components/landing/ToolsSections';
import '@/styles/landing.css';
import '@/styles/landing-inspirations.css';
import '@/styles/mobile-menu.css';
// The MCP and plugins sections (ToolsSections) reuse /mcp's and /plugins' bentos.
import '@/styles/mcp.css';
import '@/styles/plugins.css';

/**
 * Landing page — port of motvin-ui/index.html.
 *
 * Sections run in the order someone takes Motvin up: the hook, the library
 * itself (InspirationsSections), with using it where you work (Figma plugins,
 * AI tools over MCP) right after its Buddy chat, then the FAQ and the
 * closing call. The GSAP work and the button effects mount last
 * because they bind to elements across every section.
 *
 * Reachable at `/` (via `src/app/page.tsx` re-export) and `/landing`
 * canonicalises to `/` through the redirect in `next.config.ts`.
 */
export default function HomePage() {
  return (
    <div className="landing-root">
      <JsonLd data={SITE_JSON_LD} />
      <Navbar />
      {/* The white "sheet" scrolls up off the footer, which waits underneath. */}
      <div className="landing-sheet">
        <main id="main-content">
          <Hero />
          {/* The Figma plugins and MCP come right after Buddy, inside the library's sections. */}
          <InspirationsSections afterBuddy={<ToolsSections />} />
          <Faq />
          {/* Last, right above the footer, the way the page signs off. */}
          <ClosingCta primary={{ label: 'Go to Library', href: INSPIRATIONS_ROUTES.explore }} />
        </main>
      </div>
      <Footer />
      <ConsentBanners />
      <LandingAnimations />
      <ButtonEffects />
    </div>
  );
}
