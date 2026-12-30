#target illustrator
/*
    Dàn tem Feilin giữ nguyên nội dung chữ / logo (artwork)
    Adobe Illustrator ExtendScript (ES3)

    Mẫu: 27.5x3mm-feilin.pdf
    - Copy nguyên artwork/chữ/logo đang chọn sang file mới CMYK (mm), KHÔNG sửa file gốc
    - Tự động Create Outlines trên bản sao nếu có chữ sống (TextFrame)
    - Tờ 620 × 350 mm, chia 2 panel 310 mm, căn giữa lưới trong mỗi panel
    - Mặc định 2 bản: 0 (原大版) và +0.15mm (stroke đen căn giữa 0.30 mm)
    - Hỗ trợ tùy chỉnh danh sách bản (vd: 0, 0.15 hoặc 0, 0.15, 0.2, -0.1, DZY)
    - Ô đen 5×3 mm canh mép trên hàng + tâm căn (5×5 trắng + vòng 3 mm + chữ thập 0.2 mm) hai bên mỗi panel
    - Tiêu đề tự động đầu mỗi panel: <Cỡ>-原大版-<Ngày> [+offset] (cỡ 15 pt, font SimHei/CJK)
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "DanTemFeilinLogo.ini";
    var LABEL_LAYER = "TemFeilin";
    var MARK_LAYER = "DauFeilin";
    var TITLE_LAYER = "TieuDeFeilin";
    var MIN_TOP = 16;
    var MIN_BOT = 5;
    var TITLE_TOP_MM = 5.5;
    var DEFAULT_PLATES = "0, 0.15";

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

    function getSelectionSize(doc) {
        if (!doc || !doc.selection || doc.selection.length === 0) return null;
        var b = unionBounds(selectionToArray(doc.selection));
        if (!b) return null;
        var w = b[2] - b[0];
        var h = b[1] - b[3];
        if (w <= 0 || h <= 0) return null;
        return { w: w, h: h, bounds: b };
    }

    function getDirectChildren(group) {
        var out = [];
        var items, i;
        try { items = group.pageItems; } catch (e) { return out; }
        for (i = 0; i < items.length; i++) {
            out.push(items[i]);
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
        if (p.offset > 0) return " +" + fmtNum(p.offset) + "mm";
        return " " + fmtNum(p.offset) + "mm";
    }

    function plateShort(p) {
        if (p.kind === "dzy") return "DZY";
        if (Math.abs(p.offset) < 1e-9) return "原大";
        if (p.offset > 0) return "+" + fmtNum(p.offset);
        return fmtNum(p.offset);
    }

    //===========================================
    // TÍNH BỐ CỤC LƯỚI (2 PANEL / TỜ)
    //===========================================

    function computeLayout(temWmm, temHmm, n) {
        var willRotate = n.rotate && (temWmm > temHmm + 0.001);
        var cellW = willRotate ? temHmm : temWmm;
        var cellH = willRotate ? temWmm : temHmm;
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
        var extraH = n.pageH - MIN_TOP - MIN_BOT - gridH;
        var gridTop = MIN_TOP + extraH / 2;

        // Căn giữa lưới + 2 dãy dấu trong mỗi panel 310 mm (như mẫu 27.5x3mm-feilin.pdf)
        var leftGridX = (panelW - gridW) / 2;
        var leftOuterMark = leftGridX - n.markGap - n.markW;
        var leftInnerMark = leftGridX + gridW + n.markGap;

        var rightGridX = panelW + (panelW - gridW) / 2;
        var rightInnerMark = rightGridX - n.markGap - n.markW;
        var rightOuterMark = rightGridX + gridW + n.markGap;

        return {
            temW: temWmm,
            temH: temHmm,
            cellW: cellW,
            cellH: cellH,
            rotated: willRotate,
            cols: cols,
            rows: rows,
            gridW: gridW,
            gridH: gridH,
            gridTop: gridTop,
            leftGridX: leftGridX,
            rightGridX: rightGridX,
            leftMarkXs: [leftOuterMark, leftInnerMark],
            rightMarkXs: [rightInnerMark, rightOuterMark],
            panelW: panelW
        };
    }

    //===========================================
    // XỬ LÝ ARTWORK & ÁP ĐỘ PHÌNH / THU CHO TỪNG BẢN
    //===========================================

    function outlineTextRecursive(container) {
        var i, tfs, gs;
        try {
            tfs = container.textFrames;
            for (i = tfs.length - 1; i >= 0; i--) {
                try { tfs[i].createOutline(); } catch (eO) {}
            }
        } catch (e1) {}
        try {
            gs = container.groupItems;
            for (i = gs.length - 1; i >= 0; i--) {
                outlineTextRecursive(gs[i]);
            }
        } catch (e2) {}
    }

    function computeTargetPathStyle(wasFilled, wasStroked, origSW, plate, black, white) {
        if (!wasFilled && !wasStroked) return null;
        if (plate.kind === "dzy") {
            return {
                filled: false,
                fillColor: null,
                stroked: true,
                strokeColor: black,
                strokeWidth: mmToPt(0.2)
            };
        }
        if (Math.abs(plate.offset) < 1e-9) {
            if (wasFilled) {
                return {
                    filled: true,
                    fillColor: black,
                    stroked: wasStroked,
                    strokeColor: wasStroked ? black : null,
                    strokeWidth: wasStroked ? origSW : 0
                };
            }
            return {
                filled: false,
                fillColor: null,
                stroked: true,
                strokeColor: black,
                strokeWidth: origSW
            };
        }
        if (plate.offset > 0) {
            var addPt = mmToPt(plate.offset * 2);
            if (wasFilled) {
                return {
                    filled: true,
                    fillColor: black,
                    stroked: true,
                    strokeColor: black,
                    strokeWidth: addPt
                };
            }
            return {
                filled: false,
                fillColor: null,
                stroked: true,
                strokeColor: black,
                strokeWidth: origSW + addPt
            };
        }
        var subPt = mmToPt(Math.abs(plate.offset) * 2);
        if (wasFilled) {
            return {
                filled: true,
                fillColor: black,
                stroked: true,
                strokeColor: white,
                strokeWidth: subPt
            };
        }
        return {
            filled: false,
            fillColor: null,
            stroked: true,
            strokeColor: black,
            strokeWidth: Math.max(mmToPt(0.05), origSW - subPt)
        };
    }

    function applyComputedStyleToPath(p, st, stats) {
        if (!p || !st) return;
        try { if (p.guides || p.clipping) return; } catch (e0) {}
        try {
            p.filled = st.filled;
            if (st.filled && st.fillColor) p.fillColor = st.fillColor;
        } catch (eF) {
            if (stats && !stats.err) stats.err = "Fill: " + eF.message;
        }
        try {
            p.stroked = st.stroked;
            if (st.stroked) {
                if (st.strokeColor) p.strokeColor = st.strokeColor;
                p.strokeWidth = st.strokeWidth;
            }
        } catch (eS) {
            if (stats && !stats.err) stats.err = "Stroke: " + eS.message;
        }
        try { p.strokeCap = StrokeCap.BUTTENDCAP; } catch (eC) {}
        try { p.strokeJoin = StrokeJoin.MITERENDJOIN; } catch (eJ) {}
        try { p.strokeMiterLimit = 4; } catch (eM) {}
        if (stats) {
            stats.count++;
            try {
                if (st.stroked && p.stroked && p.strokeWidth > 0) stats.strokedCount++;
            } catch (eChk) {}
        }
    }

    function stylePathForPlate(p, plate, black, white, stats) {
        if (!p) return;
        try { if (p.guides || p.clipping) return; } catch (e0) {}
        var wasFilled = false;
        var wasStroked = false;
        var origSW = 0;
        try { wasFilled = p.filled; } catch (e1) {}
        try { wasStroked = p.stroked; } catch (e2) {}
        try { origSW = p.strokeWidth || 0; } catch (e3) {}
        var st = computeTargetPathStyle(wasFilled, wasStroked, origSW, plate, black, white);
        if (st) applyComputedStyleToPath(p, st, stats);
    }

    function styleCompoundForPlate(doc, cp, plate, black, white, stats) {
        var ps, i, p;
        try { ps = cp.pathItems; } catch (e) { ps = null; }

        // Lỗi kinh điển của Illustrator: CompoundPath chứa group con bên trong khiến cp.pathItems.length === 0
        if (!ps || ps.length === 0) {
            try {
                deselectAll(doc);
                doc.selection = [cp];
                app.executeMenuCommand("noCompoundPath");
                var released = selectionToArray(doc.selection);
                var rIdx;
                for (rIdx = 0; rIdx < released.length; rIdx++) {
                    applyPlateStyleRecursive(doc, released[rIdx], plate, black, white, stats);
                }
                if (released.length > 0) {
                    doc.selection = released;
                    try { app.executeMenuCommand("compoundPath"); } catch (eReCP) {}
                }
                deselectAll(doc);
            } catch (eRel) {
                if (stats && !stats.err) stats.err = "CompoundRelease: " + eRel.message;
            }
            return;
        }

        // Đọc trạng thái gốc 1 lần duy nhất cho toàn bộ CompoundPath (tránh cộng dồn stroke nhiều lần)
        var wasFilled = false;
        var wasStroked = false;
        var origSW = 0;
        var hasValid = false;
        for (i = 0; i < ps.length; i++) {
            p = ps[i];
            try { if (p.guides || p.clipping) continue; } catch (e0) {}
            hasValid = true;
            try { if (p.filled) wasFilled = true; } catch (e1) {}
            try {
                if (p.stroked) {
                    wasStroked = true;
                    if (p.strokeWidth && p.strokeWidth > origSW) origSW = p.strokeWidth;
                }
            } catch (e2) {}
            if (wasFilled || wasStroked) break;
        }

        if (!hasValid) return;
        // Một số CompoundPath chỉ hiển thị fill ở cấp compound nên sub-path đầu báo false -> mặc định coi là có fill
        if (!wasFilled && !wasStroked) wasFilled = true;

        var st = computeTargetPathStyle(wasFilled, wasStroked, origSW, plate, black, white);
        if (!st) return;

        for (i = 0; i < ps.length; i++) {
            applyComputedStyleToPath(ps[i], st, stats);
        }
    }

    function applyPlateStyleRecursive(doc, item, plate, black, white, stats) {
        var t, i, ps, cps, gs, arr;
        if (!item) return;
        t = item.typename;
        if (stats) stats.types[t] = (stats.types[t] || 0) + 1;
        if (t === "PathItem") {
            stylePathForPlate(item, plate, black, white, stats);
            return;
        }
        if (t === "CompoundPathItem") {
            styleCompoundForPlate(doc, item, plate, black, white, stats);
            return;
        }
        if (t === "GroupItem") {
            // Chụp toàn bộ 3 danh sách TRƯỚC khi xử lý để đối tượng vừa tách từ CompoundPath không bao giờ bị duyệt lần 2
            var psArr = [], cpsArr = [], gsArr = [];
            try {
                ps = item.pathItems;
                for (i = 0; i < ps.length; i++) psArr.push(ps[i]);
            } catch (e1) {}
            try {
                cps = item.compoundPathItems;
                for (i = 0; i < cps.length; i++) cpsArr.push(cps[i]);
            } catch (e2) {}
            try {
                gs = item.groupItems;
                for (i = 0; i < gs.length; i++) gsArr.push(gs[i]);
            } catch (e3) {}
            try {
                var allP = item.pageItems;
                for (i = 0; i < allP.length; i++) {
                    var pt = allP[i].typename;
                    if (pt !== "PathItem" && pt !== "CompoundPathItem" && pt !== "GroupItem" && stats) {
                        stats.types[pt] = (stats.types[pt] || 0) + 1;
                    }
                }
            } catch (e4) {}

            for (i = 0; i < psArr.length; i++) {
                stylePathForPlate(psArr[i], plate, black, white, stats);
            }
            for (i = 0; i < cpsArr.length; i++) {
                styleCompoundForPlate(doc, cpsArr[i], plate, black, white, stats);
            }
            for (i = 0; i < gsArr.length; i++) {
                applyPlateStyleRecursive(doc, gsArr[i], plate, black, white, stats);
            }
        }
    }

    function fillArtworkGrid(doc, parentGroup, masterTemplate, plate, gridLeft, gridTop, cols, rows, stepH, stepV, black, white) {
        // Tạo 1 bản mẫu của bản in hiện tại, áp độ phình/thu 1 lần duy nhất
        var firstCell = masterTemplate.duplicate(parentGroup, ElementPlacement.PLACEATEND);
        var stats = { count: 0, strokedCount: 0, err: "", types: {} };
        applyPlateStyleRecursive(doc, firstCell, plate, black, white, stats);

        // Dự phòng nếu bản cần cộng stroke nhưng chưa áp được (vd: PluginItem / Appearance / Symbol)
        var needsStroke = (plate.kind === "dzy" || Math.abs(plate.offset) > 1e-9);
        if (needsStroke && stats.strokedCount === 0) {
            try {
                deselectAll(doc);
                doc.selection = [firstCell];
                app.executeMenuCommand("expandStyle");
                var expanded = selectionToArray(doc.selection);
                if (expanded.length === 1) firstCell = expanded[0];
                applyPlateStyleRecursive(doc, firstCell, plate, black, white, stats);
                deselectAll(doc);
            } catch (eExp) {}
        }

        // Định vị ô đầu tiên (0, 0) theo geometricBounds (không bị lệch bởi độ dày stroke phình)
        var gb = firstCell.geometricBounds;
        firstCell.translate(gridLeft - gb[0], gridTop - gb[1]);

        // Nhân bản hàng đầu tiên (cols - 1 lần) rồi gom thành 1 group hàng để nhân dọc nhanh
        var row0 = parentGroup.groupItems.add();
        row0.name = "Hang_1";
        firstCell.move(row0, ElementPlacement.PLACEATEND);

        var i, j, dupCell, dupRow;
        for (i = 1; i < cols; i++) {
            dupCell = firstCell.duplicate(row0, ElementPlacement.PLACEATEND);
            dupCell.translate(i * stepH, 0);
        }

        for (j = 1; j < rows; j++) {
            dupRow = row0.duplicate(parentGroup, ElementPlacement.PLACEATEND);
            dupRow.name = "Hang_" + (j + 1);
            dupRow.translate(0, -j * stepV);
        }
        return stats;
    }

    //===========================================
    // VẼ DẤU ĐỊNH VỊ & TIÊU ĐỀ
    //===========================================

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

    //===========================================
    // GIAO DIỆN
    //===========================================

    var srcDoc = app.activeDocument;
    var initSize = getSelectionSize(srcDoc);
    var defaultSizeLabel = "";
    if (initSize) {
        var wMm0 = ptToMm(initSize.w);
        var hMm0 = ptToMm(initSize.h);
        defaultSizeLabel = fmtNum(Math.max(wMm0, hMm0)) + "x" + fmtNum(Math.min(wMm0, hMm0)) + "mm";
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Dàn tem Feilin (giữ nguyên chữ / logo)");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 470;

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

    var pCopy = w.add("panel", undefined, "Lưới vừa tờ (hai panel 310 mm)");
    pCopy.alignChildren = "fill";
    pCopy.margins = 10;
    pCopy.spacing = 6;

    var rGap = addRow(pCopy);
    var edtGapH = addField(rGap, "Khoảng cách ngang (mm):", sv(saved, "gapH", "10"), 160);
    var edtGapV = addField(rGap, "trên/dưới:", sv(saved, "gapV", "10"), 70);

    var rPage = addRow(pCopy);
    var edtPageW = addField(rPage, "Tờ rộng (mm):", sv(saved, "pageW", "620"), 160);
    var edtPageH = addField(rPage, "dài:", sv(saved, "pageH", "350"), 70);

    var chkRotate = pCopy.add("checkbox", undefined, "Xoay đứng 90° (cạnh ngắn nằm ngang, như mẫu 27.5×3)");
    chkRotate.value = sv(saved, "rotate", "1") !== "0";

    var pMark = w.add("panel", undefined, "Dấu hai bên mỗi panel (mm)");
    pMark.alignChildren = "fill";
    pMark.margins = 10;
    pMark.spacing = 6;

    var rMark = addRow(pMark);
    var edtMarkW = addField(rMark, "Ô rộng:", sv(saved, "markW", "5"), 55);
    var edtMarkH = addField(rMark, "cao:", sv(saved, "markH", "3"), 40);
    var edtMarkOff = addField(rMark, "cách mép tối thiểu:", sv(saved, "markOffset", "0.5"), 115);

    var rMark2 = addRow(pMark);
    var edtMarkGap = addField(rMark2, "Cách tem (mm):", sv(saved, "markGap", "10"), 110);

    var pPlate = w.add("panel", undefined, "Bản in & Tiêu đề");
    pPlate.alignChildren = "fill";
    pPlate.margins = 10;
    pPlate.spacing = 6;

    var rDate = addRow(pPlate);
    var edtSizeName = addField(rDate, "Cỡ tiêu đề:", defaultSizeLabel, 75, 13);
    var edtDate = addField(rDate, "Ngày:", todayStr(), 45, 12);

    var rPlates = addRow(pPlate);
    var edtPlates = addField(rPlates, "Các bản:", sv(saved, "plates", DEFAULT_PLATES), 75, 28);

    var copyInfo = w.add("statictext", undefined, "", { multiline: true });
    copyInfo.preferredSize = [440, 54];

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
            sizeText: trimStr(edtSizeName.text),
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
        if (!parsePlates(n.platesText)) return "Danh sách bản không hợp lệ (vd: 0, 0.15 hoặc 0, 0.15, 0.2, DZY).";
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
        var size = getSelectionSize(srcDoc);
        if (!size) {
            copyInfo.text = "Hãy chọn chữ / logo cần dàn trước khi chạy.";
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
        var rot = lay.rotated ? " (xoay 90°)" : " (giữ nguyên chiều)";
        copyInfo.text = "Artwork gốc " + fmtNum(lay.temW) + " × " + fmtNum(lay.temH) +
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
    edtSizeName.onChanging = updateInfo;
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
            var size = getSelectionSize(srcDoc);
            if (!size) {
                alert("Hãy chọn ít nhất một đối tượng chữ / logo.");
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
            if (per * plates.length > 2500) {
                if (!confirm("Sẽ dàn tổng cộng " + (per * plates.length) + " con trên " + nPages + " trang. Tiếp tục?")) {
                    return;
                }
            }
            n.plates = plates;
            n.lay = lay;
            n.srcItems = selectionToArray(srcDoc.selection);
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

    //===========================================
    // CHẠY DÀN TEM FEILIN (COPY ARTWORK)
    //===========================================

    var oldCS = null;
    try {
        oldCS = app.coordinateSystem;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    } catch (eCS) {}

    function runFeilinLogo(opts) {
        var lay = opts.lay;
        var plates = opts.plates;
        var nPages = Math.ceil(plates.length / 2);
        var pageWpt = mmToPt(opts.pageW);
        var pageHpt = mmToPt(opts.pageH);
        var stepH = mmToPt(lay.cellW + opts.gapH);
        var stepV = mmToPt(lay.cellH + opts.gapV);
        var black = cmykK(100);
        var white = cmykK(0);
        var font = pickTitleFont();
        var sizeName = opts.sizeText || (fmtNum(Math.max(lay.temW, lay.temH)) + "x" + fmtNum(Math.min(lay.temW, lay.temH)) + "mm");

        // Copy artwork từ file gốc qua clipboard trước khi tạo file mới (tránh lỗi PARM khi duplicate chéo file)
        try { app.activeDocument = srcDoc; } catch (eActSrc) {}
        try { srcDoc.selection = opts.srcItems; } catch (eSelSrc) {}
        app.copy();

        var doc = createFeilinDoc(pageWpt, pageHpt, nPages);
        deselectAll(doc);

        var labelLayer = getOrCreateLayer(doc, LABEL_LAYER);
        var markLayer = getOrCreateLayer(doc, MARK_LAYER);
        var titleLayer = getOrCreateLayer(doc, TITLE_LAYER);
        try { markLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}
        try { titleLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ2) {}

        // Dán artwork vào layer TemFeilin và gom vào 1 group mẫu tạm (không sửa file nguồn)
        doc.activeLayer = labelLayer;
        deselectAll(doc);
        app.paste();

        var pasted = selectionToArray(doc.selection);
        if (!pasted.length) {
            throw new Error("Không dán được artwork sang file mới.");
        }

        var masterGroup = labelLayer.groupItems.add();
        masterGroup.name = "__TMP_MASTER__";
        var sIdx;
        for (sIdx = 0; sIdx < pasted.length; sIdx++) {
            pasted[sIdx].move(masterGroup, ElementPlacement.PLACEATEND);
        }
        deselectAll(doc);

        // Convert chữ sống sang outline trên bản sao để áp stroke phình/thu chính xác
        outlineTextRecursive(masterGroup);

        // Xoay đứng 90° ngược chiều kim đồng hồ (đọc từ dưới lên trên như mẫu 27.5x3mm-feilin.pdf)
        if (lay.rotated) {
            masterGroup.rotate(90, true, true, true, true, Transformation.CENTER);
        }

        var prog = new Window("palette", "Đang dàn tem Feilin (Logo)...");
        prog.alignChildren = "fill";
        prog.st = prog.add("statictext", undefined, "Đang dàn bản in...");
        prog.st.preferredSize.width = 270;
        prog.show();
        app.redraw();

        var p, left, right, ab, abRect, originX, originTop, gLeft, gRight, gMark, gTitle, titleBase;
        var stL, stR, strokeReport = [];

        function addStrokeNote(plate, st) {
            if (!st) return;
            var need = (plate.kind === "dzy" || Math.abs(plate.offset) > 1e-9);
            if (!need) return;
            var swMm = (plate.kind === "dzy") ? 0.2 : round2(Math.abs(plate.offset) * 2);
            if (st.strokedCount > 0) {
                strokeReport.push(plateShort(plate) + ": stroke " + fmtNum(swMm) + " mm (" + st.strokedCount + " nét/con)");
            } else {
                var tList = [];
                var tk;
                for (tk in st.types) {
                    if (st.types.hasOwnProperty(tk)) tList.push(tk + ":" + st.types[tk]);
                }
                strokeReport.push(plateShort(plate) + ": CHƯA ÁP ĐƯỢC STROKE (" + tList.join(", ") + (st.err ? "; " + st.err : "") + ")");
            }
        }

        try {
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

                prog.st.text = "Trang " + (p + 1) + "/" + nPages + " — Panel trái (" + plateShort(left) + ")...";
                app.redraw();

                deselectAll(doc);
                gLeft = labelLayer.groupItems.add();
                gLeft.name = "LuoiTrai_" + plateShort(left);
                stL = fillArtworkGrid(
                    doc, gLeft, masterGroup, left,
                    originX + mmToPt(lay.leftGridX),
                    originTop - mmToPt(lay.gridTop),
                    lay.cols, lay.rows, stepH, stepV, black, white
                );
                addStrokeNote(left, stL);

                if (right) {
                    prog.st.text = "Trang " + (p + 1) + "/" + nPages + " — Panel phải (" + plateShort(right) + ")...";
                    app.redraw();

                    deselectAll(doc);
                    gRight = labelLayer.groupItems.add();
                    gRight.name = "LuoiPhai_" + plateShort(right);
                    stR = fillArtworkGrid(
                        doc, gRight, masterGroup, right,
                        originX + mmToPt(lay.rightGridX),
                        originTop - mmToPt(lay.gridTop),
                        lay.cols, lay.rows, stepH, stepV, black, white
                    );
                    addStrokeNote(right, stR);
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

                app.redraw();
            }
        } finally {
            try { masterGroup.remove(); } catch (eRmM) {}
            try { prog.close(); } catch (eP) {}
        }

        deselectAll(doc);
        try { doc.artboards.setActiveArtboardIndex(0); } catch (eA) {}
        applyMmUnits(doc);
        app.redraw();

        var per = lay.cols * lay.rows;
        var rot = lay.rotated ? " (xoay 90°)" : " (giữ nguyên chiều)";
        alert(
            "Đã dàn tem Feilin (Logo/Chữ) xong.\n\n" +
            "Artwork gốc: " + fmtNum(lay.temW) + " × " + fmtNum(lay.temH) + " mm\n" +
            "Đặt: " + fmtNum(lay.cellW) + " × " + fmtNum(lay.cellH) + " mm" + rot + "\n" +
            "Mỗi panel: " + lay.cols + " × " + lay.rows + " = " + per + " con\n" +
            "Tờ: " + round2(opts.pageW) + " × " + round2(opts.pageH) + " mm, " +
            nPages + " trang / " + plates.length + " bản" +
            (strokeReport.length ? ("\n\nStroke: " + strokeReport.join(" | ")) : "")
        );
        return doc;
    }

    var feilinDoc = null;
    try {
        feilinDoc = runFeilinLogo(pending);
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
