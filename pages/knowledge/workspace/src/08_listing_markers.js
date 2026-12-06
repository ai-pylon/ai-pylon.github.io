  // Preserve server grouping facts whenever a transport maps a listing entry.
  // Keep the manifest object intact: group expansion needs its member paths.
  function _carryListingMarkers(entry, out) {
    if (entry && entry.pylon) {
      out.pylon = entry.pylon;
      out.pylon_kind = entry.pylon_kind || entry.pylon.kind || null;
    }
    // EFIT_MR2790_NEXT #22: a file an app opens as a folder (vfs_opener: zip / tar / docx / pptx / pdf) carries its
    // "Open with" targets (<file>!/ urls); a nested opened file inside one carries `opener` + its url
    if (entry && entry.open_with && entry.open_with.length) out.open_with = entry.open_with;
    if (entry && entry.opener && entry.url) { out.opener = entry.opener; out.opened_url = entry.url; }
    return out;
  }
