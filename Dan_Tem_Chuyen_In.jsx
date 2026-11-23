#target illustrator
/*
    Dàn tem chuyển in
    Adobe Illustrator ExtendScript

    Mẫu: ZY6600ND&38X22&9~20&9~8&P270-DZY.pdf
    - Copy lưới vừa trang 310 mm, căn giữa chỉ tem
    - Khoảng cách mặc định ngang 9 mm, trên/dưới 8 mm
    - Ô đen 5×3 mm hai bên, cách tem (mặc định 12 mm), cách mép trang tối thiểu 3 mm, canh mép trên mỗi hàng
    - Tâm căn (ô trắng 5×5 + chữ thập + vòng 3 mm) hai bên, giữa hàng
    - Dấu I đầu/cuối trang bốn góc
    - Nếu lề trái/phải sau căn giữa < 8 mm thì bớt cột (tránh đè tem / tràn)
    - Sau khi dàn: thu chiều dài, lề trên/dưới 4 mm (geometricBounds)
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "DanTemChuyenIn.ini";
    var MARK_LAYER = "DauChuyenIn";
    var MARK_NAME = "DauChuyenIn";
    var EYE_LAYER = "DauI";
    var EYE_NAME = "DauI";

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

    function fmtMm(pt) {
        return round2(ptToMm(pt)) + " mm";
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

    function computeFitGrid(itemW, itemH, gapH, gapV, pageW, pageH) {
        var cols = 0;
        var rows = 0;
        var stepH = itemW + gapH;
        var stepV = itemH + gapV;

        if (pageW > 0 && itemW <= pageW + 0.001 && stepH > 0.001) {
            cols = Math.floor((pageW + gapH + 0.001) / stepH);
        }
        if (pageH > 0 && itemH <= pageH + 0.001 && stepV > 0.001) {
            rows = Math.floor((pageH + gapV + 0.001) / stepV);
        }
        if (cols < 0) cols = 0;
        if (rows < 0) rows = 0;

        return {
            cols: cols,
            rows: rows,
            gridW: cols > 0 ? (cols * itemW + (cols - 1) * gapH) : 0,
            gridH: rows > 0 ? (rows * itemH + (rows - 1) * gapV) : 0,
            pageW: pageW,
            pageH: pageH
        };
    }

    // Chiều cao dành cho lưới tem: chừa lề trên/dưới, trang sau cắt không dài hơn đã nhập.
    function gridAvailH(pageH, trimTB) {
        var h = pageH - 2 * trimTB;
        if (h < 0) h = 0;
        return h;
    }

    // Lề mỗi bên sau căn giữa phải đủ: cách mép trang + ô dấu + cách tem.
    function fitColsForSideMarks(fit, itemW, gapH, pageW, markW, markOffset, markGap) {
        var needSide = markOffset + markW + markGap;
        if (needSide < 0) needSide = 0;
        while (fit.cols > 1 && (pageW - fit.gridW) / 2 + 0.001 < needSide) {
            fit.cols -= 1;
            fit.gridW = fit.cols * itemW + (fit.cols - 1) * gapH;
        }
        return fit;
    }

    function cmykK(k) {
        var c = new CMYKColor();
        c.cyan = 0;
        c.magenta = 0;
        c.yellow = 0;
        c.black = k;
        return c;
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

    // Tâm căn: ô trắng 5×5, vòng trắng 3 mm, chữ thập + vòng đen.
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

    // Dấu I bốn góc trang (mẫu 10 mm ngang, 5 mm đứng, bó 12.8 mm).
    function drawEyeMark(parent, xCenter, yEdge, inwardY, black) {
        var sw = mmToPt(0.1);
        var swThin = mmToPt(0.05);
        var halfH = mmToPt(5);
        var vLen = mmToPt(5);
        var bundleH = mmToPt(12.8);
        var dir = (inwardY > yEdge) ? 1 : -1;
        drawLine(parent, xCenter - halfH, yEdge, xCenter + halfH, yEdge, sw, black);
        drawLine(parent, xCenter - mmToPt(1), yEdge, xCenter - mmToPt(1), yEdge + dir * vLen, sw, black);
        drawLine(parent, xCenter + mmToPt(1), yEdge, xCenter + mmToPt(1), yEdge + dir * vLen, sw, black);
        drawLine(parent, xCenter, yEdge, xCenter, yEdge + dir * bundleH, swThin, black);
        drawLine(parent, xCenter - mmToPt(0.25), yEdge, xCenter - mmToPt(0.25), yEdge + dir * mmToPt(1.5), swThin, black);
        drawLine(parent, xCenter + mmToPt(0.25), yEdge, xCenter + mmToPt(0.25), yEdge + dir * mmToPt(1.5), swThin, black);
        drawLine(parent, xCenter - mmToPt(0.5), yEdge, xCenter - mmToPt(0.5), yEdge + dir * mmToPt(2.5), swThin, black);
        drawLine(parent, xCenter + mmToPt(0.5), yEdge, xCenter + mmToPt(0.5), yEdge + dir * mmToPt(2.5), swThin, black);
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Dàn tem chuyển in");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 440;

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

    var pCopy = w.add("panel", undefined, "Copy vừa trang (căn giữa tem)");
    pCopy.alignChildren = "fill";
    pCopy.margins = 10;
    pCopy.spacing = 6;

    var rGap = addRow(pCopy);
    var edtGapH = addField(rGap, "Khoảng cách ngang (mm):", sv(saved, "gapH", "10"), 160);
    var edtGapV = addField(rGap, "trên/dưới:", sv(saved, "gapV", "10"), 70);

    var rPage = addRow(pCopy);
    var edtPageW = addField(rPage, "Trang rộng (mm):", sv(saved, "pageW", "310"), 160);
    var edtPageH = addField(rPage, "dài:", sv(saved, "pageH", "950"), 70);

    var rTrim = addRow(pCopy);
    var edtTrim = addField(rTrim, "Lề trên/dưới sau cắt (mm):", sv(saved, "trimTB", "5"), 180);

    var pMark = w.add("panel", undefined, "Dấu chuyển in hai bên (mm)");
    pMark.alignChildren = "fill";
    pMark.margins = 10;
    pMark.spacing = 6;

    var rMark = addRow(pMark);
    var edtMarkW = addField(rMark, "Ô rộng:", sv(saved, "markW", "5"), 55);
    var edtMarkH = addField(rMark, "cao:", sv(saved, "markH", "3"), 40);
    var edtMarkOff = addField(rMark, "cách mép trang:", sv(saved, "markOffset", "0"), 95);

    var rMark2 = addRow(pMark);
    var edtMarkGap = addField(rMark2, "Cách tem (mm):", sv(saved, "markGap", "10"), 110);

    var copyInfo = w.add("statictext", undefined, "", { multiline: true });
    copyInfo.preferredSize = [410, 48];

    function readLayoutNums() {
        return {
            gapH: parseNum(edtGapH.text, true),
            gapV: parseNum(edtGapV.text, true),
            pageW: parseNum(edtPageW.text, false),
            pageH: parseNum(edtPageH.text, false),
            trimTB: parseNum(edtTrim.text, false),
            markW: parseNum(edtMarkW.text, false),
            markH: parseNum(edtMarkH.text, false),
            markOffset: parseNum(edtMarkOff.text, false),
            markGap: parseNum(edtMarkGap.text, false)
        };
    }

    function numsOk(n) {
        if (isNaN(n.gapH) || isNaN(n.gapV)) return "Khoảng cách copy không hợp lệ.";
        if (isNaN(n.pageW) || isNaN(n.pageH) || n.pageW <= 0 || n.pageH <= 0) {
            return "Kích thước trang không hợp lệ.";
        }
        if (isNaN(n.trimTB)) return "Lề trên/dưới không hợp lệ.";
        if (isNaN(n.markW) || isNaN(n.markH) || n.markW <= 0 || n.markH <= 0) {
            return "Kích thước ô dấu không hợp lệ.";
        }
        if (isNaN(n.markOffset) || n.markOffset < 0) return "Khoảng cách mép trang không hợp lệ.";
        if (isNaN(n.markGap) || n.markGap < 0) return "Khoảng cách dấu với tem không hợp lệ.";
        return "";
    }

    function layoutFit(n, size) {
        var gapHpt = mmToPt(n.gapH);
        var gapVpt = mmToPt(n.gapV);
        var pageWpt = mmToPt(n.pageW);
        var fit = computeFitGrid(size.w, size.h, gapHpt, gapVpt, pageWpt, gridAvailH(mmToPt(n.pageH), mmToPt(n.trimTB)));
        return fitColsForSideMarks(fit, size.w, gapHpt, pageWpt, mmToPt(n.markW), mmToPt(n.markOffset), mmToPt(n.markGap));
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
            copyInfo.text = "Hãy chọn tem để xem lưới vừa trang.";
            return;
        }
        if (size.w + mmToPt(n.gapH) <= 0.001 || size.h + mmToPt(n.gapV) <= 0.001) {
            copyInfo.text = "Khoảng cách âm quá lớn, không tính được số bản.";
            return;
        }
        var fit = layoutFit(n, size);
        if (fit.cols < 1 || fit.rows < 1) {
            copyInfo.text = "Không vừa trang. Tem " +
                fmtMm(size.w) + " × " + fmtMm(size.h) +
                "  |  Trang " + round2(n.pageW) + " × " + round2(n.pageH) + " mm";
            return;
        }
        var finalH = ptToMm(fit.gridH) + n.trimTB * 2;
        if (finalH > n.pageH) finalH = n.pageH;
        copyInfo.text = "Tem " + fmtMm(size.w) + " × " + fmtMm(size.h) +
            "  |  Trang " + round2(n.pageW) + " × " + round2(n.pageH) + " mm\n" +
            "Lưới " + fit.cols + " × " + fit.rows + " = " + (fit.cols * fit.rows) +
            "  |  Sau cắt dài: " + round2(n.pageW) + " × " + round2(finalH) + " mm";
    }

    edtGapH.onChanging = updateInfo;
    edtGapV.onChanging = updateInfo;
    edtPageW.onChanging = updateInfo;
    edtPageH.onChanging = updateInfo;
    edtTrim.onChanging = updateInfo;
    edtMarkW.onChanging = updateInfo;
    edtMarkH.onChanging = updateInfo;
    edtMarkOff.onChanging = updateInfo;
    edtMarkGap.onChanging = updateInfo;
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
            trimTB: edtTrim.text,
            markW: edtMarkW.text,
            markH: edtMarkH.text,
            markOffset: edtMarkOff.text,
            markGap: edtMarkGap.text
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
            var fit = layoutFit(n, size);
            if (fit.cols < 1 || fit.rows < 1) {
                alert("Tem không vừa trang với khoảng cách hiện tại.\n" +
                    "Tem: " + fmtMm(size.w) + " × " + fmtMm(size.h) + "\n" +
                    "Trang: " + round2(n.pageW) + " × " + round2(n.pageH) + " mm");
                return;
            }
            var total = fit.cols * fit.rows;
            if (total > 500) {
                if (!confirm("Sẽ tạo lưới " + fit.cols + " × " + fit.rows +
                        " (" + total + " tem). Tiếp tục?")) {
                    return;
                }
            }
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

    try {
        runDanTem(pending);
    } catch (eRun) {
        alert("Lỗi khi chạy: " + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

    function clearNamedLayerItems(doc, layerName, itemName) {
        var i, it, layer = null;
        for (i = 0; i < doc.layers.length; i++) {
            if (doc.layers[i].name === layerName) {
                layer = doc.layers[i];
                break;
            }
        }
        if (!layer) return;
        var tops = [];
        for (i = 0; i < layer.pageItems.length; i++) {
            try {
                if (layer.pageItems[i].parent === layer) tops.push(layer.pageItems[i]);
            } catch (e) {}
        }
        for (i = 0; i < tops.length; i++) {
            it = tops[i];
            try {
                if (it.name === itemName || it.name === layerName) it.remove();
            } catch (e2) {}
        }
    }

    function runDanTem(opts) {
        var doc = app.activeDocument;

        if (!doc.selection || doc.selection.length === 0) {
            alert("Hãy chọn ít nhất một đối tượng.");
            return;
        }

        var gapH = mmToPt(opts.gapH);
        var gapV = mmToPt(opts.gapV);
        var pageW = mmToPt(opts.pageW);
        var pageH = mmToPt(opts.pageH);
        var trimTB = mmToPt(opts.trimTB);
        var markW = mmToPt(opts.markW);
        var markH = mmToPt(opts.markH);
        var markOffset = mmToPt(opts.markOffset);
        var markGap = mmToPt(opts.markGap);
        var targetSize = markW;
        var circleD = mmToPt(3);
        var crossSw = mmToPt(0.2);

        var abIdx = doc.artboards.getActiveArtboardIndex();
        var ab = doc.artboards[abIdx];
        var abRect = ab.artboardRect;
        var left0 = abRect[0];
        var top0 = abRect[1];
        ab.artboardRect = [left0, top0, left0 + pageW, top0 - pageH];
        abRect = ab.artboardRect;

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

        var fit = computeFitGrid(width, height, gapH, gapV, pageW, gridAvailH(pageH, trimTB));
        fit = fitColsForSideMarks(fit, width, gapH, pageW, markW, markOffset, markGap);
        if (fit.cols < 1 || fit.rows < 1) {
            alert("Tem không vừa trang với khoảng cách hiện tại.\n" +
                "Tem: " + fmtMm(width) + " × " + fmtMm(height) + "\n" +
                "Trang: " + round2(opts.pageW) + " × " + round2(opts.pageH) + " mm");
            return;
        }

        var cols = fit.cols;
        var rows = fit.rows;
        var copiesH = cols - 1;
        var copiesV = rows - 1;

        var cx = (abRect[0] + abRect[2]) / 2;
        var cy = (abRect[1] + abRect[3]) / 2;
        gb = src.geometricBounds;
        src.translate(
            cx - fit.gridW / 2 - gb[0],
            cy + fit.gridH / 2 - gb[1]
        );

        var totalNew = cols * rows - 1;
        var prog = null;
        if (totalNew >= 40) {
            prog = new Window("palette", "Đang dàn tem chuyển in...");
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

        var stickerGroup = null;
        if (all.length > 1) {
            doc.selection = all;
            app.executeMenuCommand("group");
            if (doc.selection.length && doc.selection[0].typename === "GroupItem") {
                stickerGroup = doc.selection[0];
                try { stickerGroup.name = "LuoiTemChuyenIn"; } catch (eN) {}
            }
        } else {
            stickerGroup = src;
        }

        deselectAll(doc);
        clearNamedLayerItems(doc, MARK_LAYER, MARK_NAME);
        clearNamedLayerItems(doc, EYE_LAYER, EYE_NAME);

        var markLayer = getOrCreateLayer(doc, MARK_LAYER);
        try { markLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}
        deselectAll(doc);

        var markGroup = markLayer.groupItems.add();
        markGroup.name = MARK_NAME;

        var black = cmykK(100);
        var white = cmykK(0);

        gb = src.geometricBounds;
        var leftBarX = gb[0] - markGap - markW;
        var rightBarX = gb[0] + fit.gridW + markGap;
        var leftCx = leftBarX + markW / 2;
        var rightCx = rightBarX + markW / 2;
        var rowTop, rowCy;

        for (j = 0; j < rows; j++) {
            rowTop = gb[1] - j * (height + gapV);
            rowCy = rowTop - height / 2;
            drawFilledRect(markGroup, rowTop, leftBarX, markW, markH, black);
            drawFilledRect(markGroup, rowTop, rightBarX, markW, markH, black);
            drawTarget(markGroup, leftCx, rowCy, targetSize, circleD, crossSw, black, white);
            drawTarget(markGroup, rightCx, rowCy, targetSize, circleD, crossSw, black, white);
        }

        var contentItems = [];
        if (stickerGroup) contentItems.push(stickerGroup);
        else {
            for (i = 0; i < all.length; i++) contentItems.push(all[i]);
        }
        var contentB = unionBounds(contentItems);
        if (contentB) {
            abRect = ab.artboardRect.slice();
            abRect[1] = contentB[1] + trimTB;
            abRect[3] = contentB[3] - trimTB;
            ab.artboardRect = abRect;
        }

        deselectAll(doc);
        var eyeLayer = getOrCreateLayer(doc, EYE_LAYER);
        try { eyeLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ2) {}
        deselectAll(doc);
        var eyeGroup = eyeLayer.groupItems.add();
        eyeGroup.name = EYE_NAME;

        abRect = ab.artboardRect;
        var eyeInset = mmToPt(9);
        drawEyeMark(eyeGroup, abRect[0] + eyeInset, abRect[1], abRect[1] - 1, black);
        drawEyeMark(eyeGroup, abRect[2] - eyeInset, abRect[1], abRect[1] - 1, black);
        drawEyeMark(eyeGroup, abRect[0] + eyeInset, abRect[3], abRect[3] + 1, black);
        drawEyeMark(eyeGroup, abRect[2] - eyeInset, abRect[3], abRect[3] + 1, black);

        try {
            if (stickerGroup) doc.selection = [stickerGroup];
            else doc.selection = all;
        } catch (eSel) {}

        app.redraw();

        var finalRect = ab.artboardRect;
        var finalW = round2(ptToMm(finalRect[2] - finalRect[0]));
        var finalH = round2(ptToMm(finalRect[1] - finalRect[3]));

        alert(
            "Đã dàn tem chuyển in xong.\n\n" +
            "Chiều ngang: " + cols + " con\n" +
            "Chiều dọc: " + rows + " con\n" +
            "Tổng: " + (cols * rows) + " con\n" +
            "Trang sau cắt: " + finalW + " × " + finalH + " mm"
        );
    }

})();
