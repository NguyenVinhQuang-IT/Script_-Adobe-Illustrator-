#target illustrator
/*
    Thêm chữ vào giữa các ô vuông
    Adobe Illustrator ExtendScript

    Chọn 1 group lưới hoặc nhiều ô.
    Ô vuông không bị sửa — chỉ thêm text frame vào tâm mỗi ô.

    Chế độ 1: cùng nội dung mọi ô (tem thử nghiệm) — layer TemThuNghiem.
    Chế độ 2: đánh số phân cuộn — chữ 测试标 / Tem thử nghiệm trên layer TemThuNghiem,
              số phân cuộn trên layer PhanCuon (hai text frame riêng, xếp chồng giữa ô).
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var TEXT_NAME = "TemThuNghiem";
    var TEXT_LAYER_NAME = "TemThuNghiem";
    var ROLL_NAME = "PhanCuon";
    var ROLL_LAYER_NAME = "PhanCuon";
    var DEFAULT_TEXT = "测试标\rTem thử nghiệm";
    var ROLL_NUM_SCALE = 3;

    //===========================================
    // HELPERS
    //===========================================

    function mmToPt(v) {
        try { return new UnitValue(v, "mm").as("pt"); }
        catch (e) { return v * MM_FALLBACK; }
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

    function getDirectChildren(group) {
        var out = [];
        var items = group.pageItems;
        for (var i = 0; i < items.length; i++) {
            try {
                if (items[i].parent === group) out.push(items[i]);
            } catch (e) {}
        }
        return out;
    }

    function selectionToArray(sel) {
        var out = [];
        for (var i = 0; i < sel.length; i++) out.push(sel[i]);
        return out;
    }

    function isGuideItem(item) {
        try { if (item.guides) return true; } catch (e) {}
        return false;
    }

    function isHiddenOrLocked(item) {
        try {
            if (item.hidden || item.locked) return true;
            if (item.layer && (!item.layer.visible || item.layer.locked)) return true;
        } catch (e) {}
        return false;
    }

    function isNamedCropMark(item) {
        var nm = "";
        try { nm = item.name || ""; } catch (e) {}
        return nm === "CropMarks" || nm === "CropMark" || nm === TEXT_NAME || nm === ROLL_NAME;
    }

    function deselectAll(doc) {
        try { doc.selection = null; } catch (e) {}
        try { app.executeMenuCommand("deselectall"); } catch (e2) {}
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

    function bringLayerToFront(doc, layer) {
        try {
            if (doc.layers.length && doc.layers[0] !== layer) {
                layer.move(doc.layers[0], ElementPlacement.PLACEBEFORE);
            }
        } catch (e) {
            try { layer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (e2) {}
        }
    }

    function makeBlack() {
        var cs;
        try { cs = app.activeDocument.documentColorSpace; }
        catch (e) { cs = DocumentColorSpace.CMYK; }
        if (cs === DocumentColorSpace.RGB) {
            var r = new RGBColor();
            r.red = 0; r.green = 0; r.blue = 0;
            return r;
        }
        var c = new CMYKColor();
        c.cyan = 0; c.magenta = 0; c.yellow = 0; c.black = 100;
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

    function pickFonts() {
        var cjk = findFontByNames([
            "MicrosoftYaHei",
            "MicrosoftYaHei-Bold",
            "MicrosoftJhengHeiRegular",
            "SourceHanSansSC-Regular",
            "SourceHanSansCN-Regular",
            "NotoSansCJKsc-Regular",
            "SimHei",
            "SimSun",
            "NSimSun",
            "STXihei",
            "STHeiti",
            "AdobeFanHeitiStd-Bold",
            "ArialUnicodeMS"
        ]);
        var lat = findFontByNames([
            "ArialMT",
            "Arial-BoldMT",
            "Calibri",
            "Tahoma",
            "TimesNewRomanPSMT",
            "MyriadPro-Regular",
            "MinionPro-Regular",
            "ArialUnicodeMS",
            "MicrosoftYaHei"
        ]);
        if (!cjk) cjk = lat;
        if (!lat) lat = cjk;
        if (!cjk) {
            try { cjk = app.textFonts[0]; lat = cjk; }
            catch (e) {}
        }
        return { cjk: cjk, lat: lat };
    }

    function isOwnLayerName(name) {
        return name === "CropMarks" || name === "TenFile" ||
            name === TEXT_LAYER_NAME || name === ROLL_LAYER_NAME;
    }

    function isCellItem(item) {
        if (!item) return false;
        if (isGuideItem(item) || isHiddenOrLocked(item)) return false;
        if (item.typename === "TextFrame") return false;
        if (isNamedCropMark(item)) return false;
        try {
            if (item.layer && isOwnLayerName(item.layer.name)) return false;
        } catch (e) {}
        return true;
    }

    function collectCells(doc) {
        if (!doc.selection || doc.selection.length === 0) return { cells: [], wrapper: null };

        var wrapper = null;
        var raw;
        if (doc.selection.length === 1 && doc.selection[0].typename === "GroupItem") {
            wrapper = doc.selection[0];
            raw = getDirectChildren(wrapper);
        } else {
            raw = selectionToArray(doc.selection);
        }

        var cells = [];
        for (var i = 0; i < raw.length; i++) {
            if (isCellItem(raw[i])) cells.push(raw[i]);
        }
        return { cells: cells, wrapper: wrapper };
    }

    function removeNamedText(item, name) {
        if (!item) return;
        if (!name) name = TEXT_NAME;
        if (item.typename === "TextFrame") {
            var nm = "";
            try { nm = item.name || ""; } catch (e) {}
            if (nm === name) {
                try { item.remove(); } catch (e2) {}
            }
            return;
        }
        if (item.typename !== "GroupItem") return;
        var kids = getDirectChildren(item);
        for (var i = kids.length - 1; i >= 0; i--) {
            removeNamedText(kids[i], name);
        }
    }

    function removeNamedTextOnLayer(layer, name) {
        if (!layer) return;
        var kids = [];
        var items = layer.pageItems;
        var i;
        for (i = 0; i < items.length; i++) {
            try {
                if (items[i].parent === layer) kids.push(items[i]);
            } catch (e) {}
        }
        for (i = kids.length - 1; i >= 0; i--) {
            removeNamedText(kids[i], name);
        }
    }

    function normalizeContents(raw) {
        var s = String(raw).replace(/\r\n/g, "\r").replace(/\n/g, "\r");
        s = s.replace(/^\s+|\s+$/g, "");
        return s;
    }

    function countLines(s) {
        if (!s) return 1;
        return s.split("\r").length;
    }

    function clusterValues(values, tol) {
        if (!values.length) return [];
        var sorted = values.slice(0);
        sorted.sort(function (a, b) { return a - b; });
        var clusters = [];
        var sum = sorted[0];
        var n = 1;
        var i;
        for (i = 1; i < sorted.length; i++) {
            if (sorted[i] - sorted[i - 1] > tol) {
                clusters.push(sum / n);
                sum = sorted[i];
                n = 1;
            } else {
                sum += sorted[i];
                n++;
            }
        }
        clusters.push(sum / n);
        return clusters;
    }

    function nearestIndex(value, clusters) {
        var best = 0;
        var bestD = Math.abs(value - clusters[0]);
        var i, d;
        for (i = 1; i < clusters.length; i++) {
            d = Math.abs(value - clusters[i]);
            if (d < bestD) {
                bestD = d;
                best = i;
            }
        }
        return best;
    }

    function analyzeGrid(cells) {
        var xs = [];
        var ys = [];
        var minW = Infinity;
        var minH = Infinity;
        var i, b, w, h;
        for (i = 0; i < cells.length; i++) {
            try { b = cells[i].geometricBounds; }
            catch (e) { continue; }
            w = b[2] - b[0];
            h = b[1] - b[3];
            if (w <= 0.5 || h <= 0.5) continue;
            xs.push((b[0] + b[2]) / 2);
            ys.push((b[1] + b[3]) / 2);
            if (w < minW) minW = w;
            if (h < minH) minH = h;
        }
        if (!xs.length) return { cols: [], rows: [], ok: false };
        if (minW === Infinity) minW = mmToPt(10);
        if (minH === Infinity) minH = mmToPt(10);
        var tolX = Math.max(mmToPt(0.8), minW * 0.4);
        var tolY = Math.max(mmToPt(0.8), minH * 0.4);
        return {
            cols: clusterValues(xs, tolX),
            rows: clusterValues(ys, tolY),
            ok: true
        };
    }

    function cellNumber(cell, grid, byColumn, startNum) {
        var b;
        try { b = cell.geometricBounds; }
        catch (e) { return startNum; }
        var x = (b[0] + b[2]) / 2;
        var y = (b[1] + b[3]) / 2;
        var idx;
        if (byColumn) {
            idx = nearestIndex(x, grid.cols);
        } else {
            // Hàng trên → dưới: Y lớn hơn ở trên (document coords).
            idx = grid.rows.length - 1 - nearestIndex(y, grid.rows);
        }
        return startNum + idx;
    }

    function applyType(tf, contents, fonts, sizePt, fill, lastLineScale) {
        tf.contents = contents;
        var tr = tf.textRange;
        tr.characterAttributes.size = sizePt;
        tr.characterAttributes.autoLeading = false;
        tr.characterAttributes.leading = sizePt * 1.2;
        tr.characterAttributes.horizontalScale = 100;
        tr.characterAttributes.verticalScale = 100;
        tr.characterAttributes.fillColor = fill;
        try { tr.characterAttributes.strokeColor = new NoColor(); } catch (eS) {}
        try { tr.characterAttributes.strokeWeight = 0; } catch (eW) {}
        tr.paragraphAttributes.justification = Justification.CENTER;

        if (fonts && fonts.cjk) {
            try { tr.characterAttributes.textFont = fonts.cjk; } catch (eF) {}
        }
        try {
            if (fonts) {
                var pCount = tf.paragraphs.length;
                var p;
                for (p = 0; p < pCount; p++) {
                    if (p === 0 && fonts.cjk) tf.paragraphs[p].characterAttributes.textFont = fonts.cjk;
                    else if (fonts.lat) tf.paragraphs[p].characterAttributes.textFont = fonts.lat;
                }
            }
        } catch (eP) {}

        var scale = lastLineScale && lastLineScale > 1 ? lastLineScale : 1;
        if (scale > 1) {
            try {
                var last = tf.paragraphs[tf.paragraphs.length - 1];
                var numSize = sizePt * scale;
                last.characterAttributes.size = numSize;
                last.characterAttributes.autoLeading = false;
                last.characterAttributes.leading = numSize * 1.2;
            } catch (eL) {}
        }
    }

    function centerInBounds(item, cellBounds) {
        var b = item.geometricBounds;
        var ix = (b[0] + b[2]) / 2;
        var iy = (b[1] + b[3]) / 2;
        var cx = (cellBounds[0] + cellBounds[2]) / 2;
        var cy = (cellBounds[1] + cellBounds[3]) / 2;
        item.translate(cx - ix, cy - iy);
    }

    function textSize(item) {
        var b = item.geometricBounds;
        return {
            w: b[2] - b[0],
            h: b[1] - b[3]
        };
    }

    function fitAndCenter(tf, cellBounds, contents, fonts, fill, fixedSize, sizeRatio, lastLineScale) {
        var cellW = cellBounds[2] - cellBounds[0];
        var cellH = cellBounds[1] - cellBounds[3];
        var pad = Math.max(mmToPt(1.2), Math.min(cellW, cellH) * 0.1);
        var maxW = Math.max(cellW - pad * 2, 2);
        var maxH = Math.max(cellH - pad * 2, 2);
        var lines = countLines(contents);
        var ratio = sizeRatio && sizeRatio > 0 ? sizeRatio : 0.22;
        var scale = lastLineScale && lastLineScale > 1 ? lastLineScale : 1;
        var lineWeight = scale > 1 ? ((lines - 1) + scale) : lines;

        var size;
        if (fixedSize && fixedSize > 0) {
            size = fixedSize;
            applyType(tf, contents, fonts, size, fill, scale);
        } else {
            size = Math.min(cellW, cellH) * ratio;
            var byHeight = (maxH / (lineWeight * 1.25));
            if (byHeight < size) size = byHeight;
            if (size > 72) size = 72;
            if (size < 4) size = 4;

            applyType(tf, contents, fonts, size, fill, scale);
            var guard = 0;
            var sz;
            while (guard++ < 80) {
                sz = textSize(tf);
                if (sz.w <= maxW + 0.2 && sz.h <= maxH + 0.2) break;
                size -= 0.5;
                if (size < 4) {
                    size = 4;
                    applyType(tf, contents, fonts, size, fill, scale);
                    break;
                }
                applyType(tf, contents, fonts, size, fill, scale);
            }
        }

        centerInBounds(tf, cellBounds);
        return size;
    }

    function stackVerticallyCentered(topItem, bottomItem, cellBounds, gap) {
        if (!gap) gap = 0;
        var tb = topItem.geometricBounds;
        var bb = bottomItem.geometricBounds;
        var th = tb[1] - tb[3];
        var totalH = th + gap + (bb[1] - bb[3]);
        var cx = (cellBounds[0] + cellBounds[2]) / 2;
        var cy = (cellBounds[1] + cellBounds[3]) / 2;
        var groupTop = cy + totalH / 2;
        topItem.translate(cx - (tb[0] + tb[2]) / 2, groupTop - tb[1]);
        bottomItem.translate(cx - (bb[0] + bb[2]) / 2, groupTop - th - gap - bb[1]);
    }

    function fitStackedPair(labelTf, numTf, cellBounds, labelContents, numContents, fonts, fill, fixedSize, sizeRatio) {
        var cellW = cellBounds[2] - cellBounds[0];
        var cellH = cellBounds[1] - cellBounds[3];
        var pad = Math.max(mmToPt(1.2), Math.min(cellW, cellH) * 0.1);
        var maxW = Math.max(cellW - pad * 2, 2);
        var maxH = Math.max(cellH - pad * 2, 2);
        var labelLines = countLines(labelContents);
        var scale = ROLL_NUM_SCALE;
        var lineWeight = labelLines + scale;
        var ratio = sizeRatio && sizeRatio > 0 ? sizeRatio : 0.22;
        var latFont = fonts && fonts.lat ? fonts.lat : (fonts ? fonts.cjk : null);
        var numFonts = { cjk: latFont, lat: latFont };

        function applyBoth(sz) {
            applyType(labelTf, labelContents, fonts, sz, fill, 1);
            applyType(numTf, numContents, numFonts, sz * scale, fill, 1);
        }

        var size;
        if (fixedSize && fixedSize > 0) {
            size = fixedSize;
            applyBoth(size);
        } else {
            size = Math.min(cellW, cellH) * ratio;
            var byHeight = (maxH / (lineWeight * 1.25));
            if (byHeight < size) size = byHeight;
            if (size > 72) size = 72;
            if (size < 4) size = 4;

            applyBoth(size);
            var guard = 0;
            var ls, ns, w, h;
            while (guard++ < 80) {
                ls = textSize(labelTf);
                ns = textSize(numTf);
                w = Math.max(ls.w, ns.w);
                h = ls.h + ns.h;
                if (w <= maxW + 0.2 && h <= maxH + 0.2) break;
                size -= 0.5;
                if (size < 4) {
                    size = 4;
                    applyBoth(size);
                    break;
                }
                applyBoth(size);
            }
        }

        stackVerticallyCentered(labelTf, numTf, cellBounds, 0);
        return size;
    }

    function clearNamedInSelection(name, wrapper, cells) {
        if (wrapper) removeNamedText(wrapper, name);
        else {
            var r;
            for (r = 0; r < cells.length; r++) removeNamedText(cells[r], name);
        }
    }

    //===========================================
    // GIAO DIỆN
    //===========================================

    var preview = collectCells(app.activeDocument);
    if (preview.cells.length === 0) {
        alert("Hãy chọn 1 group lưới hoặc nhiều ô vuông.");
        return;
    }

    var previewGrid = analyzeGrid(preview.cells);
    var gridNote = "";
    if (previewGrid.ok) {
        gridNote = " — " + previewGrid.rows.length + " hàng × " + previewGrid.cols.length + " cột";
    }

    var dlg = new Window("dialog", "Thêm chữ / đánh số ô");
    dlg.alignChildren = "fill";
    dlg.spacing = 8;
    dlg.margins = 12;
    dlg.preferredSize.width = 400;

    var info = dlg.add("statictext", undefined, preview.wrapper
        ? ("Group lưới — " + preview.cells.length + " ô" + gridNote + ".\nÔ vuông không bị sửa.")
        : ("Selection — " + preview.cells.length + " ô" + gridNote + ".\nÔ vuông không bị sửa."),
        { multiline: true });
    info.preferredSize = [370, 36];

    var pMode = dlg.add("panel", undefined, "Chế độ");
    pMode.alignChildren = "left";
    pMode.margins = 10;
    var rbText = pMode.add("radiobutton", undefined, "Nội dung cố định (mọi ô cùng chữ)");
    var rbRoll = pMode.add("radiobutton", undefined, "Đánh số phân cuộn (tem thử nghiệm + số theo cột)");
    rbText.value = true;

    var pText = dlg.add("panel", undefined, "Nội dung (mỗi dòng một hàng)");
    pText.alignChildren = "fill";
    pText.margins = 10;
    var edtText = pText.add("edittext", undefined, "测试标\nTem thử nghiệm", { multiline: true, scrolling: true });
    edtText.preferredSize = [360, 70];

    var pRoll = dlg.add("panel", undefined, "Phân cuộn");
    pRoll.alignChildren = "fill";
    pRoll.margins = 10;

    var rStart = pRoll.add("group");
    rStart.alignment = ["fill", "top"];
    rStart.add("statictext", undefined, "Số bắt đầu:");
    var edtStart = rStart.add("edittext", undefined, "1");
    edtStart.characters = 6;

    var rDir = pRoll.add("group");
    rDir.alignment = ["fill", "top"];
    rDir.add("statictext", undefined, "Hướng:");
    var ddDir = rDir.add("dropdownlist", undefined, [
        "Theo cột — trái → phải (mỗi cột một số)",
        "Theo hàng — trên → dưới (mỗi hàng một số)"
    ]);
    ddDir.selection = 0;

    var rollNote = pRoll.add("statictext", undefined, "Mỗi ô luôn có:\n测试标\nTem thử nghiệm\nkèm số phân cuộn ở dòng dưới (cỡ chữ gấp 3 lần).\nChữ: layer TemThuNghiem — Số: layer PhanCuon.", { multiline: true });
    rollNote.preferredSize = [360, 72];

    var pOpt = dlg.add("panel", undefined, "Chữ");
    pOpt.alignChildren = "fill";
    pOpt.margins = 10;

    var r1 = pOpt.add("group");
    r1.alignment = ["fill", "top"];
    r1.add("statictext", undefined, "Cỡ chữ (pt):");
    var edtSize = r1.add("edittext", undefined, "");
    edtSize.characters = 8;
    r1.add("statictext", undefined, "Để trống = tự động vừa ô");

    var chkReplace = pOpt.add("checkbox", undefined, "Ghi đè chữ đã thêm trước đó (TemThuNghiem)");
    chkReplace.value = true;

    var btn = dlg.add("group");
    btn.alignment = "center";
    var okBtn = btn.add("button", undefined, "Thêm chữ", { name: "ok" });
    btn.add("button", undefined, "Hủy", { name: "cancel" });
    dlg.defaultElement = okBtn;

    function syncMode() {
        var isText = rbText.value;
        pText.enabled = isText;
        pRoll.enabled = !isText;
        okBtn.text = isText ? "Thêm chữ" : "Đánh số";
        chkReplace.text = isText
            ? "Ghi đè chữ đã thêm trước đó (TemThuNghiem)"
            : "Ghi đè chữ (TemThuNghiem) và số (PhanCuon) đã thêm trước đó";
    }
    rbText.onClick = syncMode;
    rbRoll.onClick = syncMode;
    syncMode();

    if (dlg.show() !== 1) return;

    var isRoll = rbRoll.value;
    var contents = "";
    var startNum = 1;
    var byColumn = true;
    var sizeRatio = 0.22;

    if (isRoll) {
        startNum = parseNum(edtStart.text, false);
        if (isNaN(startNum) || startNum !== Math.floor(startNum)) {
            alert("Số bắt đầu không hợp lệ (cần số nguyên ≥ 0).");
            return;
        }
        byColumn = !(ddDir.selection && ddDir.selection.index === 1);
        sizeRatio = 0.22;
    } else {
        contents = normalizeContents(edtText.text);
        if (!contents) {
            alert("Nội dung chữ trống.");
            return;
        }
    }

    var sizeRaw = trimStr(edtSize.text);
    var fixedSize = 0;
    if (sizeRaw !== "") {
        fixedSize = parseNum(sizeRaw, false);
        if (isNaN(fixedSize) || fixedSize <= 0) {
            alert("Cỡ chữ không hợp lệ.");
            return;
        }
    }

    var replaceOld = chkReplace.value;

    //===========================================
    // CHẠY
    //===========================================

    var oldCS = null;
    try {
        oldCS = app.coordinateSystem;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    } catch (eCS) {}

    try {
        var doc = app.activeDocument;
        var pack = collectCells(doc);
        var cells = pack.cells;
        var wrapper = pack.wrapper;

        if (!cells.length) {
            alert("Không còn ô hợp lệ để thêm chữ.");
            return;
        }

        var grid = null;
        if (isRoll) {
            grid = analyzeGrid(cells);
            if (!grid.ok || (byColumn && !grid.cols.length) || (!byColumn && !grid.rows.length)) {
                alert("Không phân được hàng/cột để đánh số.");
                return;
            }
        }

        var fonts = pickFonts();
        var useFonts = fonts;
        var fill = makeBlack();
        var textLayer = getOrCreateLayer(doc, TEXT_LAYER_NAME);
        var numLayer = null;
        bringLayerToFront(doc, textLayer);
        if (isRoll) {
            numLayer = getOrCreateLayer(doc, ROLL_LAYER_NAME);
            bringLayerToFront(doc, numLayer);
        }

        deselectAll(doc);

        if (replaceOld) {
            removeNamedTextOnLayer(textLayer, TEXT_NAME);
            clearNamedInSelection(TEXT_NAME, wrapper, cells);
            if (isRoll && numLayer) {
                removeNamedTextOnLayer(numLayer, ROLL_NAME);
                clearNamedInSelection(ROLL_NAME, wrapper, cells);
            }
        }

        var prog = null;
        if (cells.length >= 40) {
            prog = new Window("palette", isRoll ? "Đang đánh số..." : "Đang thêm chữ...");
            prog.alignChildren = "fill";
            prog.pb = prog.add("progressbar", undefined, 0, cells.length);
            prog.pb.preferredSize.width = 260;
            prog.st = prog.add("statictext", undefined, "0 / " + cells.length);
            prog.show();
        }

        var added = 0;
        var skipped = 0;
        var lastSize = 0;
        var minNum = null;
        var maxNum = null;
        var i, cell, gb, tf, tfNum, cellW, cellH, cellText, n;

        for (i = 0; i < cells.length; i++) {
            cell = cells[i];
            try { gb = cell.geometricBounds; }
            catch (eB) { skipped++; continue; }

            cellW = gb[2] - gb[0];
            cellH = gb[1] - gb[3];
            if (cellW <= 0.5 || cellH <= 0.5) { skipped++; continue; }

            if (isRoll) {
                n = cellNumber(cell, grid, byColumn, startNum);
                if (minNum === null || n < minNum) minNum = n;
                if (maxNum === null || n > maxNum) maxNum = n;

                try {
                    tf = textLayer.textFrames.add();
                } catch (eAdd) {
                    skipped++;
                    continue;
                }
                try {
                    tfNum = numLayer.textFrames.add();
                } catch (eAdd2) {
                    try { tf.remove(); } catch (eRm) {}
                    skipped++;
                    continue;
                }

                tf.name = TEXT_NAME;
                tfNum.name = ROLL_NAME;
                lastSize = fitStackedPair(tf, tfNum, gb, DEFAULT_TEXT, String(n), useFonts, fill, fixedSize, sizeRatio);
                added++;
            } else {
                cellText = contents;
                try {
                    tf = textLayer.textFrames.add();
                } catch (eAdd) {
                    skipped++;
                    continue;
                }
                tf.name = TEXT_NAME;
                lastSize = fitAndCenter(tf, gb, cellText, useFonts, fill, fixedSize, sizeRatio, 1);
                added++;
            }

            if (prog && (added % 4 === 0 || i === cells.length - 1)) {
                prog.pb.value = i + 1;
                prog.st.text = (i + 1) + " / " + cells.length;
                prog.update();
            }
        }

        if (prog) prog.close();

        if (wrapper) {
            try { doc.selection = [wrapper]; } catch (eSel) {}
        } else {
            try { doc.selection = cells; } catch (eSel2) {}
        }

        app.redraw();

        var fontNote = "";
        try {
            if (useFonts.cjk) fontNote = "\nFont: " + useFonts.cjk.name;
            if (useFonts.lat && useFonts.cjk && useFonts.lat.name !== useFonts.cjk.name) {
                fontNote += " / " + useFonts.lat.name;
            }
        } catch (eN) {}

        var summary;
        if (isRoll) {
            summary = "Đã đánh số " + added + " ô.";
            summary += "\nChữ: layer " + TEXT_LAYER_NAME + " — Số: layer " + ROLL_LAYER_NAME + ".";
            if (byColumn) summary += "\n" + grid.cols.length + " cột, số " + minNum + " → " + maxNum + " (lặp theo hàng).";
            else summary += "\n" + grid.rows.length + " hàng, số " + minNum + " → " + maxNum + " (lặp theo cột).";
        } else {
            summary = "Đã thêm chữ vào " + added + " ô trên layer " + TEXT_LAYER_NAME + ".";
        }

        alert(
            summary +
            (skipped ? ("\nBỏ qua " + skipped + " đối tượng.") : "") +
            (fixedSize ? "" : (isRoll
                ? ("\nCỡ tem ≈ " + Math.round(lastSize * 10) / 10 + " pt, cỡ số ≈ " + Math.round(lastSize * ROLL_NUM_SCALE * 10) / 10 + " pt")
                : ("\nCỡ chữ tự động ≈ " + Math.round(lastSize * 10) / 10 + " pt"))) +
            fontNote
        );
    } catch (eRun) {
        alert("Lỗi khi chạy: " + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

})();
