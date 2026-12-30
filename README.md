# Adobe Prepress Scripts

A collection of **Adobe Illustrator** and **Adobe Photoshop** ExtendScript (`.jsx`) automation tools built for prepress, label imposition, die-cut layout, crop marks, color conversion, and product image cutout workflows.

## Adobe Illustrator Scripts

| Script | Description |
| --- | --- |
| `Copy_CropMark_Tool_v2.jsx` | Step-and-repeat grid duplication on the active artboard with automatic crop mark generation, item counting, and saved settings. |
| `Copy_Tem_Vao_O.jsx` | Duplicates a selected label/artwork and centers it into existing die-cut frames or grid lines (supports punch holes, per-artboard replacement, and size clustering). |
| `Dan_Tem_Dan.jsx` | Imposes adhesive sticker labels onto a 310 mm roll sheet with automatic left-side black sensor marks (`5×3 mm`) and dynamic sheet-height trimming. |
| `Dan_Tem_Chuyen_In.jsx` | Imposes heat-transfer labels onto a 310 mm sheet with dual-side sensor marks, registration crosshairs, and corner `I` marks. |
| `Dan_Tem_Feilin.jsx` | Generates multi-variant Feilin film sheets (`620×350 mm`, dual `310 mm` panels) with solid plates (`0`, `+0.2`, `+0.4`, `+0.25`, `-0.6`, `DZY`), registration marks, and panel titles. |
| `Dan_Tem_Feilin_Logo.jsx` | Generates multi-variant Feilin film sheets while preserving vector logo/text artwork (auto-outlines live text, applies exact centered stroke offsets such as `+0.15 mm → 0.30 mm` stroke). |
| `Tao_Artboard_Theo_Khung.jsx` | Auto-detects label frames (in selection or full document), sorts in reading order, and generates fitted artboards with optional bleed margin. |
| `Chuyen_Mau_CMYK_0_0_0_100.jsx` | Converts Fill and/or Stroke colors (including Rich Black / dark grays) to pure `CMYK (0, 0, 0, 100)` while safely skipping guides, masks, and white backgrounds. |
| `center.jsx` | Inserts centered test-label text and roll-numbering labels into grid cells without modifying the underlying frames. |
| `ExtendScript(copy đối tượng).jsx` | Legacy v1 copy & crop-mark utility (superseded by `Copy_CropMark_Tool_v2.jsx`). |

## Adobe Photoshop Scripts

| Script | Description |
| --- | --- |
| `PS_Cat_Chi_Lay_Giay.jsx` | Non-destructively isolates shoes using AI Select Subject / corner sampling and automatically removes studio stands/boxes underneath (supports single image & batch folder export). |
| `PS_Cat_Giay_Giu_Bong.jsx` | Isolates shoes on a transparent background while extracting and preserving real natural ground shadows on a separate luminance-masked layer (single image & batch export). |

## Documentation

- `Bao_Cao_Chuc_Nang_Script.docx` — Vietnamese functional summary of the script suite.

## Usage

### Adobe Illustrator
1. Open your document in Adobe Illustrator.
2. Go to **File → Scripts → Other Script…** (`Ctrl + F12` on Windows / `Cmd + F12` on macOS).
3. Select the desired `.jsx` script and configure parameters in the dialog.

### Adobe Photoshop
1. Open an image (or prepare a folder for batch processing) in Adobe Photoshop.
2. Go to **File → Scripts → Browse…** and select `PS_Cat_Chi_Lay_Giay.jsx` or `PS_Cat_Giay_Giu_Bong.jsx`.

> **Note:** Each script automatically saves its last-used dialog settings to a local `.ini` file (ignored by Git via `.gitignore`).
