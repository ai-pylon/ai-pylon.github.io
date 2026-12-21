"""Build a signed .pylon-request file locally. Never send the signing key."""
import argparse
import base64
import json
import os
from pathlib import Path
import sys

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from package_usb import pack
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import secret_file

PURPOSE = "pylon-android-package-v1"
ROOT = Path(__file__).resolve().parents[3]
KEY = Path(os.environ.get("PYLON2_DATA_DIR") or ROOT / "data") / "host-config/android-lab/package-key.sealed"


def signing_key(init=False):
    if not KEY.exists():
        if not init:
            raise SystemExit("Initialize the signing key before building the bridge")
        KEY.parent.mkdir(parents=True, exist_ok=True)
        key = ec.generate_private_key(ec.SECP256R1())
        secret_file.write(KEY, key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                serialization.NoEncryption()).decode(), PURPOSE)
    return serialization.load_pem_private_key(secret_file.read(KEY, PURPOSE).encode(), password=None)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    parser = cli.add_subparsers(dest="action", required=True)
    init = parser.add_parser("init")
    init.add_argument("public_key", type=Path)
    sign = parser.add_parser("sign")
    sign.add_argument("folder", type=Path)
    sign.add_argument("output", type=Path)
    args = cli.parse_args()
    key = signing_key(args.action == "init")
    if args.action == "init":
        public = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        if args.public_key.exists() and args.public_key.read_bytes() != public:
            raise SystemExit("Existing public key differs")
        args.public_key.write_bytes(public)
        return
    info, raw = pack(args.folder)
    if len(raw) > 49152:
        raise SystemExit("Wireless packages must fit within 48 KiB")
    signature = key.sign(raw, ec.ECDSA(hashes.SHA256()))
    envelope = dict(bundle=base64.b64encode(raw).decode(), signature=base64.b64encode(signature).decode())
    with args.output.open("x", encoding="ascii") as f:
        json.dump(envelope, f)
    print(json.dumps(info))


if __name__ == "__main__":
    main()
