"""Run with: python -m unittest discover -s scripts/__tests__ -p 'test_*.py'."""

import importlib.util
from pathlib import Path
import tempfile
import unittest

from PIL import Image


spec = importlib.util.spec_from_file_location(
    "compress_tarot_images", Path(__file__).parents[1] / "compress-tarot-images.py"
)
script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(script)


class CompressionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name) / "cards"
        self.folder.mkdir()
        self.backups = Path(self.temp.name) / "backups"

    def test_replaces_png_with_smaller_webp_and_recoverable_original(self):
        # Catches removing originals without a usable backup or resizing the art.
        source = self.folder / "card.PNG"
        Image.new("RGB", (128, 192), "navy").save(source, compress_level=0)
        original = source.read_bytes()

        script.convert_folder(self.folder, self.backups)

        output = self.folder / "card.webp"
        self.assertTrue(output.is_file())
        with Image.open(output) as image:
            image.load()
            self.assertEqual(image.format, "WEBP")
            self.assertEqual(image.size, (128, 192))
        self.assertLess(output.stat().st_size, len(original))
        self.assertFalse(source.exists())
        saved = list(self.backups.glob("*/card.PNG"))
        self.assertEqual(len(saved), 1)
        self.assertEqual(saved[0].read_bytes(), original)

    def test_preserves_transparency(self):
        # Catches flattening an alpha channel during conversion.
        Image.new("RGBA", (128, 192), (40, 80, 120, 70)).save(
            self.folder / "card.png", compress_level=0
        )
        script.convert_folder(self.folder, self.backups)
        output = self.folder / "card.webp"
        self.assertTrue(output.is_file())
        with Image.open(output) as image:
            self.assertEqual(image.getpixel((64, 96))[3], 70)

    def test_existing_output_is_never_overwritten(self):
        # Catches losing an existing WebP or deleting its source on a rerun.
        source = self.folder / "card.png"
        Image.new("RGB", (128, 192), "navy").save(source)
        output = self.folder / "card.webp"
        output.write_bytes(b"existing output")
        with self.assertRaises(FileExistsError):
            script.convert_folder(self.folder, self.backups)
        self.assertEqual(output.read_bytes(), b"existing output")
        self.assertTrue(source.exists())

    def test_corrupt_input_leaves_entire_batch_untouched(self):
        # Catches deleting a good source before a later conversion fails.
        source = self.folder / "a.png"
        Image.new("RGB", (128, 192), "navy").save(source, compress_level=0)
        (self.folder / "z.png").write_bytes(b"invalid PNG")
        with self.assertRaises(OSError):
            script.convert_folder(self.folder, self.backups)
        self.assertTrue(source.exists())
        self.assertEqual(list(self.folder.glob("*.webp")), [])


if __name__ == "__main__":
    unittest.main()
