#target illustrator
/*
    Copy & Crop Mark Tool v2
    Adobe Illustrator ExtendScript

    Cải thiện từ ExtendScript(copy đối tượng).jsx
    - Copy + Crop Mark: một lần chạy copy lưới rồi vẽ crop mark
    - Chỉ copy / Chỉ crop mark / Đếm số lượng: chạy riêng
    - Copy: không phá group gốc nếu đã là group; mỗi ô copy là 1 group
    - Crop mark: chọn 1 group HOẶC nhiều đối tượng; chỉ lấy con trực tiếp
    - Mark nằm trên layer riêng, gom 1 group, xóa mark cũ
    - Copy vừa artboard đang dùng, căn giữa lưới trên sheet
    - Nhớ thông số lần chạy trước
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "CopyCropMarkTool_v2.ini";

    //===========================================
    // HELPERS
    //===========================================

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

    function parseInt10(text) {
        var n = parseInt(trimStr(text), 10);
        if (isNaN(n)) return NaN;
        return n;
    }

    function fmtMm(pt) {
        return round2(ptToMm(pt)) + " mm";
    }

    function itemBounds(item, useVisible) {
        return useVisible ? item.visibleBounds : item.geometricBounds;
    }

    function unionBounds(items, useVisible) {
        var L = Infinity, T = -Infinity, R = -Infinity, B = Infinity;
        var n = 0;
        for (var i = 0; i < items.length; i++) {
            var b;
            try { b = itemBounds(items[i], useVisible); }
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

    function getTopLevelPageItems(doc) {
        var out = [];
        for (var li = 0; li < doc.layers.length; li++) {
            var layer = doc.layers[li];
            if (!layer.visible || layer.locked) continue;
            var items = layer.pageItems;
            for (var i = 0; i < items.length; i++) {
                try {
                    if (items[i].parent === layer) out.push(items[i]);
                } catch (e) {}
            }
        }
        return out;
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

    function findArtworkLayer(doc, skipLayer) {
        var i, layer;
        for (i = 0; i < doc.layers.length; i++) {
            layer = doc.layers[i];
            if (skipLayer && layer === skipLayer) continue;
            if (layer.name === "CropMarks" || layer.name === "TenFile") continue;
            if (layer.locked || !layer.visible) continue;
            return layer;
        }
        return skipLayer || doc.activeLayer;
    }

    function isNamedCropMark(item) {
        var nm = "";
        try { nm = item.name || ""; } catch (e) {}
        return nm === "CropMarks" || nm === "CropMark";
    }

    function selectionToArray(sel) {
        var out = [];
        for (var i = 0; i < sel.length; i++) out.push(sel[i]);
        return out;
    }

    function getSelectionSize(useVisible) {
        var doc = app.activeDocument;
        if (!doc.selection || doc.selection.length === 0) return null;
        var b = unionBounds(selectionToArray(doc.selection), useVisible);
        if (!b) return null;
        var w = b[2] - b[0];
        var h = b[1] - b[3];
        if (w <= 0 || h <= 0) return null;
        return { w: w, h: h, bounds: b };
    }

    function getActiveArtboardRect(doc) {
        return doc.artboards[doc.artboards.getActiveArtboardIndex()].artboardRect;
    }

    function artboardRectOfSize(wMm, hMm, fromRect) {
        var w = mmToPt(wMm);
        var h = mmToPt(hMm);
        var L = fromRect ? fromRect[0] : 0;
        var T = fromRect ? fromRect[1] : h;
        return [L, T, L + w, T - h];
    }

    function applyArtboardSize(doc, wMm, hMm) {
        var ab = doc.artboards[doc.artboards.getActiveArtboardIndex()];
        ab.artboardRect = artboardRectOfSize(wMm, hMm, ab.artboardRect);
    }

    function readArtboardSize() {
        var w = parseNum(edtAbW.text, false);
        var h = parseNum(edtAbH.text, false);
        if (isNaN(w) || isNaN(h) || w <= 0 || h <= 0) return null;
        return { w: w, h: h };
    }

    function getTargetArtboardRect(doc) {
        var sz = readArtboardSize();
        var cur = getActiveArtboardRect(doc);
        if (!sz) return cur;
        return artboardRectOfSize(sz.w, sz.h, cur);
    }

    // Số cột/hàng tối đa: n * size + (n-1) * gap <= artboard - 2 * pad (chừa crop mark trong trang)
    function computeFitGrid(itemW, itemH, gapH, gapV, abRect, padLR, padTB) {
        if (typeof padLR !== "number" || isNaN(padLR) || padLR < 0) padLR = 0;
        if (typeof padTB !== "number" || isNaN(padTB) || padTB < 0) padTB = 0;
        var abW = abRect[2] - abRect[0];
        var abH = abRect[1] - abRect[3];
        var availW = abW - 2 * padLR;
        var availH = abH - 2 * padTB;
        var cols = 0;
        var rows = 0;
        var stepH = itemW + gapH;
        var stepV = itemH + gapV;

        if (availW > 0 && itemW <= availW + 0.001 && stepH > 0.001) {
            cols = Math.floor((availW + gapH + 0.001) / stepH);
        }
        if (availH > 0 && itemH <= availH + 0.001 && stepV > 0.001) {
            rows = Math.floor((availH + gapV + 0.001) / stepV);
        }
        if (cols < 0) cols = 0;
        if (rows < 0) rows = 0;

        return {
            cols: cols,
            rows: rows,
            gridW: cols > 0 ? (cols * itemW + (cols - 1) * gapH) : 0,
            gridH: rows > 0 ? (rows * itemH + (rows - 1) * gapV) : 0,
            abW: abW,
            abH: abH,
            availW: availW,
            availH: availH
        };
    }

    // Lề tối thiểu mỗi bên khi tính vừa artboard: cách object + độ dài nét
    // (đảm bảo nét crop mark nằm gọn trong trang, không trừ thêm "Cách artboard" gây hụt con).
    function cropPadPt(gapSubLR, hLine, gapSubTB, vLine) {
        var lr = 0;
        var tb = 0;
        if (!isNaN(gapSubLR) && !isNaN(hLine)) {
            lr = mmToPt(gapSubLR + hLine);
        }
        if (!isNaN(gapSubTB) && !isNaN(vLine)) {
            tb = mmToPt(gapSubTB + vLine);
        }
        if (lr < 0) lr = 0;
        if (tb < 0) tb = 0;
        return { lr: lr, tb: tb };
    }

    function showInfo(title, msg) {
        var d = new Window("dialog", title);
        d.alignChildren = "fill";
        var t = d.add("edittext", undefined, msg, { multiline: true, readonly: true });
        t.preferredSize = [340, 140];
        var g = d.add("group");
        g.alignment = "center";
        g.add("button", undefined, "OK", { name: "ok" });
        d.show();
    }

    function copyDoneMessage(prefix, cols, rows) {
        return prefix +
            "Chiều ngang: " + cols + " con\n" +
            "Chiều dọc: " + rows + " con\n" +
            "Tổng: " + (cols * rows) + " con";
    }

    //===========================================
    // LƯU / ĐỌC THÔNG SỐ
    //===========================================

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
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i];
                var p = line.indexOf("=");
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
            for (var k in o) {
                if (o.hasOwnProperty(k)) f.writeln(k + "=" + o[k]);
            }
            f.close();
        } catch (e) {}
    }

    function sv(map, key, def) {
        if (map[key] === undefined || map[key] === null || map[key] === "") return def;
        return map[key];
    }

    var saved = loadSettings();

    //===========================================
    // GIAO DIỆN
    //===========================================

    var w = new Window("dialog", "Copy & Crop Mark Tool v2");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 430;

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

    var pCopy = w.add("panel", undefined, "Copy lưới");
    pCopy.alignChildren = "fill";
    pCopy.margins = 10;
    pCopy.spacing = 6;

    var pMode = addRow(pCopy);
    var rbManual = pMode.add("radiobutton", undefined, "Nhập số lượng");
    var rbFit = pMode.add("radiobutton", undefined, "Vừa artboard (căn giữa)");
    rbFit.value = true;

    var rH = addRow(pCopy);
    var edtCountH = addField(rH, "Số ngang:", sv(saved, "countH", "5"), 70);
    var edtGapH = addField(rH, "Khoảng cách (mm):", sv(saved, "gapH", "3"), 110);

    var rV = addRow(pCopy);
    var edtCountV = addField(rV, "Số dọc:", sv(saved, "countV", "0"), 70);
    var edtGapV = addField(rV, "Khoảng cách (mm):", sv(saved, "gapV", "3"), 110);

    var rAB = addRow(pCopy);
    var edtAbW = addField(rAB, "Artboard rộng (mm):", sv(saved, "abW", "310"), 130);
    var edtAbH = addField(rAB, "dài:", sv(saved, "abH", "420"), 40);

    var copyInfo = pCopy.add("statictext", undefined, "", { multiline: true });
    copyInfo.preferredSize = [400, 36];

    function updateCopyInfo() {
        if (rbFit.value) {
            var gapH = parseNum(edtGapH.text, true);
            var gapV = parseNum(edtGapV.text, true);
            if (isNaN(gapH) || isNaN(gapV)) {
                copyInfo.text = "Khoảng cách không hợp lệ.";
                return;
            }
            var size = getSelectionSize(false);
            if (!size) {
                copyInfo.text = "Hãy chọn đối tượng để xem lưới vừa artboard.";
                return;
            }
            var gapHpt = mmToPt(gapH);
            var gapVpt = mmToPt(gapV);
            if (size.w + gapHpt <= 0.001 || size.h + gapVpt <= 0.001) {
                copyInfo.text = "Khoảng cách âm quá lớn, không tính được số bản.";
                return;
            }
            var pad = getCropFitPadPt();
            if (!readArtboardSize()) {
                copyInfo.text = "Kích thước artboard không hợp lệ.";
                return;
            }
            var fit = computeFitGrid(
                size.w, size.h, gapHpt, gapVpt,
                getTargetArtboardRect(app.activeDocument),
                pad.lr, pad.tb
            );
            if (fit.cols < 1 || fit.rows < 1) {
                copyInfo.text = "Không vừa artboard. Object " +
                    fmtMm(size.w) + " × " + fmtMm(size.h) +
                    "  |  Artboard " + fmtMm(fit.abW) + " × " + fmtMm(fit.abH);
                return;
            }
            var extraH = (fit.abW - fit.gridW) / 2;
            var extraV = (fit.abH - fit.gridH) / 2;
            copyInfo.text = "Artboard " + fmtMm(fit.abW) + " × " + fmtMm(fit.abH) +
                "  |  Object " + fmtMm(size.w) + " × " + fmtMm(size.h) + "\n" +
                "Lưới " + fit.cols + " × " + fit.rows + " = " + (fit.cols * fit.rows) +
                "  |  Lề còn lại H/V: " + fmtMm(extraH) + " / " + fmtMm(extraV);
            return;
        }

        var h = parseInt10(edtCountH.text);
        var v = parseInt10(edtCountV.text);
        if (isNaN(h) || h < 0 || isNaN(v) || v < 0) {
            copyInfo.text = "Số lượng không hợp lệ.";
            return;
        }
        var cols = h + 1;
        var rows = v + 1;
        var total = cols * rows;
        copyInfo.text = "Lưới " + cols + " × " + rows +
            "  |  Tạo thêm " + (total - 1) + " bản  |  Tổng " + total + " đơn vị";
    }

    function syncCopyMode() {
        var fit = rbFit.value;
        edtCountH.enabled = !fit;
        edtCountV.enabled = !fit;
        updateCopyInfo();
    }

    edtCountH.onChanging = updateCopyInfo;
    edtCountV.onChanging = updateCopyInfo;
    edtGapH.onChanging = updateCopyInfo;
    edtGapV.onChanging = updateCopyInfo;
    edtAbW.onChanging = updateCopyInfo;
    edtAbH.onChanging = updateCopyInfo;
    rbManual.onClick = syncCopyMode;
    rbFit.onClick = syncCopyMode;

    var pCrop = w.add("panel", undefined, "Crop mark (mm)");
    pCrop.alignChildren = "fill";
    pCrop.margins = 10;
    pCrop.spacing = 6;

    var rC1 = addRow(pCrop);
    var edtVLine = addField(rC1, "Nét dọc:", sv(saved, "vLine", "5"), 70);
    var edtHLine = addField(rC1, "Nét ngang:", sv(saved, "hLine", "5"), 80);
    var edtStroke = addField(rC1, "Dày:", sv(saved, "stroke", "0.2"), 40);

    var rC2 = addRow(pCrop);
    var edtGapSubTB = addField(rC2, "Cách object  trên/dưới:", sv(saved, "gapSubTB", "3"), 140);
    var edtGapSubLR = addField(rC2, "trái/phải:", sv(saved, "gapSubLR", "3"), 70);

    var rC3 = addRow(pCrop);
    var edtGapEdgeTB = addField(rC3, "Cách artboard trên/dưới:", sv(saved, "gapEdgeTB", "5.5"), 140);
    var edtGapEdgeLR = addField(rC3, "trái/phải:", sv(saved, "gapEdgeLR", "1"), 70);

    var rC4 = addRow(pCrop);
    var chkResizeAB = rC4.add("checkbox", undefined, "Chỉnh lại artboard (khi Chỉ crop mark)");
    chkResizeAB.value = sv(saved, "resizeABOnlyCrop", "0") === "1";

    function getCropFitPadPt() {
        try {
            return cropPadPt(
                parseNum(edtGapSubLR.text, false),
                parseNum(edtHLine.text, false),
                parseNum(edtGapSubTB.text, false),
                parseNum(edtVLine.text, false)
            );
        } catch (ePad) {
            return { lr: 0, tb: 0 };
        }
    }

    edtVLine.onChanging = updateCopyInfo;
    edtHLine.onChanging = updateCopyInfo;
    edtGapSubTB.onChanging = updateCopyInfo;
    edtGapSubLR.onChanging = updateCopyInfo;
    edtGapEdgeTB.onChanging = updateCopyInfo;
    edtGapEdgeLR.onChanging = updateCopyInfo;
    syncCopyMode();

    //---------- Buttons ----------
    var btnMain = w.add("group");
    btnMain.alignment = "center";
    var runBtn = btnMain.add("button", undefined, "Copy + Crop Mark");
    var closeBtn = btnMain.add("button", undefined, "Đóng");

    var btnAlt = w.add("group");
    btnAlt.alignment = "center";
    var copyOnlyBtn = btnAlt.add("button", undefined, "Chỉ copy");
    var cropOnlyBtn = btnAlt.add("button", undefined, "Chỉ crop mark");
    var countBtn = btnAlt.add("button", undefined, "Đếm số lượng");

    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    function readCopyOpts(cropAfter) {
        var gapH = parseNum(edtGapH.text, true);
        var gapV = parseNum(edtGapV.text, true);
        if (isNaN(gapH) || isNaN(gapV)) {
            alert("Khoảng cách copy không hợp lệ.");
            return null;
        }

        var copiesH = 0;
        var copiesV = 0;
        var fitArtboard = rbFit.value;

        if (fitArtboard) {
            var size = getSelectionSize(false);
            if (!size) {
                alert("Hãy chọn ít nhất một đối tượng.");
                return null;
            }
            var gapHpt = mmToPt(gapH);
            var gapVpt = mmToPt(gapV);
            if (size.w + gapHpt <= 0.001 || size.h + gapVpt <= 0.001) {
                alert("Khoảng cách âm quá lớn, không tính được số bản.");
                return null;
            }
            var abSzCheck = readArtboardSize();
            if (!abSzCheck) {
                alert("Kích thước artboard không hợp lệ.");
                return null;
            }
            var pad = getCropFitPadPt();
            var fit = computeFitGrid(
                size.w, size.h, gapHpt, gapVpt,
                getTargetArtboardRect(app.activeDocument),
                pad.lr, pad.tb
            );
            if (fit.cols < 1 || fit.rows < 1) {
                alert("Đối tượng không vừa artboard với khoảng cách hiện tại.\n" +
                    "Object: " + fmtMm(size.w) + " × " + fmtMm(size.h) + "\n" +
                    "Artboard: " + fmtMm(fit.abW) + " × " + fmtMm(fit.abH));
                return null;
            }
            copiesH = fit.cols - 1;
            copiesV = fit.rows - 1;
        } else {
            copiesH = parseInt10(edtCountH.text);
            copiesV = parseInt10(edtCountV.text);
            if (isNaN(copiesH) || copiesH < 0 || isNaN(copiesV) || copiesV < 0) {
                alert("Số lượng bản copy không hợp lệ.");
                return null;
            }
            if (copiesH === 0 && copiesV === 0) {
                alert("Cần ít nhất 1 bản copy theo chiều ngang hoặc chiều dọc.");
                return null;
            }
        }

        var total = (copiesH + 1) * (copiesV + 1);
        if (total > 500) {
            if (!confirm("Sẽ tạo lưới " + (copiesH + 1) + " × " + (copiesV + 1) +
                    " (" + (total - 1) + " bản copy). Tiếp tục?")) {
                return null;
            }
        }
        var cropOpts = null;
        if (cropAfter) {
            cropOpts = readCropOpts(true, true, true);
            if (!cropOpts) return null;
        }

        var pad = getCropFitPadPt();
        var abSz = readArtboardSize();
        if (!abSz) {
            alert("Kích thước artboard không hợp lệ.");
            return null;
        }
        return {
            copiesH: copiesH,
            copiesV: copiesV,
            gapH: gapH,
            gapV: gapV,
            fitArtboard: fitArtboard,
            groupGrid: !!cropAfter,
            cropAfter: !!cropAfter,
            selectResult: true,
            cropOpts: cropOpts,
            padLR: pad.lr,
            padTB: pad.tb,
            abW: abSz.w,
            abH: abSz.h
        };
    }

    function readCropOpts(silentEmpty, keepArtboard, removeOld) {
        var vLine = parseNum(edtVLine.text, false);
        var hLine = parseNum(edtHLine.text, false);
        var stroke = parseNum(edtStroke.text, false);
        var gapSubTB = parseNum(edtGapSubTB.text, false);
        var gapSubLR = parseNum(edtGapSubLR.text, false);
        var gapEdgeTB = parseNum(edtGapEdgeTB.text, false);
        var gapEdgeLR = parseNum(edtGapEdgeLR.text, false);
        if (isNaN(vLine) || isNaN(hLine) || isNaN(stroke) ||
            isNaN(gapSubTB) || isNaN(gapSubLR) || isNaN(gapEdgeTB) || isNaN(gapEdgeLR)) {
            if (!silentEmpty) alert("Thông số crop mark không hợp lệ.");
            return null;
        }
        if (vLine <= 0 || hLine <= 0 || stroke <= 0) {
            alert("Chiều dài nét và độ dày phải lớn hơn 0.");
            return null;
        }
        return {
            vLine: vLine,
            hLine: hLine,
            stroke: stroke,
            gapSubTB: gapSubTB,
            gapSubLR: gapSubLR,
            gapEdgeTB: gapEdgeTB,
            gapEdgeLR: gapEdgeLR,
            exposedOnly: true,
            resizeAB: !keepArtboard,
            removeOld: (removeOld !== false),
            useVisible: false
        };
    }

    function persistFromUI() {
        saveSettings({
            copyMode: rbFit.value ? "fit" : "manual",
            countH: edtCountH.text,
            gapH: edtGapH.text,
            countV: edtCountV.text,
            gapV: edtGapV.text,
            vLine: edtVLine.text,
            hLine: edtHLine.text,
            stroke: edtStroke.text,
            gapSubTB: edtGapSubTB.text,
            gapSubLR: edtGapSubLR.text,
            gapEdgeTB: edtGapEdgeTB.text,
            gapEdgeLR: edtGapEdgeLR.text,
            abW: edtAbW.text,
            abH: edtAbH.text,
            resizeABOnlyCrop: chkResizeAB.value ? "1" : "0"
        });
    }

    function commit(type, opts) {
        if (!opts) return;
        pending = { type: type, opts: opts };
        persistFromUI();
        w.close(1);
    }

    runBtn.onClick = function () {
        try { commit("copy", readCopyOpts(true)); }
        catch (e) { alert("Lỗi giao diện: " + e.message); }
    };

    copyOnlyBtn.onClick = function () {
        try { commit("copy", readCopyOpts(false)); }
        catch (e) { alert("Lỗi giao diện: " + e.message); }
    };

    cropOnlyBtn.onClick = function () {
        try { commit("crop", readCropOpts(false, !chkResizeAB.value, false)); }
        catch (e) { alert("Lỗi giao diện: " + e.message); }
    };

    countBtn.onClick = function () {
        try { commit("count", { tolMm: 0.5 }); }
        catch (e) { alert("Lỗi giao diện: " + e.message); }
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

    try {
        if (pending.type === "copy") {
            runCopyObject(pending.opts);
        } else if (pending.type === "crop") {
            runCropMarks(pending.opts);
        } else {
            runCountObjects(pending.opts);
        }
    } catch (eRun) {
        alert("Lỗi khi chạy: " + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

    //===========================================
    // CHỨC NĂNG 1: COPY ĐỐI TƯỢNG
    //===========================================

    function runCopyObject(opts) {
        var doc = app.activeDocument;

        if (!doc.selection || doc.selection.length === 0) {
            alert("Hãy chọn ít nhất một đối tượng.");
            return;
        }

        var copiesH = opts.copiesH;
        var copiesV = opts.copiesV;
        var gapH = mmToPt(opts.gapH);
        var gapV = mmToPt(opts.gapV);

        if (opts.abW > 0 && opts.abH > 0) {
            applyArtboardSize(doc, opts.abW, opts.abH);
        }

        // Giữ nguyên group gốc nếu đã là 1 group.
        // Selection nhiều item thì group tạm — mỗi ô copy là 1 đơn vị, crop mark mới đúng.
        var alreadyGroup = (doc.selection.length === 1 && doc.selection[0].typename === "GroupItem");
        if (!alreadyGroup) {
            app.executeMenuCommand("group");
            if (!doc.selection.length || doc.selection[0].typename !== "GroupItem") {
                alert("Không thể group đối tượng nguồn.");
                return;
            }
        }

        var src = doc.selection[0];
        var gb;
        try { gb = src.geometricBounds; }
        catch (eB) {
            alert("Không đọc được kích thước đối tượng.");
            return;
        }

        var width = gb[2] - gb[0];
        var height = gb[1] - gb[3];
        if (width <= 0 || height <= 0) {
            alert("Kích thước đối tượng không hợp lệ.");
            return;
        }

        var cols = copiesH + 1;
        var rows = copiesV + 1;

        if (opts.fitArtboard) {
            var abRect = getActiveArtboardRect(doc);
            var padLR = (opts.padLR !== undefined && opts.padLR !== null) ? opts.padLR : 0;
            var padTB = (opts.padTB !== undefined && opts.padTB !== null) ? opts.padTB : 0;
            var fit = computeFitGrid(
                width, height, gapH, gapV,
                abRect, padLR, padTB
            );
            if (fit.cols < 1 || fit.rows < 1) {
                alert("Đối tượng không vừa artboard với khoảng cách hiện tại.\n" +
                    "Object: " + fmtMm(width) + " × " + fmtMm(height) + "\n" +
                    "Artboard: " + fmtMm(fit.abW) + " × " + fmtMm(fit.abH));
                return;
            }
            cols = fit.cols;
            rows = fit.rows;
            copiesH = cols - 1;
            copiesV = rows - 1;

            var cx = (abRect[0] + abRect[2]) / 2;
            var cy = (abRect[1] + abRect[3]) / 2;
            src.translate(cx - fit.gridW / 2 - gb[0], cy + fit.gridH / 2 - gb[1]);
        }

        var totalNew = cols * rows - 1;
        var prog = null;
        if (totalNew >= 40) {
            prog = new Window("palette", "Đang copy...");
            prog.alignChildren = "fill";
            prog.pb = prog.add("progressbar", undefined, 0, totalNew);
            prog.pb.preferredSize.width = 260;
            prog.st = prog.add("statictext", undefined, "0 / " + totalNew);
            prog.show();
        }

        var dups = [];
        var done = 0;
        var i, j, dup;

        for (i = 0; i <= copiesH; i++) {
            for (j = 0; j <= copiesV; j++) {
                if (i === 0 && j === 0) continue;

                try {
                    dup = src.duplicate();
                    dup.translate((width + gapH) * i, -(height + gapV) * j);
                    dups.push(dup);
                } catch (eDup) {
                    if (prog) prog.close();
                    alert("Không thể duplicate. Kiểm tra layer khóa/ẩn.\n" + eDup.message);
                    return;
                }

                done++;
                if (prog && (done % 4 === 0 || done === totalNew)) {
                    prog.pb.value = done;
                    prog.st.text = done + " / " + totalNew;
                    prog.update();
                }
            }
        }

        if (prog) prog.close();

        var all = [src];
        for (i = 0; i < dups.length; i++) all.push(dups[i]);

        if ((opts.groupGrid || opts.cropAfter) && all.length > 1) {
            doc.selection = all;
            app.executeMenuCommand("group");
            if (!doc.selection.length || doc.selection[0].typename !== "GroupItem") {
                alert(copyDoneMessage(
                    "Đã copy xong nhưng không gộp được lưới. Hãy group thủ công nếu cần vẽ crop mark.\n\n",
                    cols, rows
                ));
                doc.selection = all;
                return;
            }
        } else if (opts.cropAfter && all.length === 1) {
            // Bọc 1 ô để crop mark vẽ theo đơn vị, không theo từng path bên trong
            doc.selection = all;
            app.executeMenuCommand("group");
        } else if (opts.selectResult || opts.cropAfter) {
            doc.selection = all;
        }

        app.redraw();

        if (opts.cropAfter) {
            if (doc.selection.length === 1 && doc.selection[0].typename === "GroupItem") {
                runCropMarks(opts.cropOpts);
            } else {
                alert(copyDoneMessage(
                    "Đã copy xong nhưng chưa vẽ được crop mark (lưới chưa phải 1 group).\n\n",
                    cols, rows
                ));
                return;
            }
        }

        alert(copyDoneMessage("Đã copy xong.\n\n", cols, rows));
    }

    //===========================================
    // CHỨC NĂNG 2: ĐẾM SỐ LƯỢNG
    //===========================================

    function analyzeAxis(values, tol) {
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

        var gaps = [];
        for (i = 1; i < clusters.length; i++) {
            gaps.push(clusters[i] - clusters[i - 1]);
        }
        var avg = 0;
        if (gaps.length) {
            var s = 0;
            for (i = 0; i < gaps.length; i++) s += gaps[i];
            avg = s / gaps.length;
        }
        return { count: clusters.length, avgGap: avg };
    }

    function runCountObjects(opts) {
        var doc = app.activeDocument;

        if (!doc.selection || doc.selection.length === 0) {
            alert("Hãy chọn ít nhất một đối tượng.");
            return;
        }

        var cells;
        var sourceNote;

        if (doc.selection.length === 1 && doc.selection[0].typename === "GroupItem") {
            cells = getDirectChildren(doc.selection[0]);
            sourceNote = "1 group — đếm " + cells.length + " phần tử con trực tiếp";
            if (cells.length === 0) {
                alert("Group không có đối tượng con trực tiếp.");
                return;
            }
        } else {
            cells = selectionToArray(doc.selection);
            sourceNote = "Selection — " + cells.length + " đối tượng";
        }

        var centersX = [];
        var centersY = [];
        var skipped = 0;
        var i, b, left, top, right, bottom;

        for (i = 0; i < cells.length; i++) {
            if (isGuideItem(cells[i])) { skipped++; continue; }
            try { b = cells[i].geometricBounds; }
            catch (e) { skipped++; continue; }
            left = b[0]; top = b[1]; right = b[2]; bottom = b[3];
            centersX.push((left + right) / 2);
            centersY.push((top + bottom) / 2);
        }

        if (centersX.length === 0) {
            alert("Không đọc được bounds của đối tượng.");
            return;
        }

        var tol = mmToPt(opts.tolMm);
        if (tol < 0.01) tol = 0.01;

        var cols = analyzeAxis(centersX, tol);
        var rows = analyzeAxis(centersY, tol);

        var msg =
            sourceNote + "\n" +
            "Số đối tượng tính được: " + centersX.length +
            (skipped ? ("  (bỏ qua " + skipped + ")") : "") + "\n" +
            "Chiều ngang: " + cols.count + " con\n" +
            "Chiều dọc: " + rows.count + " con\n" +
            "Tổng: " + (cols.count * rows.count) + " con\n" +
            "Khoảng cách tâm TB (ngang): " + (cols.count > 1 ? fmtMm(cols.avgGap) : "—") + "\n" +
            "Khoảng cách tâm TB (dọc): " + (rows.count > 1 ? fmtMm(rows.avgGap) : "—") + "\n" +
            "Dung sai: " + round2(opts.tolMm) + " mm";

        showInfo("Kết quả đếm", msg);
    }

    //===========================================
    // CHỨC NĂNG 3: VẼ CROP MARK
    //===========================================

    function rescueArtworkFromMarkGroup(group, destLayer) {
        var kids = getDirectChildren(group);
        var j, kid, kn, leftover = false;
        for (j = 0; j < kids.length; j++) {
            kid = kids[j];
            kn = "";
            try { kn = kid.name || ""; } catch (e) {}
            if (kn === "CropMark") continue;
            leftover = true;
            try { kid.move(destLayer, ElementPlacement.PLACEATBEGINNING); }
            catch (e2) {}
        }
        kids = getDirectChildren(group);
        leftover = false;
        for (j = 0; j < kids.length; j++) {
            kn = "";
            try { kn = kids[j].name || ""; } catch (e3) {}
            if (kn !== "CropMark") leftover = true;
        }
        return leftover;
    }

    function removeOldCropMarks(doc) {
        var li, i, layer, tops, it, dest;

        for (li = 0; li < doc.layers.length; li++) {
            layer = doc.layers[li];
            tops = [];
            for (i = 0; i < layer.pageItems.length; i++) {
                try {
                    if (layer.pageItems[i].parent === layer) tops.push(layer.pageItems[i]);
                } catch (e) {}
            }

            dest = findArtworkLayer(doc, layer.name === "CropMarks" ? layer : null);

            for (i = 0; i < tops.length; i++) {
                it = tops[i];
                if (!isNamedCropMark(it)) continue;

                if (it.typename === "GroupItem") {
                    if (rescueArtworkFromMarkGroup(it, dest)) {
                        try { it.name = ""; } catch (eN) {}
                        continue;
                    }
                }

                try { it.remove(); } catch (e2) {}
            }
        }
    }

    function runCropMarks(opts) {
        var doc = app.activeDocument;

        if (!doc.selection || doc.selection.length === 0) {
            alert("Hãy chọn 1 group hoặc nhiều đối tượng (các ô trong lưới).");
            return;
        }

        var wrapper = null;
        var cells;

        if (doc.selection.length === 1 && doc.selection[0].typename === "GroupItem") {
            wrapper = doc.selection[0];
            cells = getDirectChildren(wrapper);
            if (cells.length === 0) {
                alert("Group không có đối tượng con nào bên trong.");
                return;
            }
        } else {
            cells = selectionToArray(doc.selection);
        }

        var useVisible = opts.useVisible;
        var gb = wrapper ? itemBounds(wrapper, useVisible) : unionBounds(cells, useVisible);
        if (!gb) {
            alert("Không đọc được bounding box.");
            return;
        }

        var gLeft = gb[0], gTop = gb[1], gRight = gb[2], gBottom = gb[3];
        var TOL = 0.5;

        function isSkippedNeighbor(item) {
            if (wrapper && item === wrapper) return true;
            if (item === doc.activeLayer) return true;
            var p = item;
            var guard = 0;
            while (p && guard++ < 40) {
                if (p === wrapper) return true;
                for (var ci = 0; ci < cells.length; ci++) {
                    if (p === cells[ci]) return true;
                }
                try {
                    if (!p.parent) break;
                    if (p.parent.typename === "Document") break;
                    if (p.parent.typename === "Layer") break;
                    p = p.parent;
                } catch (e) { break; }
            }
            try {
                if (item.layer && (item.layer.name === "CropMarks" || item.layer.name === "TenFile")) return true;
                var nm = item.name || "";
                if (nm === "CropMarks" || nm === "CropMark" || nm === "FileNameArrow") return true;
            } catch (e2) {}
            return false;
        }

        function sideExposed(side) {
            if (!opts.exposedOnly) return true;
            var tops = getTopLevelPageItems(doc);
            var i, it, ob, oLeft, oTop, oRight, oBottom, overlapX, overlapY;

            for (i = 0; i < tops.length; i++) {
                it = tops[i];
                if (isSkippedNeighbor(it)) continue;
                if (isGuideItem(it) || isHiddenOrLocked(it)) continue;

                try { ob = itemBounds(it, useVisible); }
                catch (e) { continue; }

                oLeft = ob[0]; oTop = ob[1]; oRight = ob[2]; oBottom = ob[3];
                overlapX = (oLeft < gRight) && (oRight > gLeft);
                overlapY = (oBottom < gTop) && (oTop > gBottom);

                if (side === "top" && Math.abs(oBottom - gTop) < TOL && overlapX) return false;
                if (side === "bottom" && Math.abs(oTop - gBottom) < TOL && overlapX) return false;
                if (side === "left" && Math.abs(oRight - gLeft) < TOL && overlapY) return false;
                if (side === "right" && Math.abs(oLeft - gRight) < TOL && overlapY) return false;
            }
            return true;
        }

        var topExposed = sideExposed("top");
        var bottomExposed = sideExposed("bottom");
        var leftExposed = sideExposed("left");
        var rightExposed = sideExposed("right");

        var artLayer = null;
        try {
            artLayer = wrapper ? wrapper.layer : (cells[0] ? cells[0].layer : doc.activeLayer);
        } catch (eL) {
            artLayer = doc.activeLayer;
        }

        // Illustrator đưa object đang chọn vào layer/group mới.
        // Bỏ chọn trước khi tạo CropMarks, nếu không artwork sẽ bị nuốt rồi xóa.
        deselectAll(doc);

        if (opts.removeOld) removeOldCropMarks(doc);

        var LINE_COLOR = new CMYKColor();
        LINE_COLOR.cyan = 0;
        LINE_COLOR.magenta = 0;
        LINE_COLOR.yellow = 0;
        LINE_COLOR.black = 100;

        var STROKE_W = mmToPt(opts.stroke);
        var VLINE_LEN = mmToPt(opts.vLine);
        var HLINE_LEN = mmToPt(opts.hLine);
        var GAP_EDGE_TB = mmToPt(opts.gapEdgeTB);
        var GAP_SUBJECT_TB = mmToPt(opts.gapSubTB);
        var GAP_EDGE_LR = mmToPt(opts.gapEdgeLR);
        var GAP_SUBJECT_LR = mmToPt(opts.gapSubLR);

        var layer = getOrCreateLayer(doc, "CropMarks");
        deselectAll(doc);
        var markGroup = layer.groupItems.add();
        markGroup.name = "CropMarks";

        var lineKeys = {};

        function lineKey(x1, y1, x2, y2) {
            return round2(x1) + "," + round2(y1) + "," + round2(x2) + "," + round2(y2);
        }

        if (!opts.removeOld) {
            (function scanMarkKeys(container) {
                var ep, epts, a0, a1, ps, gs;
                try {
                    ps = container.pathItems;
                    for (ep = 0; ep < ps.length; ep++) {
                        try {
                            epts = ps[ep].pathPoints;
                            if (epts && epts.length === 2) {
                                a0 = epts[0].anchor;
                                a1 = epts[1].anchor;
                                lineKeys[lineKey(a0[0], a0[1], a1[0], a1[1])] = true;
                            }
                        } catch (eEp) {}
                    }
                } catch (ePs) {}
                try {
                    gs = container.groupItems;
                    for (ep = 0; ep < gs.length; ep++) {
                        if (gs[ep] !== markGroup) scanMarkKeys(gs[ep]);
                    }
                } catch (eGs) {}
            })(layer);
        }

        function drawLine(x1, y1, x2, y2) {
            var k = lineKey(x1, y1, x2, y2);
            var kr = lineKey(x2, y2, x1, y1);
            if (lineKeys[k] || lineKeys[kr]) return null;
            lineKeys[k] = true;

            var l = markGroup.pathItems.add();
            l.setEntirePath([[x1, y1], [x2, y2]]);
            l.stroked = true;
            l.filled = false;
            l.strokeColor = LINE_COLOR;
            l.strokeWidth = STROKE_W;
            l.strokeCap = StrokeCap.BUTTENDCAP;
            l.name = "CropMark";
            return l;
        }

        var madeAny = false;
        var topArtEdge = null;
        var bottomArtEdge = null;
        var leftArtEdge = null;
        var rightArtEdge = null;

        var k, item, ib, iLeft, iTop, iRight, iBottom;
        var tLineBottom, tLineTop, bLineTop, bLineBottom;
        var lLineRight, lLineLeft, rLineLeft, rLineRight;
        var newTop, newBottom, newLeft, newRight;

        for (k = 0; k < cells.length; k++) {
            item = cells[k];
            if (isGuideItem(item)) continue;

            try { ib = itemBounds(item, useVisible); }
            catch (eIB) { continue; }

            iLeft = ib[0]; iTop = ib[1]; iRight = ib[2]; iBottom = ib[3];

            if (topExposed && Math.abs(iTop - gTop) < TOL) {
                tLineBottom = iTop + GAP_SUBJECT_TB;
                tLineTop = tLineBottom + VLINE_LEN;
                drawLine(iLeft, tLineTop, iLeft, tLineBottom);
                drawLine(iRight, tLineTop, iRight, tLineBottom);
                newTop = tLineTop + GAP_EDGE_TB;
                topArtEdge = (topArtEdge === null) ? newTop : Math.max(topArtEdge, newTop);
                madeAny = true;
            }

            if (bottomExposed && Math.abs(iBottom - gBottom) < TOL) {
                bLineTop = iBottom - GAP_SUBJECT_TB;
                bLineBottom = bLineTop - VLINE_LEN;
                drawLine(iLeft, bLineTop, iLeft, bLineBottom);
                drawLine(iRight, bLineTop, iRight, bLineBottom);
                newBottom = bLineBottom - GAP_EDGE_TB;
                bottomArtEdge = (bottomArtEdge === null) ? newBottom : Math.min(bottomArtEdge, newBottom);
                madeAny = true;
            }

            if (leftExposed && Math.abs(iLeft - gLeft) < TOL) {
                lLineRight = iLeft - GAP_SUBJECT_LR;
                lLineLeft = lLineRight - HLINE_LEN;
                drawLine(lLineLeft, iTop, lLineRight, iTop);
                drawLine(lLineLeft, iBottom, lLineRight, iBottom);
                newLeft = lLineLeft - GAP_EDGE_LR;
                leftArtEdge = (leftArtEdge === null) ? newLeft : Math.min(leftArtEdge, newLeft);
                madeAny = true;
            }

            if (rightExposed && Math.abs(iRight - gRight) < TOL) {
                rLineLeft = iRight + GAP_SUBJECT_LR;
                rLineRight = rLineLeft + HLINE_LEN;
                drawLine(rLineLeft, iTop, rLineRight, iTop);
                drawLine(rLineLeft, iBottom, rLineRight, iBottom);
                newRight = rLineRight + GAP_EDGE_LR;
                rightArtEdge = (rightArtEdge === null) ? newRight : Math.max(rightArtEdge, newRight);
                madeAny = true;
            }
        }

        if (!madeAny) {
            try {
                if (!rescueArtworkFromMarkGroup(markGroup, artLayer || findArtworkLayer(doc, layer))) {
                    markGroup.remove();
                } else {
                    markGroup.name = "";
                }
            } catch (eRm) {}
            try { if (artLayer) doc.activeLayer = artLayer; } catch (eAL) {}
            try {
                if (wrapper) doc.selection = [wrapper];
                else if (cells && cells.length) doc.selection = cells;
            } catch (eSel0) {}
            alert("Không có cạnh nào để vẽ crop mark.\nCó thể cả 4 cạnh đang giáp đối tượng khác, hoặc không có ô nào nằm sát mép lưới.");
            return;
        }

        try {
            if (markGroup.pathItems.length === 0 && markGroup.pageItems.length === 0) {
                markGroup.remove();
            }
        } catch (eEmpty) {}

        if (opts.resizeAB) {
            var abIdx = doc.artboards.getActiveArtboardIndex();
            var ab = doc.artboards[abIdx];
            var abRect = ab.artboardRect.slice();
            if (topArtEdge !== null) abRect[1] = topArtEdge;
            if (bottomArtEdge !== null) abRect[3] = bottomArtEdge;
            if (leftArtEdge !== null) abRect[0] = leftArtEdge;
            if (rightArtEdge !== null) abRect[2] = rightArtEdge;
            ab.artboardRect = abRect;
        }

        try { if (artLayer) doc.activeLayer = artLayer; } catch (eAL2) {}
        try {
            if (wrapper) doc.selection = [wrapper];
            else if (cells && cells.length) doc.selection = cells;
        } catch (eSel) {}
        app.redraw();
    }

})();

