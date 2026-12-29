/** Notes on components (see symbols.ts and variants.ts), in a file of their own so both can read them. */

/** On a main component: the set it's a variant in, that set's name, and its values ("Size=Small;State=On"). */
export const SET_ATTR = 'data-mvs-set';
export const SET_NAME = 'data-mvs-set-name';
export const VARIANT_ATTR = 'data-mvs-variant';
/** On a main component: what it's for, in words (every variant of a set has the set's). */
export const DESC_ATTR = 'data-mvs-desc';
/** On an instance: the instances inside it that were swapped ("0:key;2:key", by their order). */
export const SWAPS_ATTR = 'data-mvs-swaps';
/** On a layer of a main component: the property (by name) that shows or hides it, gives its words, or swaps it. */
export const PROP_ATTR = { show: 'data-mvs-prop-show', text: 'data-mvs-prop-text', swap: 'data-mvs-prop-swap' } as const;
export type PropKind = keyof typeof PROP_ATTR;
/** On a main component in a set: the set's own box ("x y w h"), like Figma's: it stays put as variants come and go. */
export const SET_BOX = 'data-mvs-set-box';
/** On a main component: where to read more about it (a web link). */
export const LINK_ATTR = 'data-mvs-link';
/** On a main component in a set: the set's own look ("fill=#fff;stroke=#000"), and the order of its values. */
export const SET_LOOK = 'data-mvs-set-look';
export const VALUES_ATTR = 'data-mvs-values';
/** On a main component: how far it was turned along with its set, in degrees. Its instances don't turn with it, like Figma's. */
export const TURN_ATTR = 'data-mvs-turned';
/** Everything a component only has while it's in a set. */
export const SET_NOTES = [SET_ATTR, SET_NAME, VARIANT_ATTR, SET_BOX, SET_LOOK, VALUES_ATTR] as const;
/** On a layer that follows a swap property, or a slot: the components offered first (their keys, with commas). */
export const PREFER_ATTR = 'data-mvs-prefer';
/** On an instance inside a main: "off" keeps its properties out of the outer instance's panel. */
export const EXPOSE_ATTR = 'data-mvs-expose';
/** On a main component: the order of its layers' properties ("show:Dot;text:Label"). */
export const ORDER_ATTR = 'data-mvs-prop-order';
/** On a group in a main: a slot (its name), an area each instance can fill with its own layers. In an instance `own`: it did. */
export const SLOT_ATTR = 'data-mvs-slot';
export const SLOT_OWN = 'data-mvs-slot-own';
