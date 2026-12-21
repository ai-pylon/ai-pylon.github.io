"""Pylon device diagnostics. Android supplies a fresh native snapshot per call."""


async def status(args, ctx):
    battery_limit = args.get("low_battery_pct", 20)
    free_limit = args.get("low_storage_pct", 10)
    if any(type(n) is not int or not 0 <= n <= 100 for n in (battery_limit, free_limit)):
        return {"ok": False, "error": "Thresholds must be integers from 0 to 100"}
    result = dict(ctx["device"])
    free, total = result["free_bytes"], result["total_bytes"]
    battery = result["battery_pct"]
    warnings = []
    if battery < 0 or battery > 100:
        warnings.append("battery_unknown")
    elif battery <= battery_limit and not result["charging"]:
        warnings.append("low_battery")
    result["free_pct"] = None
    if total > 0 and 0 <= free <= total:
        result["free_pct"] = round(100 * free / total, 2)
        if free * 100 <= free_limit * total:
            warnings.append("low_storage")
    else:
        warnings.append("storage_unknown")
    result["warnings"] = warnings
    return result


def register(ops):
    ops.op("status", status, facets=["in_process"], safety="read_only",
           description="Android battery, storage, uptime and resource warnings")
