"""Download the CC0 photo-scanned rocks that tools/blender/kit/rocks.py stylises.

Run from the repository root with any Python 3 (no Blender needed):

    python3 -I tools/blender/kit/fetch_scans.py

Every file below comes from Poly Haven (https://polyhaven.com), where all assets are CC0
(public domain). The files land in art/sources/polyhaven/<asset>/ (git-ignored) under fixed
local names; a file that is already there with the right sha256 is not fetched again, a file
with a wrong hash is fetched again, and a download whose hash does not match is deleted and
the script exits with status 1. art/sources/README.md lists the assets and their licence.

The downloads are treated as untrusted data: they stay in their own folder, nothing in them is
executed, and rocks.py reads only the vertex positions, triangle indices and texture
coordinates of the .gltf/.bin pair plus the two JPEG textures. The `uri` strings inside a
.gltf are never followed: rocks.py opens the local file names listed here.

Per asset: the 1k glTF (which references the full-resolution mesh .bin), the diffuse (albedo)
texture and, where the asset has one, the AO/roughness/metal texture (`arm`, AO in red).
Normal and roughness maps are not needed.
"""

import hashlib
import os
import sys
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
CACHE = os.path.join(ROOT, "art", "sources", "polyhaven")
BASE = "https://dl.polyhaven.org/file/ph-assets/Models"

# asset -> [(local name, url path below BASE, sha256)]
MANIFEST = {
    "namaqualand_boulder_03": [
        ("namaqualand_boulder_03.gltf", "gltf/1k/namaqualand_boulder_03/namaqualand_boulder_03_1k.gltf",
         "14560936aaad68da0c0fc549b54c67bba4cd573dfe5b07f92835b9ca044a0092"),
        ("namaqualand_boulder_03.bin", "gltf/8k/namaqualand_boulder_03/namaqualand_boulder_03.bin",
         "d24151021ed310fe3207f1b5964bff22b583e77d2617427a88b5dcbc0447a475"),
        ("diff.jpg", "jpg/1k/namaqualand_boulder_03/namaqualand_boulder_03_diff_1k.jpg",
         "cd1a44c22932eb18a5989474f60bdccd622a1fdb0854fd69899a32ab8efe3bd4"),
        ("arm.jpg", "jpg/1k/namaqualand_boulder_03/namaqualand_boulder_03_arm_1k.jpg",
         "604806ac2a67d6ae97d7bdeea2a0c859eac2cc42a08af480abdec70fd0385cf5"),
    ],
    "namaqualand_boulder_04": [
        ("namaqualand_boulder_04.gltf", "gltf/1k/namaqualand_boulder_04/namaqualand_boulder_04_1k.gltf",
         "04c858a3bdb22873efa988633e0c0d9d1468055f34c94d47742f75165a192078"),
        ("namaqualand_boulder_04.bin", "gltf/8k/namaqualand_boulder_04/namaqualand_boulder_04.bin",
         "99ba28ddc8da9ba24e1a419e69ed05f14c4b483bf06268a8a77495545985318a"),
        ("diff.jpg", "jpg/1k/namaqualand_boulder_04/namaqualand_boulder_04_diff_1k.jpg",
         "1673e031ebcf5015206fec10bec676e55b049705b01fcef6bb2b2fb79e8de54c"),
        ("arm.jpg", "jpg/1k/namaqualand_boulder_04/namaqualand_boulder_04_arm_1k.jpg",
         "b9556284b65a603cee0c282f1a13f1642ac64cd586db14caa065e7322ec95db2"),
    ],
    "namaqualand_boulder_06": [
        ("namaqualand_boulder_06.gltf", "gltf/1k/namaqualand_boulder_06/namaqualand_boulder_06_1k.gltf",
         "4331febbf2e4b20ebdee384522dd5cb9056a22450285ec45cada819dcb6d49db"),
        ("namaqualand_boulder_06.bin", "gltf/8k/namaqualand_boulder_06/namaqualand_boulder_06.bin",
         "c74e1f84fd9b48ba86420263804da0899d4d2d2f470276be801ef450ac5e08f3"),
        ("diff.jpg", "jpg/1k/namaqualand_boulder_06/namaqualand_boulder_06_diff_1k.jpg",
         "b052fcaa6b9a32f871e6d3fa106ff7598ffb8d0c7f900365ee8d2893262295d7"),
        ("arm.jpg", "jpg/1k/namaqualand_boulder_06/namaqualand_boulder_06_arm_1k.jpg",
         "27675c935809c6d8bffefa47135f76303d1c7668392d83ac65845cdbf6a17a4f"),
    ],
    "namaqualand_boulders_01": [
        ("namaqualand_boulders_01.gltf", "gltf/1k/namaqualand_boulders_01/namaqualand_boulders_01_1k.gltf",
         "993be7eab67d98741968d0fa74e32792f6f53437f86c1fba4563c5acce30d94f"),
        ("namaqualand_boulders_01.bin", "gltf/8k/namaqualand_boulders_01/namaqualand_boulders_01.bin",
         "0c37e75570ec72a1e8b76fdfc1fa7d5ae62cc4ff1363f244fe06892d12618b78"),
        ("diff.jpg", "jpg/1k/namaqualand_boulders_01/namaqualand_boulders_01_diff_1k.jpg",
         "f3ef4909f97b7087e9b01a655c8c8fe2bd2e820d9fcdcce90958c339f834067d"),
        ("arm.jpg", "jpg/1k/namaqualand_boulders_01/namaqualand_boulders_01_arm_1k.jpg",
         "fc030df70560322257f8234c9ee47cf470020de004104da3a43ecafe65dd6568"),
    ],
    "namaqualand_cliff_01": [
        ("namaqualand_cliff_01.gltf", "gltf/1k/namaqualand_cliff_01/namaqualand_cliff_01_1k.gltf",
         "cd225f3d1e088bd358fe5c426963d335eda9d8b78f084c555abf809b32b8cc85"),
        ("namaqualand_cliff_01.bin", "gltf/8k/namaqualand_cliff_01/namaqualand_cliff_01.bin",
         "401ecb3bcd3cdb655fa971a3db3a460055911fb35a3b18eaaeae0d860358ddda"),
        ("diff.jpg", "jpg/1k/namaqualand_cliff_01/namaqualand_cliff_01_diff_1k.jpg",
         "188303dfc45530c2ed4d73be4b3c4fb3257c5fdbae9bc32a60af3688bf58162d"),
        ("arm.jpg", "jpg/1k/namaqualand_cliff_01/namaqualand_cliff_01_arm_1k.jpg",
         "42accffb1ad7d9a4faa8caada34427220ed3d90bf65eafcdd1bbed420d8dae2a"),
    ],
    "rock_07": [
        ("rock_07.gltf", "gltf/1k/rock_07/rock_07_1k.gltf",
         "efcc2dcaa133ff8ad5c865dc2135772e8f5dbc83fa38db2ee2cf25382436b6e6"),
        ("rock_07.bin", "gltf/8k/rock_07/rock_07.bin",
         "e4a532a6d6cf4a08c288f501b790f32cba0528136a29959ce774c3cd39369e7e"),
        ("diff.jpg", "jpg/1k/rock_07/rock_07_diff_1k.jpg",
         "8ff1965aa1664cc4abcc0131c44ee2b97ab14d6e131d7a51429ff261eeb101c8"),
        ("arm.jpg", "jpg/1k/rock_07/rock_07_arm_1k.jpg",
         "1ed76e9a8542c76bdc6b7b018720ae1f52cd75d9f5ae719f613de3f5032cf4da"),
    ],
    "rock_moss_set_01": [
        ("rock_moss_set_01.gltf", "gltf/1k/rock_moss_set_01/rock_moss_set_01_1k.gltf",
         "c36675aca9c6b2be7785c2534cf413b03ec82a5a2a5407a2b1c0cdb0346c9727"),
        ("rock_moss_set_01.bin", "gltf/8k/rock_moss_set_01/rock_moss_set_01.bin",
         "de8360e6175879aaf02c171911069cf5f1852547f9ca7f10e440085dbcc3315e"),
        ("diff.jpg", "jpg/1k/rock_moss_set_01/rock_moss_set_01_diff_1k.jpg",
         "40cea65d8aa4ee73a93b04af19963834d061eee9779c3fc2c1cba76eef812ccc"),
    ],
    "rock_moss_set_02": [
        ("rock_moss_set_02.gltf", "gltf/1k/rock_moss_set_02/rock_moss_set_02_1k.gltf",
         "c3b992a7622e94f7d8da97a47277a2a5177a513af0312a127ec908d4056c97db"),
        ("rock_moss_set_02.bin", "gltf/8k/rock_moss_set_02/rock_moss_set_02.bin",
         "2df9d8eaaca4207529b0f613d4886d3962d0b9ffc0cdfd2bc4bf35dbcd391cb5"),
        ("diff.jpg", "jpg/1k/rock_moss_set_02/rock_moss_set_02_diff_1k.jpg",
         "91dd2cc77d5198b067d77e5bdb3fa8ee7b8950aeff5aec2c1ccaddb76dcca481"),
    ],
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def local_path(asset, name):
    return os.path.join(CACHE, asset, name)


def missing():
    """Files of the manifest that are absent or have the wrong hash."""
    out = []
    for asset in sorted(MANIFEST):
        for name, _, digest in MANIFEST[asset]:
            p = local_path(asset, name)
            if not os.path.isfile(p) or sha256(p) != digest:
                out.append((asset, name))
    return out


def fetch():
    ok = True
    for asset in sorted(MANIFEST):
        os.makedirs(os.path.join(CACHE, asset), exist_ok=True)
        for name, url_path, digest in MANIFEST[asset]:
            p = local_path(asset, name)
            if os.path.isfile(p) and sha256(p) == digest:
                print("ok      %s/%s" % (asset, name))
                continue
            url = BASE + "/" + url_path
            tmp = p + ".part"
            req = urllib.request.Request(url, headers={"User-Agent": "kit-fetch/1.0"})
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                while True:
                    block = r.read(1 << 20)
                    if not block:
                        break
                    f.write(block)
            got = sha256(tmp)
            if got != digest:
                os.remove(tmp)
                print("BAD     %s/%s: sha256 %s, expected %s" % (asset, name, got, digest))
                ok = False
                continue
            os.replace(tmp, p)
            print("fetched %s/%s" % (asset, name))
    return ok


if __name__ == "__main__":
    sys.exit(0 if fetch() else 1)
