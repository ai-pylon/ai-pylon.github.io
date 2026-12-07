"""YouTube capture engine for cap:linux.youtube (the leading underscore keeps agent.discover() from loading it as a cap).

engine.py builds durable, component-aware bundles (yt-dlp first, headless Chromium over CDP as the fallback);
jobs.py runs captures as detached jobs. The optional libraries live in a separate venv (requirements.txt).
"""
