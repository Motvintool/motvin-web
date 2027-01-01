/** Taking an account's Studio files off this computer (when signing out on a shared one). What's in Drive stays. */
import { forgetPlaces } from './driveFiles';
import { dropPictures } from './drawnPictures';
import { forgetDrive } from './driveSync';
import { deleteAllLocal, forgetSynced, localRows } from './files';
import { forgetShown } from './shown';
import { addedFonts, changeFonts, setFontOwner } from './text';
import { dropVersions } from './versions';

export async function removeFromComputer(owner: string): Promise<void> {
  // (Not while another tab is syncing: it would put files back.)
  if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('mvs-drive-sync', () => remove(owner));
  else await remove(owner);
}

async function remove(owner: string) {
  // (Drive first: nothing removed here may look like it was deleted there too.)
  forgetDrive();
  forgetPlaces(owner);
  const { files } = await localRows(owner);
  await deleteAllLocal(owner);
  await dropVersions(files.map((f) => f.id));
  await dropPictures(files.map((f) => f.id)).catch(() => {});
  setFontOwner(owner);
  const fonts = await addedFonts();
  await changeFonts(
    [],
    fonts.map((f) => f.id),
  );
  forgetSynced(owner);
  forgetShown();
}
