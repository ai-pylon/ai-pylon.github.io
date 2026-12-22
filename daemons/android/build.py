"""Build a debug or --release APK with JDK 17 and Android SDK 35. Keep generated files outside Git."""
from pathlib import Path
import math
import os
import sys
import struct
import subprocess
import tempfile
import urllib.request
import wave
import zipfile

root = Path(__file__).resolve().parent
sdk = Path(os.environ['ANDROID_HOME'])
tools = sdk / 'build-tools/35.0.0'
out = Path(os.environ.get('PYLON_ANDROID_OUT', Path.home() / '.pylon-android')).resolve()
out.mkdir(exist_ok=True, parents=True)
def tune(path):
    path.parent.mkdir(parents=True)
    with wave.open(str(path), 'wb') as audio:
        audio.setparams((1, 2, 16000, 0, 'NONE', 'PCM'))
        for hz in [330, 392, 494, 587, 523, 494, 392, 294] * 4:
            audio.writeframes(b''.join(struct.pack('<h', int(
                5000 * math.sin(2 * math.pi * hz * i / 16000)
                * min(1, i / 160, (6000 - i) / 1600))) for i in range(6000)))


with tempfile.TemporaryDirectory(dir=out, ignore_cleanup_errors=True) as temp:
    def run(*args):
        subprocess.run(list(map(str, args)), cwd=temp, check=True)

    tune(Path(temp) / 'res/raw/demo.wav')
    (Path(temp)/'res/xml').mkdir()
    (Path(temp)/'res/xml/network.xml').write_bytes((root/'network.xml').read_bytes())
    key = out/'lab.keystore'
    if not key.exists():
        run('keytool', '-genkeypair', '-keystore', key, '-storepass', 'android',
            '-alias', 'lab', '-keyalg', 'RSA', '-validity', '3650', '-dname', 'CN=Pylon Lab')
    signer = tools/'lib/apksigner.jar'
    apk = out/'PylonBridgeLab.apk'
    for name in ['build.gradle', 'settings.gradle', 'gradle.properties']:
        (Path(temp) / name).write_bytes((root / name).read_bytes())
    main = Path(temp) / 'src/main'
    java = main / 'java/org/pylon/bridge'
    java.mkdir(parents=True)
    for source in root.glob('*.java'):
        (java / source.name).write_bytes(source.read_bytes())
    config = out / "google-services.json"
    if config.is_file():
        import json
        from xml.etree import ElementTree as ET
        settings = json.loads(config.read_text(encoding="utf-8-sig"))
        client = next(c for c in settings["client"] if c["client_info"]["android_client_info"]["package_name"] == "org.pylon.bridge")
        resources = ET.Element("resources")
        for name, value in {"google_app_id": client["client_info"]["mobilesdk_app_id"],
                            "google_api_key": client["api_key"][0]["current_key"],
                            "project_id": settings["project_info"]["project_id"],
                            "gcm_defaultSenderId": settings["project_info"]["project_number"]}.items():
            ET.SubElement(resources, "string", name=name, translatable="false").text = value
        (Path(temp)/"res/values").mkdir(exist_ok=True)
        ET.ElementTree(resources).write(Path(temp)/"res/values/firebase.xml", encoding="utf-8")
    public_key = out / 'package-public.der'
    (main/'assets').mkdir()
    (main/'assets/welcome.html').write_bytes((root/'welcome.html').read_bytes())
    if public_key.is_file():
        (main/'assets/package-public.der').write_bytes(public_key.read_bytes())
    python = main / 'python'
    python.mkdir()
    run(sys.executable, '-m', 'pip', 'install', '--disable-pip-version-check',
        '--only-binary=:all:', '--no-compile', '--target', python, 'h11==0.16.0', 'wsproto==1.2.0')
    for source in (root / 'python').glob('*.py'):
        (python / source.name).write_bytes(source.read_bytes())
    (main/'AndroidManifest.xml').write_bytes((root/'AndroidManifest.xml').read_bytes())
    (Path(temp)/'res').rename(main/'res')
    gradle = os.environ.get('GRADLE_BIN','gradle.bat')
    tests = '--test-apk' in sys.argv
    release = '--release' in sys.argv
    if release:
        if tests:
            raise ValueError('Build instrumentation separately')
        apk = out/'PylonBridge.apk'
    if '--embedded-home' in sys.argv:
        # Private server code must never be included by the ordinary APK build.
        archive = Path(temp)/'embedded-home.zip'
        pack_args = [sys.executable, '-B', root/'pack_home.py', archive]
        for flag in ('--auto-pure-python', '--include-personal'):
            if flag in sys.argv:
                pack_args.append(flag)
        for arg in sys.argv:
            if arg.startswith('--apps='):
                pack_args.append(arg)
        run(*pack_args)
        archive.replace(main/'assets/embedded-home.zip')
        apk = out/('PylonHomePrivate.apk' if release else 'PylonHomeTest.apk')
    if tests:
        dest = Path(temp)/'src/androidTest/java/org/pylon/bridge'
        dest.mkdir(parents=True)
        (dest/'DriveTest.java').write_bytes((root/'tests/DriveTest.java').read_bytes())
    run(gradle, 'assembleRelease' if release else 'assembleDebug', *(['assembleDebugAndroidTest'] if tests else []), '--console=plain', '--max-workers=4')
    signed = next((Path(temp)/'build/outputs/apk'/('release' if release else 'debug')).glob('*.apk'))
    run('java', '-jar', signer, 'verify', signed)
    apk.write_bytes(signed.read_bytes())
    if tests:
        test = next((Path(temp)/'build/outputs/apk/androidTest/debug').glob('*.apk'))
        (out/'DriveTest.apk').write_bytes(test.read_bytes())
    print(apk)
