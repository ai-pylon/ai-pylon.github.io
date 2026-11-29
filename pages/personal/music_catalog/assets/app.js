window.AppUIReady.then(() => {
  function toDriveVfsUrl(d) {
    const direct = d && d.metadata && d.metadata.vfsFolder;
    if (typeof direct === "string" && direct.startsWith("vfs://")) return direct;
    const folder = String((d && d.folder) || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!folder) return "";
    if (/^music\/classical\//i.test(folder)) {
      return "vfs://gdrive://root/Music/Classical/" + folder.slice("music/classical/".length);
    }
    if (/^music\//i.test(folder)) {
      return "vfs://gdrive://root/Music/" + folder.slice("music/".length);
    }
    return "vfs://gdrive://root/Music/Classical/" + folder;
  }

  AppUICatalogView.createApp({
    id: "personal-music-catalog",
    title: "Music & Classical Catalog",
    icon: "🎼",
    apiBase: "/v1/apps/personal/music_catalog/",
    sections: [
      { id: "Classical", label: "🎻 Classical" },
      { id: "Music", label: "🎵 Music" },
    ],
    emptyText: "No albums cataloged yet.",
    extraActions: (_item, d) => {
      const vfsUrl = toDriveVfsUrl(d);
      if (!vfsUrl) return "";
      const playerHref = "/apps/personal/music_player/?folder=" + encodeURIComponent(vfsUrl);
      const vfsHref = "/apps/file/vfs/?path=" + encodeURIComponent(vfsUrl);
      return (
        '<a class="cv-btn primary" style="text-align:center;text-decoration:none" href="' + playerHref + '">▶ Play in Music Player</a>' +
        '<a class="cv-btn" style="text-align:center;text-decoration:none" href="' + vfsHref + '">📁 Browse in Google Drive (VFS)</a>'
      );
    },
  });
});
