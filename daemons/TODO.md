# daemons TODO
<!-- todo-next-id: 3 -->

## Continuous improvement
- [#2] [wip P1] [legacy-merge-daemons] Merge the legacy pylon-server daemon enhancements (step 3 of the legacy merge)
  - 2026-12-05: [development-managed]
- [#1] [blocked P1] [vm-private-bridge] Repair durable loopback Google VM SSH bridge with correct installation/port and private bearer handling; verify endpoint reconnect without changing other tunnels.
  - 2026-11-30: [development-managed]
  - 2026-11-30: Blocker: Current private VM bridge and authenticated daemon/download calls work. Durable Windows logon bridge registration remains unverified: Scheduled Task registration returned AccessDenied; automatic approval review rejected the Startup shortcut fallback as blocked by policy. No shortcut was created and no alternative persistence bypass was attempted. Requires an allowed Windows task registration path before this criterion can be completed.
