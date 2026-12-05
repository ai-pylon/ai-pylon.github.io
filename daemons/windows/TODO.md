# daemons/windows TODO
<!-- todo-next-id: 11 -->

## Continuous improvement
- [#10] [wip P1] [legacy-merge-daemons] Merge the legacy pylon-server daemon enhancements (step 3 of the legacy merge)
  - 2026-12-05: [development-managed]
- [#6] [wip P2] [folder-window-foreground] Provide a confirmed native folder-open capability that identifies the exact Explorer folder, reuses its window, restores and foregrounds it, and verifies the foreground HWND
  - 2026-12-02: [development-managed]
  - 2026-12-02: Implemented and deployed; 8 Windows capability tests passed. Full assembly and server restart passed. Actual native folder focus check remains pending: automatic approval review rejected both native-check scripts (blocked by policy; no detailed reason). User acceptance requested. Evidence: data/acceptance/movie-folder-focus/report.md
- [#1] [P1] [portable-work-native-acceptance] Deploy current Windows daemon package to an authorized Windows endpoint; verify portable Python, VFS, progress, browser CDP and process tree cancellation. Coordinate with Work Runner acceptance.
