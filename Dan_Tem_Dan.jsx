#target illustrator
/*
    Dàn tem dán
    Adobe Illustrator ExtendScript

    - Copy lưới tem vừa trang, căn giữa (chỉ tem, không gồm ô đen)
    - Giữ chiều rộng trang 310 mm
    - Lề trái sau căn giữa phải đủ ô đen + 3 mm, nếu không thì bớt cột (tránh tràn ra ngoài)
    - Sau khi căn giữa: ô đen 5 × 3 mm bên trái mỗi hàng, cách tem 3 mm, canh mép trên hàng
    - Trang mặc định 310 × 950 mm (nhập được)
    - Khoảng cách trên/dưới mỗi tem mặc định 3 mm (nhập được)
    - Sau khi dàn: thu chiều dài trang, lề trên/dưới 1.5 mm (geometricBounds, không tính stroke)
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "DanTemDan.ini";
    var MARK_LAYER = "OVuongTemDan";
    var MARK_NAME = "OVuongTemDan";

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

    // Tem căn giữa trước. Ô đen nằm trái, cần (pageW - gridW)/2 >= markW + markGap.
    // 19×25 trên 310 mm: 14 cột dư 5 mm → ô đen tràn; bớt còn 13 cột.
    // 108×108: 2 cột dư 91 mm, lề 45 mm > 8 mm → giữ 2 cột.
    function fitColsForLeftMarks(fit, itemW, gapH, pageW, markW, markGap) {
        var needLeft = markW + markGap;
        if (needLeft < 0) needLeft = 0;
        while (fit.cols > 1 && (pageW - fit.gridW) / 2 + 0.001 < needLeft) {
            fit.cols -= 1;
            fit.gridW = fit.cols * itemW + (fit.cols - 1) * gapH;
        }
        return fit;
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Dàn tem dán");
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

    var pCopy = w.add("panel", undefined, "Copy vừa trang (căn giữa)");
    pCopy.alignChildren = "fill";
    pCopy.margins = 10;
    pCopy.spacing = 6;

    var rGap = addRow(pCopy);
    var edtGapH = addField(rGap, "Khoảng cách ngang (mm):", sv(saved, "gapH", "3"), 160);
    var edtGapV = addField(rGap, "trên/dưới:", sv(saved, "gapV", "3"), 70);

    var rPage = addRow(pCopy);
    var edtPageW = addField(rPage, "Trang rộng (mm):", sv(saved, "pageW", "310"), 160);
    var edtPageH = addField(rPage, "dài:", sv(saved, "pageH", "950"), 70);

    var rTrim = addRow(pCopy);
    var edtTrim = addField(rTrim, "Lề trên/dưới sau cắt (mm):", sv(saved, "trimTB", "1.5"), 180);

    var pMark = w.add("panel", undefined, "Ô trái mỗi hàng (mm)");
    pMark.alignChildren = "fill";
    pMark.margins = 10;
    pMark.spacing = 6;

    var rMark = addRow(pMark);
    var edtMarkW = addField(rMark, "Rộng:", sv(saved, "markW", "5"), 50);
    var edtMarkH = addField(rMark, "cao:", sv(saved, "markH", "3"), 40);
    var edtMarkGap = addField(rMark, "cách tem:", sv(saved, "markGap", "3"), 70);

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
            return "Kích thước ô trái không hợp lệ.";
        }
        if (isNaN(n.markGap) || n.markGap < 0) return "Khoảng cách ô trái tới tem không hợp lệ.";
        return "";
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
        var gapHpt = mmToPt(n.gapH);
        var gapVpt = mmToPt(n.gapV);
        if (size.w + gapHpt <= 0.001 || size.h + gapVpt <= 0.001) {
            copyInfo.text = "Khoảng cách âm quá lớn, không tính được số bản.";
            return;
        }
        var pageWpt = mmToPt(n.pageW);
        var fit = computeFitGrid(
            size.w, size.h, gapHpt, gapVpt,
            pageWpt, mmToPt(n.pageH)
        );
        fit = fitColsForLeftMarks(fit, size.w, gapHpt, pageWpt, mmToPt(n.markW), mmToPt(n.markGap));
        if (fit.cols < 1 || fit.rows < 1) {
            copyInfo.text = "Không vừa trang. Tem " +
                fmtMm(size.w) + " × " + fmtMm(size.h) +
                "  |  Trang " + round2(n.pageW) + " × " + round2(n.pageH) + " mm";
            return;
        }
        var finalH = ptToMm(fit.gridH) + n.trimTB * 2;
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
            var gapHpt = mmToPt(n.gapH);
            var gapVpt = mmToPt(n.gapV);
            if (size.w + gapHpt <= 0.001 || size.h + gapVpt <= 0.001) {
                alert("Khoảng cách âm quá lớn, không tính được số bản.");
                return;
            }
            var pageWpt = mmToPt(n.pageW);
            var fit = computeFitGrid(
                size.w, size.h, gapHpt, gapVpt,
                pageWpt, mmToPt(n.pageH)
            );
            fit = fitColsForLeftMarks(fit, size.w, gapHpt, pageWpt, mmToPt(n.markW), mmToPt(n.markGap));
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

    function clearMarkLayer(doc) {
        var i, it, layer = null;
        for (i = 0; i < doc.layers.length; i++) {
            if (doc.layers[i].name === MARK_LAYER) {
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
                if (it.name === MARK_NAME || it.name === MARK_LAYER) it.remove();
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
        var markGap = mmToPt(opts.markGap);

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

        var fit = computeFitGrid(width, height, gapH, gapV, pageW, pageH);
        fit = fitColsForLeftMarks(fit, width, gapH, pageW, markW, markGap);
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
            prog = new Window("palette", "Đang dàn tem...");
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
                try { stickerGroup.name = "LuoiTemDan"; } catch (eN) {}
            }
        } else {
            stickerGroup = src;
        }

        deselectAll(doc);
        clearMarkLayer(doc);

        var markLayer = getOrCreateLayer(doc, MARK_LAYER);
        try { markLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}
        deselectAll(doc);

        var markGroup = markLayer.groupItems.add();
        markGroup.name = MARK_NAME;

        var kFill = new CMYKColor();
        kFill.cyan = 0;
        kFill.magenta = 0;
        kFill.yellow = 0;
        kFill.black = 100;

        gb = src.geometricBounds;
        var markLeft = gb[0] - markGap - markW;
        var rowTop, rect;

        for (j = 0; j < rows; j++) {
            rowTop = gb[1] - j * (height + gapV);
            try {
                rect = markGroup.pathItems.rectangle(rowTop, markLeft, markW, markH);
                rect.filled = true;
                rect.fillColor = kFill;
                rect.stroked = false;
                rect.name = MARK_NAME;
            } catch (eR) {}
        }

        var contentItems = [];
        if (stickerGroup) contentItems.push(stickerGroup);
        else {
            for (i = 0; i < all.length; i++) contentItems.push(all[i]);
        }
        contentItems.push(markGroup);
        var contentB = unionBounds(contentItems);
        if (contentB) {
            abRect = ab.artboardRect.slice();
            abRect[1] = contentB[1] + trimTB;
            abRect[3] = contentB[3] - trimTB;
            ab.artboardRect = abRect;
        }

        try {
            if (stickerGroup) doc.selection = [stickerGroup];
            else doc.selection = all;
        } catch (eSel) {}

        app.redraw();

        var finalRect = ab.artboardRect;
        var finalW = round2(ptToMm(finalRect[2] - finalRect[0]));
        var finalH = round2(ptToMm(finalRect[1] - finalRect[3]));

        alert(
            "Đã dàn tem xong.\n\n" +
            "Chiều ngang: " + cols + " con\n" +
            "Chiều dọc: " + rows + " con\n" +
            "Tổng: " + (cols * rows) + " con\n" +
            "Trang sau cắt: " + finalW + " × " + finalH + " mm"
        );
    }

})();
