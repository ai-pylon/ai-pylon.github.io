"""Expose the existing Android diagnostics module through Pylon AppHost."""
import sys
from device_app import status


async def read(args, ctx):
    result = await status(args, ctx)
    result["python"] = sys.version.split()[0]
    return result


def register(ops):
    ops.op("status", read, facets=["in_process","http"], safety="read_only",
           description="Battery, storage, uptime and Python version on the host phone.")
