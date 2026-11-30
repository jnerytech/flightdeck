/**
 * The app's own update, public entry in the app (#1589, #1596): the check, the download in the
 * background, the install and the one on quit. Another domain imports from here, never a file inside.
 */

export { RELEASES_PAGE, type ReleaseNotesResult, releaseNotes } from "./release-notes.ts";
export {
  AppUpdateSlice,
  type AppUpdateState,
  initialAppUpdateState,
} from "./store.ts";
export { wireAppUpdates } from "./wire.ts";
