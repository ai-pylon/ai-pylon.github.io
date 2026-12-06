  // Resolve preview kind, renderer and layout preferences before mounting UI.
  function _resolvePreviewSelection({ name, state, _archivePreviewerFor, _applicablePreviewers, _applicableBinary, _urlParam, _previewerFor, readStoredLayout }) {
    var ext = (name.indexOf(".") >= 0 ? name.slice(name.lastIndexOf(".") + 1) : "").toLowerCase();
    var isOffice = /^(ppt[xmsb]?|doc[xm]?|xls[xmb]?|xlt[xm]|pot[xm]|pps[xm]|pdf|msg|rtf)$/.test(ext);
    var isImage = /^(png|jpe?g|gif|webp|svg|bmp)$/.test(ext);
    // AUDIO / VIDEO are binary MEDIA — never text. Without this they fell into
    // isText (below) and the open flow tried to /v1/vfs/read them as TEXT (the
    // "trying to load binary" hang/garble the user reported). They get a media
    // previewer (inline <audio>/<video> + a Transcribe action via the STT svc).
    var isMedia = /^(m4a|mp3|wav|ogg|flac|aac|opus|wma|mp4|m4v|mov|webm|mkv|avi)$/.test(ext);
    // ZIP-family archives: binary → a read-only TREE VIEW of the contents (no
    // editable source). Archive-ness + which previewer handles it are DERIVED
    // from the registry (the first archive:true previewer whose match claims the
    // name), so the archive extension list lives ONLY in that plugin's manifest.
    var _archivePrev = _archivePreviewerFor(name);
    // An OFFICE extension (xls*/doc*/ppt*/pdf) is OFFICE, not an archive — even
    // though the SheetJS/pdf.js previewers are archive:true (so they're offered
    // for binaries). Without this gate, _archivePreviewerFor("x.xlsm") returns
    // "xlsx" → isArchive wins → the file wrongly defaulted to the Spreadsheet
    // view instead of the sysdoc converter. Office precedence here fixes that.
    var isArchive = !isOffice && !isMedia && !!_archivePrev;
    var isText = !isOffice && !isImage && !isMedia && !isArchive;   // text/code/markdown have an editable source
    // A rendered HTML doc (.htm/.html) — typically a CONVERTED TWIN (<stem>.htm)
    // — should render PROGRESSIVELY via the SSE stream (page-by-page, on the fly)
    // just like a converted office doc, rather than a single whole-file read.
    // The server's preview-stream now streams a static .htm's own content.
    var isHtmlDoc = /^(html?|htm)$/.test(ext);
    // file_storage-style content area: a header with a PREVIEWER dropdown (which
    // renderer: Markdown/PlantUML/sysdoc/HTML/Raw) + a LAYOUT dropdown
    // (Split/Source/Preview) ; a SOURCE pane (CodeMirror) | resizer | rendered
    // PREVIEW pane. Office/image/archive have no editable source → preview-only.
    var splitPct = state._prevSplit || 48;
    // Office files now have a CHOICE too (SheetJS spreadsheet / pdf.js + sysdoc),
    // so compute their applicable set + honor ?previewer=. Image stays image;
    // archive uses its archive previewer.
    var apps = (isText || isOffice) ? _applicablePreviewers(name)
             : (isArchive ? _applicableBinary(name) : []);
    // Office files DEFAULT to the converter (sysdoc = apps[0]). An EXPLICIT
    // ?previewer= in the URL (a shared link, or the dropdown choice THIS file) is
    // honored if applicable. Cross-file leakage is prevented by clearing a stale
    // ?previewer= when a DIFFERENT file opens (see previewFile → _prevPrevPath).
    var _officeDefault = (apps[0] || "sysdoc");
    try { var _upp = _urlParam && _urlParam("previewer"); if (_upp && apps.indexOf(_upp) >= 0) _officeDefault = _upp; } catch (e) {}
    // Archive/binary now supports a CHOICE too: default to the archive previewer
    // (apps[0]) but honor an applicable ?previewer= (shared link / dropdown pick).
    var _archiveChoice = _archivePrev;
    try { var _ua = _urlParam && _urlParam("previewer"); if (_ua && apps.indexOf(_ua) >= 0) _archiveChoice = _ua; } catch (e) {}
    var curPrev = isText ? _previewerFor(name) : (isImage ? "image" : (isMedia ? "media" : (isArchive ? _archiveChoice : _officeDefault)));
    // Preferred layout for TEXT files — PREVIEW by default (not Split). Persisted
    // so the user's choice sticks. Office/image are always preview-only anyway.
    var _layoutPref = "rendered";
    try { _layoutPref = readStoredLayout("remote_ws.prevLayout") || "rendered"; } catch (e) {}
    // A ?layout= URL param pins the layout for a shared link (split|source|rendered).
    try { var _ul = _urlParam("layout"); if (_ul && ["split","source","rendered"].indexOf(_ul) >= 0) _layoutPref = _ul; } catch (e) {}
    if (["split", "source", "rendered"].indexOf(_layoutPref) < 0) _layoutPref = "rendered";
    return { ext, isOffice, isImage, isMedia, isArchive, isText, isHtmlDoc, splitPct, apps, curPrev, _layoutPref };
  }
