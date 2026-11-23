#target illustrator
/*
    Dàn tem Feilin
    Adobe Illustrator ExtendScript

    Mẫu: 26x14mm-feilin.pdf
    - Chọn tem để lấy size, tạo file mới (tấm in đặc, không copy artwork)
    - Tờ 620 × 350 mm, hai panel 310 mm
    - Tem đặt đứng (cạnh ngắn nằm ngang), khe 10 × 10 mm
    - Ô đen 5×3 + tâm căn 5×5 / vòng 3 mm / chữ thập 0.2 mm
    - Sáu bản: nguyên / +0.2 / +0.4 / +0.25 / −0.6 / DZY
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "DanTemFeilin.ini";
    var LABEL_LAYER = "TemFeilin";
    var MARK_LAYER = "DauFeilin";
    var TITLE_LAYER = "TieuDeFeilin";
    var MIN_TOP = 16;
    var MIN_BOT = 5;
    var TITLE_TOP_MM = 8;
    var DEFAULT_PLATES = "0, 0.2, 0.4, 0.25, -0.6, DZY";

    function mmToPt(v) {
        try { return new UnitValue(v, "mm").as("pt"); }
        catch (e) { return v * MM_FALLBACK; }
    }

    function ptToMm(v) {
        try { return new UnitValue(v, "pt").as("mm"); }
        catch (e) { return v / MM_FALLBACK; }
    }

    function round2(n) {
        return Math.round(n * 100) / 100;
    }

    function trimStr(s) {
        return String(s).replace(/^\s+|\s+$/g, "");
    }

    function parseNum(text, allowNegative) {
        var n = parseFloat(trimStr(text).replace(",", "."));
        if (isNaN(n) || n === Infinity || n === -Infinity) return NaN;
        if (!allowNegative && n < 0) return NaN;
        return n;
    }

    function fmtNum(n) {
        var s = String(round2(n));
        if (s.indexOf(".") >= 0) {
            s = s.replace(/0+$/, "").replace(/\.$/, "");
        }
        return s;
    }

    function fmtMm(pt) {
        return fmtNum(ptToMm(pt)) + " mm";
    }

    function pad2(n) {
        return (n < 10 ? "0" : "") + n;
    }

    function todayStr() {
        var d = new Date();
        return d.getFullYear() + "." + pad2(d.getMonth() + 1) + "." + pad2(d.getDate());
    }

    function unionBounds(items) {
        var L = Infinity, T = -Infinity, R = -Infinity, B = Infinity;
        var n = 0, i, b;
        for (i = 0; i < items.length; i++) {
            try { b = items[i].geometricBounds; }
            catch (e) { continue; }
            if (b[0] < L) L = b[0];
            if (b[1] > T) T = b[1];
            if (b[2] > R) R = b[2];
            if (b[3] < B) B = b[3];
            n++;
        }
        if (!n) return null;
        return [L, T, R, B];
    }

    function selectionToArray(sel) {
        var out = [];
        var i;
        for (i = 0; i < sel.length; i++) out.push(sel[i]);
        return out;
    }

    function getSelectionSize() {
        var doc = app.activeDocument;
        if (!doc.selection || doc.selection.length === 0) return null;
        var b = unionBounds(selectionToArray(doc.selection));
        if (!b) return null;
        var w = b[2] - b[0];
        var h = b[1] - b[3];
        if (w <= 0 || h <= 0) return null;
        return { w: w, h: h, bounds: b };
    }

    function getOrCreateLayer(doc, name) {
        var i, layer;
        for (i = 0; i < doc.layers.length; i++) {
            if (doc.layers[i].name === name) {
                layer = doc.layers[i];
                layer.locked = false;
                layer.visible = true;
                return layer;
            }
        }
        layer = doc.layers.add();
        layer.name = name;
        return layer;
    }

    function deselectAll(doc) {
        try { doc.selection = null; } catch (e) {}
        try { app.executeMenuCommand("deselectall"); } catch (e2) {}
    }

    function getSettingsFile() {
        try {
            if ($.fileName) {
                var f = new File($.fileName);
                if (f.parent) return new File(f.parent.fsName + "/" + SETTINGS_NAME);
            }
        } catch (e) {}
        return new File(Folder.userData.fsName + "/" + SETTINGS_NAME);
    }

    function loadSettings() {
        var o = {};
        var f = getSettingsFile();
        if (!f.exists) return o;
        try {
            f.encoding = "UTF-8";
            f.open("r");
            var content = f.read();
            f.close();
            var lines = content.split(/[\r\n]+/);
            var i, line, p;
            for (i = 0; i < lines.length; i++) {
                line = lines[i];
                p = line.indexOf("=");
                if (p < 1) continue;
                o[line.substring(0, p)] = line.substring(p + 1);
            }
        } catch (e) {}
        return o;
    }

    function saveSettings(o) {
        var f = getSettingsFile();
        try {
            f.encoding = "UTF-8";
            f.open("w");
            var k;
            for (k in o) {
                if (o.hasOwnProperty(k)) f.writeln(k + "=" + o[k]);
            }
            f.close();
        } catch (e) {}
    }

    function sv(map, key, def) {
        if (map[key] === undefined || map[key] === null || map[key] === "") return def;
        return map[key];
    }

    function cmykK(k) {
        var c = new CMYKColor();
        c.cyan = 0;
        c.magenta = 0;
        c.yellow = 0;
        c.black = k;
        return c;
    }

    function findFontByNames(names) {
        var i, n;
        for (i = 0; i < names.length; i++) {
            n = names[i];
            try { return app.textFonts.getByName(n); }
            catch (e) {}
        }
        return null;
    }

    function pickTitleFont() {
        var f = findFontByNames([
            "SimHei",
            "MicrosoftYaHei",
            "MicrosoftYaHei-Bold",
            "MicrosoftJhengHeiRegular",
            "SourceHanSansSC-Regular",
            "SourceHanSansCN-Regular",
            "NotoSansCJKsc-Regular",
            "SimSun",
            "STXihei",
            "STHeiti",
            "AdobeFanHeitiStd-Bold",
            "ArialUnicodeMS"
        ]);
        if (!f) {
            try { f = app.textFonts[0]; } catch (e) {}
        }
        return f;
    }

    function parsePlates(text) {
        var parts = String(text).split(",");
        var out = [];
        var i, t, u, s, n;
        for (i = 0; i < parts.length; i++) {
            t = trimStr(parts[i]);
            if (!t) continue;
            u = t.replace(/ /g, "").toUpperCase();
            if (u === "DZY" || u === "DAO" || u === "KNIFE") {
                out.push({ kind: "dzy", offset: 0 });
                continue;
            }
            s = t.replace(/\+/g, "").replace(/mm/ig, "");
            n = parseFloat(trimStr(s).replace(",", "."));
            if (isNaN(n) || n === Infinity || n === -Infinity) return null;
            out.push({ kind: "offset", offset: n });
        }
        if (!out.length) return null;
        return out;
    }

    function plateSuffix(p) {
        if (p.kind === "dzy") return "-DZY";
        if (Math.abs(p.offset) < 1e-9) return "";
        if (p.offset > 0) return "  +" + fmtNum(p.offset) + "mm";
        return " " + fmtNum(p.offset) + "mm";
    }

    function plateShort(p) {
        if (p.kind === "dzy") return "DZY";
        if (Math.abs(p.offset) < 1e-9) return "原大";
        if (p.offset > 0) return "+" + fmtNum(p.offset);
        return fmtNum(p.offset);
    }

    function computeLayout(temWmm, temHmm, n) {
        var cellW = n.rotate ? Math.min(temWmm, temHmm) : temWmm;
        var cellH = n.rotate ? Math.max(temWmm, temHmm) : temHmm;
        var panelW = n.pageW / 2;
        var side = n.markOffset + n.markW + n.markGap;
        var availW = panelW - 2 * side;
        var stepH = cellW + n.gapH;
        var stepV = cellH + n.gapV;
        var cols = 0;
        var rows = 0;
        if (availW + 0.001 >= cellW && stepH > 0.001) {
            cols = Math.floor((availW + n.gapH + 0.001) / stepH);
        }
        var availH = n.pageH - MIN_TOP - MIN_BOT;
        if (availH + 0.001 >= cellH && stepV > 0.001) {
            rows = Math.floor((availH + n.gapV + 0.001) / stepV);
        }
        if (cols < 1 || rows < 1) return null;

        var gridW = cols * cellW + (cols - 1) * n.gapH;
        var gridH = rows * cellH + (rows - 1) * n.gapV;
        var extra = n.pageH - MIN_TOP - MIN_BOT - gridH;
        var gridTop = MIN_TOP + extra / 2;
        var leftGridX = n.markOffset + n.markW + n.markGap;
        var leftRightMark = leftGridX + gridW + n.markGap;
        var rightOuterMark = n.pageW - n.markOffset - n.markW;
        var rightGridX = rightOuterMark - n.markGap - gridW;
        var rightInnerMark = rightGridX - n.markGap - n.markW;

        return {
            temW: temWmm,
            temH: temHmm,
            cellW: cellW,
            cellH: cellH,
            rotated: Math.abs(cellW - temWmm) > 0.001,
            cols: cols,
            rows: rows,
            gridW: gridW,
            gridH: gridH,
            gridTop: gridTop,
            leftGridX: leftGridX,
            rightGridX: rightGridX,
            leftMarkXs: [n.markOffset, leftRightMark],
            rightMarkXs: [rightInnerMark, rightOuterMark],
            panelW: panelW
        };
    }

    function drawLine(parent, x1, y1, x2, y2, sw, col) {
        var p = parent.pathItems.add();
        p.setEntirePath([[x1, y1], [x2, y2]]);
        p.stroked = true;
        p.filled = false;
        p.strokeWidth = sw;
        p.strokeColor = col;
        try { p.strokeCap = StrokeCap.BUTTENDCAP; } catch (e) {}
        return p;
    }

    function drawFilledRect(parent, top, left, w, h, col) {
        var r = parent.pathItems.rectangle(top, left, w, h);
        r.filled = true;
        r.fillColor = col;
        r.stroked = false;
        return r;
    }

    function drawTarget(parent, cx, cy, size, circleD, strokePt, black, white) {
        var half = size / 2;
        var cr = circleD / 2;
        drawFilledRect(parent, cy + half, cx - half, size, size, white);
        var disc = parent.pathItems.ellipse(cy + cr, cx - cr, circleD, circleD);
        disc.filled = true;
        disc.fillColor = white;
        disc.stroked = false;
        drawLine(parent, cx, cy - half, cx, cy + half, strokePt, black);
        drawLine(parent, cx - half, cy, cx + half, cy, strokePt, black);
        var ring = parent.pathItems.ellipse(cy + cr, cx - cr, circleD, circleD);
        ring.filled = false;
        ring.stroked = true;
        ring.strokeWidth = strokePt;
        ring.strokeColor = black;
    }

    function drawPlateRect(parent, top, left, w, h, plate, black, white) {
        var r = parent.pathItems.rectangle(top, left, w, h);
        if (plate.kind === "dzy") {
            r.filled = false;
            r.stroked = true;
            r.strokeWidth = mmToPt(0.2);
            r.strokeColor = black;
        } else if (Math.abs(plate.offset) < 1e-9) {
            r.filled = true;
            r.fillColor = black;
            r.stroked = false;
        } else if (plate.offset > 0) {
            r.filled = true;
            r.fillColor = black;
            r.stroked = true;
            r.strokeWidth = mmToPt(plate.offset * 2);
            r.strokeColor = black;
        } else {
            r.filled = true;
            r.fillColor = black;
            r.stroked = true;
            r.strokeWidth = mmToPt(Math.abs(plate.offset) * 2);
            r.strokeColor = white;
        }
        try { r.strokeAlignment = StrokeAlignment.CENTERALIGNMENT; } catch (e) {}
        try { r.strokeCap = StrokeCap.BUTTENDCAP; } catch (e2) {}
        try { r.strokeJoin = StrokeJoin.MITERENDJOIN; } catch (e3) {}
        return r;
    }

    function fillGrid(parent, plate, gridLeft, gridTop, cols, rows, cellW, cellH, stepH, stepV, black, white) {
        var src = drawPlateRect(parent, gridTop, gridLeft, cellW, cellH, plate, black, white);
        var i, j, dup;
        for (i = 0; i < cols; i++) {
            for (j = 0; j < rows; j++) {
                if (i === 0 && j === 0) continue;
                dup = src.duplicate();
                dup.translate(i * stepH, -j * stepV);
            }
        }
        return src;
    }

    function drawMarks(parent, originX, originTop, markXs, lay, n, black, white) {
        var markW = mmToPt(n.markW);
        var markH = mmToPt(n.markH);
        var cellH = mmToPt(lay.cellH);
        var stepV = mmToPt(lay.cellH + n.gapV);
        var targetSize = markW;
        var circleD = mmToPt(3);
        var crossSw = mmToPt(0.2);
        var gridTop = originTop - mmToPt(lay.gridTop);
        var m, j, x0, cx, rowTop, rowCy;
        for (m = 0; m < markXs.length; m++) {
            x0 = originX + mmToPt(markXs[m]);
            cx = x0 + markW / 2;
            for (j = 0; j < lay.rows; j++) {
                rowTop = gridTop - j * stepV;
                rowCy = rowTop - cellH / 2;
                drawFilledRect(parent, rowTop, x0, markW, markH, black);
                drawTarget(parent, cx, rowCy, targetSize, circleD, crossSw, black, white);
            }
        }
    }

    function drawTitle(layer, text, panelLeft, panelW, abTop, font, black) {
        var tf = layer.textFrames.add();
        tf.contents = text;
        var tr = tf.textRange;
        tr.characterAttributes.size = 15;
        tr.characterAttributes.fillColor = black;
        if (font) {
            try { tr.characterAttributes.textFont = font; } catch (e) {}
        }
        var b = tf.geometricBounds;
        var targetCx = panelLeft + panelW / 2;
        var curCx = (b[0] + b[2]) / 2;
        var targetTop = abTop - mmToPt(TITLE_TOP_MM);
        tf.translate(targetCx - curCx, targetTop - b[1]);
        return tf;
    }

    function applyMmUnits(doc) {
        if (!doc) return;
        try { app.activeDocument = doc; } catch (eAct) {}
        try { doc.rulerUnits = RulerUnits.Millimeters; } catch (e1) {}
        try { app.preferences.setIntegerPreference("rulerType", RulerUnits.Millimeters); } catch (e2) {}
        try { app.preferences.setIntegerPreference("strokeUnits", RulerUnits.Millimeters); } catch (e3) {}
        try { app.preferences.setBooleanPreference("useArtboardBasedRulers", false); } catch (e4) {}
        try { app.preferences.setBooleanPreference("useArtboardRulers", false); } catch (e5) {}
    }

    function addArtboardsInRow(doc, nPages, pageWpt, pageHpt) {
        var r = doc.artboards[0].artboardRect;
        var aw = r[2] - r[0];
        if (aw < 1) aw = pageWpt;
        var ah = r[1] - r[3];
        if (ah < 1) ah = pageHpt;
        var gap = mmToPt(15);
        var i, left;
        for (i = 1; i < nPages; i++) {
            left = r[2] + gap;
            doc.artboards.add([left, r[1], left + aw, r[1] - ah]);
            r = doc.artboards[i].artboardRect;
        }
    }

    function createFeilinDoc(pageWpt, pageHpt, nPages) {
        var doc = null;
        try {
            var preset = new DocumentPreset();
            preset.colorMode = DocumentColorSpace.CMYK;
            preset.units = RulerUnits.Millimeters;
            preset.width = pageWpt;
            preset.height = pageHpt;
            try { preset.numArtboards = nPages; } catch (eN) {}
            try { preset.artboardLayout = DocumentArtboardLayout.Row; } catch (eL) {}
            try { preset.artboardSpacing = mmToPt(15); } catch (eS) {}
            doc = app.documents.addDocument("", preset);
        } catch (ePreset) {
            doc = null;
        }
        if (!doc) {
            try {
                doc = app.documents.add(
                    DocumentColorSpace.CMYK,
                    pageWpt,
                    pageHpt,
                    nPages,
                    DocumentArtboardLayout.Row,
                    mmToPt(15)
                );
            } catch (eAdd) {
                doc = app.documents.add(DocumentColorSpace.CMYK, pageWpt, pageHpt);
                addArtboardsInRow(doc, nPages, pageWpt, pageHpt);
            }
        }
        if (doc.artboards.length < nPages) {
            addArtboardsInRow(doc, nPages, pageWpt, pageHpt);
        }
        applyMmUnits(doc);
        return doc;
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Dàn tem Feilin");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 460;

    function addField(parent, label, value, labelW, chars) {
        var st = parent.add("statictext", undefined, label);
        st.preferredSize.width = labelW;
        var et = parent.add("edittext", undefined, value);
        et.characters = chars || 6;
        et.alignment = ["fill", "center"];
        return et;
    }

    function addRow(parent) {
        var g = parent.add("group");
        g.alignment = ["fill", "top"];
        return g;
    }

    var pCopy = w.add("panel", undefined, "Lưới vừa tờ (hai panel)");
    pCopy.alignChildren = "fill";
    pCopy.margins = 10;
    pCopy.spacing = 6;

    var rGap = addRow(pCopy);
    var edtGapH = addField(rGap, "Khoảng cách ngang (mm):", sv(saved, "gapH", "10"), 160);
    var edtGapV = addField(rGap, "trên/dưới:", sv(saved, "gapV", "10"), 70);

    var rPage = addRow(pCopy);
    var edtPageW = addField(rPage, "Tờ rộng (mm):", sv(saved, "pageW", "620"), 160);
    var edtPageH = addField(rPage, "dài:", sv(saved, "pageH", "350"), 70);

    var chkRotate = pCopy.add("checkbox", undefined, "Xoay đứng (cạnh ngắn nằm ngang, như mẫu 26×14)");
    chkRotate.value = sv(saved, "rotate", "1") !== "0";

    var pMark = w.add("panel", undefined, "Dấu hai bên mỗi panel (mm)");
    pMark.alignChildren = "fill";
    pMark.margins = 10;
    pMark.spacing = 6;

    var rMark = addRow(pMark);
    var edtMarkW = addField(rMark, "Ô rộng:", sv(saved, "markW", "5"), 55);
    var edtMarkH = addField(rMark, "cao:", sv(saved, "markH", "3"), 40);
    var edtMarkOff = addField(rMark, "cách mép trang:", sv(saved, "markOffset", "0.5"), 95);

    var rMark2 = addRow(pMark);
    var edtMarkGap = addField(rMark2, "Cách tem (mm):", sv(saved, "markGap", "10"), 110);

    var pPlate = w.add("panel", undefined, "Bản in");
    pPlate.alignChildren = "fill";
    pPlate.margins = 10;
    pPlate.spacing = 6;

    var rDate = addRow(pPlate);
    var edtDate = addField(rDate, "Ngày:", sv(saved, "date", todayStr()), 50, 12);

    var rPlates = addRow(pPlate);
    var edtPlates = addField(rPlates, "Các bản:", sv(saved, "plates", DEFAULT_PLATES), 70, 28);

    var copyInfo = w.add("statictext", undefined, "", { multiline: true });
    copyInfo.preferredSize = [430, 52];

    function readLayoutNums() {
        return {
            gapH: parseNum(edtGapH.text, true),
            gapV: parseNum(edtGapV.text, true),
            pageW: parseNum(edtPageW.text, false),
            pageH: parseNum(edtPageH.text, false),
            markW: parseNum(edtMarkW.text, false),
            markH: parseNum(edtMarkH.text, false),
            markOffset: parseNum(edtMarkOff.text, false),
            markGap: parseNum(edtMarkGap.text, false),
            rotate: chkRotate.value,
            dateText: trimStr(edtDate.text),
            platesText: edtPlates.text
        };
    }

    function numsOk(n) {
        if (isNaN(n.gapH) || isNaN(n.gapV)) return "Khoảng cách copy không hợp lệ.";
        if (isNaN(n.pageW) || isNaN(n.pageH) || n.pageW <= 0 || n.pageH <= 0) {
            return "Kích thước tờ không hợp lệ.";
        }
        if (n.pageW < 20) return "Tờ rộng quá nhỏ (cần 2 panel).";
        if (isNaN(n.markW) || isNaN(n.markH) || n.markW <= 0 || n.markH <= 0) {
            return "Kích thước ô dấu không hợp lệ.";
        }
        if (isNaN(n.markOffset) || n.markOffset < 0) return "Khoảng cách mép trang không hợp lệ.";
        if (isNaN(n.markGap) || n.markGap < 0) return "Khoảng cách dấu với tem không hợp lệ.";
        if (!n.dateText) return "Chưa nhập ngày.";
        if (!parsePlates(n.platesText)) return "Danh sách bản không hợp lệ (vd: 0, 0.2, 0.4, 0.25, -0.6, DZY).";
        return "";
    }

    function layoutFrom(n, size) {
        return computeLayout(ptToMm(size.w), ptToMm(size.h), n);
    }

    function updateInfo() {
        var n = readLayoutNums();
        var err = numsOk(n);
        if (err) {
            copyInfo.text = err;
            return;
        }
        var size = getSelectionSize();
        if (!size) {
            copyInfo.text = "Hãy chọn tem để xem lưới vừa tờ.";
            return;
        }
        if (size.w + mmToPt(n.gapH) <= 0.001 || size.h + mmToPt(n.gapV) <= 0.001) {
            copyInfo.text = "Khoảng cách âm quá lớn, không tính được số bản.";
            return;
        }
        var plates = parsePlates(n.platesText);
        var lay = layoutFrom(n, size);
        if (!lay) {
            copyInfo.text = "Không vừa tờ. Tem " +
                fmtMm(size.w) + " × " + fmtMm(size.h) +
                "  |  Tờ " + round2(n.pageW) + " × " + round2(n.pageH) + " mm";
            return;
        }
        var per = lay.cols * lay.rows;
        var nPages = Math.ceil(plates.length / 2);
        var rot = lay.rotated ? " (xoay đứng)" : "";
        copyInfo.text = "Tem gốc " + fmtNum(lay.temW) + " × " + fmtNum(lay.temH) +
            " mm  |  Đặt " + fmtNum(lay.cellW) + " × " + fmtNum(lay.cellH) + " mm" + rot + "\n" +
            "Mỗi panel " + lay.cols + " × " + lay.rows + " = " + per +
            "  |  2 panel/trang  |  " + plates.length + " bản / " + nPages + " trang";
    }

    edtGapH.onChanging = updateInfo;
    edtGapV.onChanging = updateInfo;
    edtPageW.onChanging = updateInfo;
    edtPageH.onChanging = updateInfo;
    edtMarkW.onChanging = updateInfo;
    edtMarkH.onChanging = updateInfo;
    edtMarkOff.onChanging = updateInfo;
    edtMarkGap.onChanging = updateInfo;
    edtDate.onChanging = updateInfo;
    edtPlates.onChanging = updateInfo;
    chkRotate.onClick = updateInfo;
    updateInfo();

    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Dàn tem");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    function persistFromUI() {
        saveSettings({
            gapH: edtGapH.text,
            gapV: edtGapV.text,
            pageW: edtPageW.text,
            pageH: edtPageH.text,
            markW: edtMarkW.text,
            markH: edtMarkH.text,
            markOffset: edtMarkOff.text,
            markGap: edtMarkGap.text,
            date: edtDate.text,
            plates: edtPlates.text,
            rotate: chkRotate.value ? "1" : "0"
        });
    }

    runBtn.onClick = function () {
        try {
            var n = readLayoutNums();
            var err = numsOk(n);
            if (err) {
                alert(err);
                return;
            }
            var size = getSelectionSize();
            if (!size) {
                alert("Hãy chọn ít nhất một đối tượng.");
                return;
            }
            if (size.w + mmToPt(n.gapH) <= 0.001 || size.h + mmToPt(n.gapV) <= 0.001) {
                alert("Khoảng cách âm quá lớn, không tính được số bản.");
                return;
            }
            var plates = parsePlates(n.platesText);
            var lay = layoutFrom(n, size);
            if (!lay) {
                alert("Tem không vừa tờ với khoảng cách hiện tại.\n" +
                    "Tem: " + fmtMm(size.w) + " × " + fmtMm(size.h) + "\n" +
                    "Tờ: " + round2(n.pageW) + " × " + round2(n.pageH) + " mm");
                return;
            }
            var per = lay.cols * lay.rows;
            var nPages = Math.ceil(plates.length / 2);
            if (per * 2 * nPages > 2000) {
                if (!confirm("Sẽ vẽ " + (per * 2 * nPages) + " ô trên " + nPages + " trang. Tiếp tục?")) {
                    return;
                }
            }
            n.plates = plates;
            n.lay = lay;
            pending = n;
            persistFromUI();
            w.close(1);
        } catch (e) {
            alert("Lỗi giao diện: " + e.message);
        }
    };

    closeBtn.onClick = function () {
        w.close(0);
    };

    if (w.show() !== 1 || !pending) return;

    var oldCS = null;
    try {
        oldCS = app.coordinateSystem;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    } catch (eCS) {}

    function runFeilin(opts) {
        var lay = opts.lay;
        var plates = opts.plates;
        var nPages = Math.ceil(plates.length / 2);
        var pageWpt = mmToPt(opts.pageW);
        var pageHpt = mmToPt(opts.pageH);
        var cellW = mmToPt(lay.cellW);
        var cellH = mmToPt(lay.cellH);
        var stepH = mmToPt(lay.cellW + opts.gapH);
        var stepV = mmToPt(lay.cellH + opts.gapV);
        var black = cmykK(100);
        var white = cmykK(0);
        var font = pickTitleFont();
        var sizeName = fmtNum(lay.temW) + "x" + fmtNum(lay.temH) + "mm";

        var doc = createFeilinDoc(pageWpt, pageHpt, nPages);
        deselectAll(doc);

        var labelLayer = getOrCreateLayer(doc, LABEL_LAYER);
        var markLayer = getOrCreateLayer(doc, MARK_LAYER);
        var titleLayer = getOrCreateLayer(doc, TITLE_LAYER);
        try { markLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}
        try { titleLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ2) {}

        var prog = new Window("palette", "Đang dàn tem Feilin...");
        prog.alignChildren = "fill";
        prog.st = prog.add("statictext", undefined, "Đang vẽ tấm in...");
        prog.st.preferredSize.width = 260;
        prog.show();
        app.redraw();

        var p, left, right, ab, abRect, originX, originTop, gLeft, gRight, gMark, gTitle, titleBase;

        for (p = 0; p < nPages; p++) {
            left = plates[p * 2];
            right = (p * 2 + 1 < plates.length) ? plates[p * 2 + 1] : null;
            ab = doc.artboards[p];
            abRect = ab.artboardRect;
            originX = abRect[0];
            originTop = abRect[1];
            try {
                ab.name = plateShort(left) + (right ? " / " + plateShort(right) : "");
            } catch (eN) {}

            deselectAll(doc);
            gLeft = labelLayer.groupItems.add();
            gLeft.name = "LuoiTrai";
            fillGrid(
                gLeft, left,
                originX + mmToPt(lay.leftGridX),
                originTop - mmToPt(lay.gridTop),
                lay.cols, lay.rows, cellW, cellH, stepH, stepV, black, white
            );

            if (right) {
                deselectAll(doc);
                gRight = labelLayer.groupItems.add();
                gRight.name = "LuoiPhai";
                fillGrid(
                    gRight, right,
                    originX + mmToPt(lay.rightGridX),
                    originTop - mmToPt(lay.gridTop),
                    lay.cols, lay.rows, cellW, cellH, stepH, stepV, black, white
                );
            }

            deselectAll(doc);
            gMark = markLayer.groupItems.add();
            gMark.name = "DauFeilin";
            drawMarks(gMark, originX, originTop, lay.leftMarkXs, lay, opts, black, white);
            if (right) {
                drawMarks(gMark, originX, originTop, lay.rightMarkXs, lay, opts, black, white);
            }

            deselectAll(doc);
            gTitle = titleLayer.groupItems.add();
            gTitle.name = "TieuDeFeilin";
            titleBase = sizeName + "-原大版-" + opts.dateText;
            drawTitle(
                gTitle, titleBase + plateSuffix(left),
                originX, mmToPt(lay.panelW), originTop, font, black
            );
            if (right) {
                drawTitle(
                    gTitle, titleBase + plateSuffix(right),
                    originX + mmToPt(lay.panelW), mmToPt(lay.panelW), originTop, font, black
                );
            }

            prog.st.text = "Trang " + (p + 1) + " / " + nPages;
            app.redraw();
        }

        try { prog.close(); } catch (eP) {}
        deselectAll(doc);
        try { doc.artboards.setActiveArtboardIndex(0); } catch (eA) {}
        applyMmUnits(doc);
        app.redraw();

        var per = lay.cols * lay.rows;
        var rot = lay.rotated ? " (xoay đứng)" : "";
        alert(
            "Đã dàn tem Feilin xong.\n\n" +
            "Tem gốc " + fmtNum(lay.temW) + " × " + fmtNum(lay.temH) + " mm\n" +
            "Đặt " + fmtNum(lay.cellW) + " × " + fmtNum(lay.cellH) + " mm" + rot + "\n" +
            "Mỗi panel: " + lay.cols + " × " + lay.rows + " = " + per + "\n" +
            "Tờ: " + round2(opts.pageW) + " × " + round2(opts.pageH) + " mm, " +
            nPages + " trang / " + plates.length + " bản"
        );
        return doc;
    }

    var feilinDoc = null;
    try {
        feilinDoc = runFeilin(pending);
    } catch (eRun) {
        alert("Không dàn được tem Feilin.\n" + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

    if (feilinDoc) {
        applyMmUnits(feilinDoc);
        try { app.redraw(); } catch (eRd) {}
    }

})();
