# Compress tarot card images to WebP

Use [`compress-tarot-images.py`](compress-tarot-images.py) to replace PNG artwork
with smaller WebP files for the mobile app. The script keeps the original pixel
dimensions and transparency, uses lossy WebP quality 85, and backs up the PNGs
before replacing them.

## When to use it

- After adding new PNG card artwork to `assets/images/tarotCards`.
- Before adding image imports or committing new artwork, so references can use
  `.webp` from the start.
- When preparing another folder of static PNG images with the same settings.

Run it again when you add more PNGs. Already converted WebP files are ignored;
the script processes only PNG files directly inside the chosen directory, without
searching subdirectories. A PNG with an existing matching WebP stops the batch.

These settings match the original tarot card conversion. That conversion reduced
three 1024 × 1536 PNGs from 7.56 MB to 1.12 MB (85.2% smaller); savings depend on
the artwork. The script preserves resolution rather than choosing a mobile display
size. If you need fewer pixels, resize the source separately before converting.

Keep the originals for future edits. Use a different workflow for animated PNGs
or artwork that must preserve every original pixel exactly. Check fine text,
pixel art, and sharp edges after conversion because quality 85 is lossy.

## One-time setup

Install Python if needed, then install Pillow into the Python environment you will
use to run the script:

```powershell
python -m pip install Pillow
```

No npm package or app dependency is required.

## Run it

Open PowerShell in the project root. To convert new PNGs in
`assets/images/tarotCards`, run:

```powershell
python scripts/compress-tarot-images.py
```

The default image folder is resolved relative to the script's project, independent
of the terminal's working directory. The commands here assume the project root so
the relative path to the script resolves correctly.

To use another image directory, pass its path. Quote paths containing spaces:

```powershell
python scripts/compress-tarot-images.py "C:\path\to\images"
```

By default, originals are saved in a unique folder under
`~/wattsup-image-backups` (`C:\Users\scott\wattsup-image-backups` for Scott on
Windows). To choose a different backup location:

```powershell
python scripts/compress-tarot-images.py --backup-dir "C:\image-backups"
```

The directory argument and `--backup-dir` can be used together. Keep backups
outside the project's asset folders so the app's image directory contains only
the intended runtime assets.

## What happens during a run

1. The script finds PNGs, including uppercase `.PNG` extensions, and checks that
   their destination WebP files do not already exist.
2. It converts every image in a temporary staging folder using quality 85 and
   encoding method 6. It checks that each output decodes as WebP, retains the
   original dimensions, and is smaller than its PNG.
3. It copies all original PNGs to a unique backup folder and prints that path.
4. It writes the WebP files alongside the originals. Once all outputs are written,
   it deletes the PNGs from the image directory.
5. It prints each output's size and the total size reduction.

For example, `card_new.png` becomes `card_new.webp`. This replaces files on disk;
there is no preview or dry-run option. Quality and dimensions have no command-line
options; changing the encoding settings requires editing the script.

## After conversion

- Open the resulting images and inspect the artwork at the size used in the app.
- Update any imports or `require()` calls from `.png` to `.webp`. The script does
  not update code references.
- Check the images on a mobile development build before shipping them.
- Review the changed files before committing. Keep the backup folder until you
  are satisfied with the result.

## Troubleshooting

| Message or situation | Action |
| --- | --- |
| `Install Pillow first` | Run `python -m pip install Pillow` using the same Python environment. |
| `Image directory does not exist` | Check the supplied directory and its spelling. |
| `No PNG files to convert` | No changes are needed. WebP files and subdirectories are ignored. |
| `Refusing to overwrite` | Inspect the existing WebP. If deliberately replacing it, move it elsewhere before rerunning. |
| `Animated PNGs are not supported` | Move the animation out of this batch and use an animation-aware conversion tool. |
| `WebP would not be smaller` | Keep that PNG or move it out of the batch; this script stops instead of increasing its size. |
| Invalid image or WebP validation error | Repair or replace the source image before rerunning. |
| Pillow has no WebP support | Install a Pillow build with WebP support in the Python environment used by the script. |

Existing-output checks and conversion validation happen before any PNG is deleted.
A rejected image stops the whole batch. If writing outputs or deleting originals
fails later, some WebPs or PNGs may remain; use the printed backup path to recover
and inspect the folder before rerunning.

## Restore originals

1. Open the backup path printed by the run, or find its `originals-*` folder under
   your chosen backup directory.
2. Copy the needed PNGs back into their original image folder, checking for newer
   files before overwriting anything.
3. If reverting the conversion, update app references back to `.png` and remove
   the corresponding generated WebPs after confirming the PNGs are restored.

To convert a restored PNG again, first move its existing WebP elsewhere; the script
will refuse to overwrite it. Backups are not deleted automatically.

## Verify script changes

After modifying the script, run its tests from the project root:

```powershell
python -m unittest discover -s scripts/__tests__ -p "test_*.py"
```

The tests cover smaller, readable output with preserved dimensions; recoverable
originals; transparency; existing-output protection; and a corrupt input leaving
the batch untouched. They use temporary fixtures rather than the app's artwork.
