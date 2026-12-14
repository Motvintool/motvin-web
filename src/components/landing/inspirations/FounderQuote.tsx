import Link from 'next/link';
import { optimizedImage } from '@/lib/inspirations/optimizedImage';

/** The founder's photo, as on the About page (its "Meet the founder" card). */
const PHOTO = optimizedImage('/ASSET/Images/avatar.webp', 112);

/**
 * A word from the founder, set like a testimonial at the foot of "From blank canvas" (FeatureStack), part of that
 * section: everything centred, the quote with its marks inline, and under it who said it (photo, then
 * name and role), which opens the About page. The words are the About page's own.
 */
export function FounderQuote() {
  return (
    <div className="lpi-quote">
      <figure className="lpi-quote-inner">
        <blockquote className="lpi-quote-text">
          &ldquo;Look at how real products handle a moment, take a website apart into layers, and pick up the building
          blocks you need, so more of your time goes into the design itself.&rdquo;
        </blockquote>
        <figcaption className="lpi-quote-by">
          <Link href="/about" className="lpi-quote-person">
            <span className="lpi-quote-avatar">
              <img {...PHOTO} alt="" width={64} height={64} />
            </span>
            <span className="lpi-quote-who">
              <b>Surendar V</b>
              <span>Founder &amp; Product Designer</span>
            </span>
          </Link>
        </figcaption>
      </figure>
    </div>
  );
}
