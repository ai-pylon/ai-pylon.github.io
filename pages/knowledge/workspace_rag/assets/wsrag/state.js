export const APP = "knowledge/workspace_rag";
export const WR = "platform/work_runner";
export const CODE_EXT = /\.(py|pyi|c|h|cc|cpp|cxx|hpp|hh|java|kt|scala|go|rs|rb|php|cs|js|jsx|ts|tsx|erl|hrl|ex|exs|swift|dart)$/i;

export const S = {            // page state (also what the assistant sees as context)
    ws: "", status: null, linked: [], prebuilt: [], scope: {},   // scope: {"code:ebb": true}
    // Inter-workspace scope: all = every registered workspace [{name, vectors}];
    // linkedWs = the ones this workspace LINKS (ws://<name> entries — searched
    // by default on every ask, here and in the Workspace app); wsScope = the
    // ones ticked right now ({name: true}).
    all: [], linkedWs: [], wsScope: {},
    busy: false, lastQuery: "",
    // #13: the mkdoc cross-reference leg. mkdocTargets = the SFN/RAN ids the last
    // retrieval expanded via the cross-reference provider (retrieval.mkdoc_targets); when any
    // exist the scope row shows an `mkdoc:<n>` chip whose checkbox toggles the
    // leg off (mkdocOff → the next ask/search passes mkdoc:false).
    mkdocTargets: [], mkdocOff: false,
  };
export const page = {app:null};
export const els = {};   // wsName = the "Managing" label (set by view.mount)

