import { describe, expect, it } from 'vitest';
import { nearestFirst } from './sitePaths';

// Where a page without its own top bar takes one from: the pages of its own part of the site first.
const pages = ['https://whop.com/', 'https://whop.com/careers/', 'https://whop.com/network/pricing/', 'https://whop.com/blog/'];
const order = (url: string) => nearestFirst(url, pages, (p) => p);

describe('the pages a page takes its top bar from', () => {
  it('puts the same part of the site first (Whop Network → its Pricing)', () => {
    expect(order('https://whop.com/network/')[0]).toBe('https://whop.com/network/pricing/');
  });
  it('keeps page order when no page shares more of the address, so Home comes first', () => {
    expect(order('https://whop.com/about/')).toEqual(pages);
    // A locale folder is shared by every page (Stripe's /in/…): still Home first.
    expect(nearestFirst('https://stripe.com/in/pricing', ['https://stripe.com/in', 'https://stripe.com/in/about'], (p) => p)[0]).toBe('https://stripe.com/in');
  });
});
