// appui-global-guard: ready-loaded -- bootstrap.js imports this after AppUIReady.
import { init } from "./writing/mount.js";
import { editSelection } from "./writing/selection.js";
import { addReviewComment, pushReviewQueue } from "./writing/review.js";
import { manageIntent } from "./writing/intent.js";
import { getEditHistory } from "./writing/history.js";
window.DocEditorWriting = {init, editSelection, addReviewComment, pushReviewQueue, manageIntent, getEditHistory};
