"""Estimate how many fixed-size files fit after reserving free space."""
def estimate(args, ctx):
    size = args.get("file_mib", 100)
    reserve = args.get("reserve_mib", 1024)
    if type(size) is not int or type(reserve) is not int or size < 1 or reserve < 0:
        return {"ok": False, "error": "Use positive file_mib and nonnegative reserve_mib integers"}
    free = ctx["device"]["free_bytes"] // 1048576
    usable = max(0, free - reserve)
    return {"ok": True, "file_mib": size, "reserve_mib": reserve,
            "usable_mib": usable, "count": usable // size, "remaining_mib": usable % size}


def register(ops):
    ops.op("estimate", estimate, facets=["in_process"], safety="read_only",
           description="Estimate capacity using current device storage")
