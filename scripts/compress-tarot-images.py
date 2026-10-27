#!/usr/bin/env python3
"""Replace PNGs with WebP (quality 85), preserving size and backing up originals.

Install: python -m pip install Pillow
Run:     python scripts/compress-tarot-images.py [directory]
"""

import argparse
from pathlib import Path
import shutil
import sys
import tempfile

try:
    from PIL import Image, features
except ImportError:
    sys.exit("Install Pillow first: python -m pip install Pillow")


def convert_folder(folder, backup_root):
    folder = Path(folder).resolve()
    if not folder.is_dir():
        raise NotADirectoryError(f"Image directory does not exist: {folder}")
    sources = sorted(
        path for path in folder.iterdir()
        if path.is_file() and path.suffix.lower() == ".png"
    )
    if not sources:
        print(f"No PNG files to convert in {folder}")
        return
    if not features.check("webp"):
        raise ValueError("This Pillow installation does not support WebP.")
    for source in sources:
        destination = source.with_suffix(".webp")
        if destination.exists():
            raise FileExistsError(f"Refusing to overwrite: {destination}")

    # Finish and validate every conversion before modifying the source directory.
    with tempfile.TemporaryDirectory(prefix="wattsup-webp-") as staging:
        before = after = 0
        for index, source in enumerate(sources):
            staged = Path(staging) / f"{index}.webp"
            with Image.open(source) as image:
                if getattr(image, "is_animated", False):
                    raise ValueError(f"Animated PNGs are not supported: {source}")
                size = image.size
                mode = "RGBA" if "A" in image.getbands() or "transparency" in image.info else "RGB"
                image.convert(mode).save(staged, "WEBP", quality=85, method=6)
            with Image.open(staged) as result:
                result.load()
                if result.format != "WEBP" or result.size != size:
                    raise ValueError(f"WebP validation failed: {source}")
            original_size = source.stat().st_size
            output_size = staged.stat().st_size
            if output_size >= original_size:
                raise ValueError(f"WebP would not be smaller; originals kept: {source}")
            before += original_size
            after += output_size

        backup_root = Path(backup_root).expanduser().resolve()
        backup_root.mkdir(parents=True, exist_ok=True)
        backup = Path(tempfile.mkdtemp(prefix="originals-", dir=backup_root))
        for source in sources:
            shutil.copy2(source, backup / source.name)
        print(f"Original PNG backups: {backup}", flush=True)

        for index, source in enumerate(sources):
            destination = source.with_suffix(".webp")
            # Exclusive creation also protects against a file appearing mid-run.
            with (Path(staging) / f"{index}.webp").open("rb") as data:
                with destination.open("xb") as output:
                    shutil.copyfileobj(data, output)
            print(f"{source.name} -> {destination.name}: {destination.stat().st_size:,} bytes")
        for source in sources:
            source.unlink()

    print(f"Total: {before:,} -> {after:,} bytes ({(1 - after / before) * 100:.1f}% smaller)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "directory", nargs="?", type=Path,
        default=Path(__file__).resolve().parents[1] / "assets/images/tarotCards",
        help="Image directory (default: this project's assets/images/tarotCards)",
    )
    parser.add_argument(
        "--backup-dir", type=Path, default=Path.home() / "wattsup-image-backups",
        help="Backup parent directory (default: ~/wattsup-image-backups)",
    )
    args = parser.parse_args()
    try:
        convert_folder(args.directory, args.backup_dir)
    except (OSError, ValueError) as error:
        sys.exit(f"Error: {error}")
