import { flattened } from './flatten';
import { masksAsLayers } from './masks';

/** A saved drawing as the editor reads it: shapes at their real place and size, clips and masks as mask groups. */
export const opened = (source: string) => masksAsLayers(flattened(source));
