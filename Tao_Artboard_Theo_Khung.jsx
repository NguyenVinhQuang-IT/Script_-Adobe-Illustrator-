#target illustrator
/*
    Tạo Artboard cho tất cả con tem có khung
    Adobe Illustrator ExtendScript (ES3)

    Chức năng:
    - Tự động nhận diện tất cả khung chữ nhật / bo góc của các con tem
      (trong vùng đang chọn hoặc toàn bộ tài liệu).
    - Tự loại bỏ khung trùng (fill + stroke / clipping mask), khung trang bao ngoài
      và các khung nhỏ nằm bên trong con tem.
    - Sắp xếp theo thứ tự đọc (mặc định: Trái → Phải, Trên → Dưới).
    - Tạo Artboard vừa khít từng khung tem (có tùy chọn lề mở rộng mm, tên, xóa/giữ artboard cũ).
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "TaoArtboardTheoKhung.ini";
    var MAX_ARTBOARDS = 1000;

    var SKIP_LAYERS = {
        CropMarks: 1,
        TenFile: 1,
        TemThuNghiem: 1,
        PhanCuon: 1,
        DauFeilin: 1,
        TieuDeFeilin: 1,
        DauChuyenIn: 1,
        DauI: 1
    };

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

    function selectionToArray(sel) {
        var out = [];
        var i;
        if (!sel) return out;
        for (i = 0; i < sel.length; i++) out.push(sel[i]);
        return out;
    }

    function isGuideItem(item) {
        try { if (item.guides) return true; } catch (e) {}
        return false;
    }

    function isHiddenItem(item) {
        try {
            if (item.hidden) return true;
            if (item.layer && !item.layer.visible) return true;
        } catch (e) {}
        return false;
    }

    function skipLayerName(name) {
        return !!SKIP_LAYERS[name];
    }

    function itemLayerName(item) {
        try { return item.layer ? item.layer.name : ""; } catch (e) { return ""; }
    }

    function isNamedUtility(item) {
        var nm = "";
        try { nm = item.name || ""; } catch (e) {}
        return nm === "CropMark" || nm === "CropMarks" || nm === "TemThuNghiem" || nm === "PhanCuon";
    }

    function geom(item) {
        try { return item.geometricBounds; } catch (e) { return null; }
    }

    function makeRectObj(b, sourceItem) {
        if (!b || b.length < 4) return null;
        var l = b[0], t = b[1], r = b[2], bt = b[3];
        var w = r - l;
        var h = t - bt;
        if (w <= 0.1 || h <= 0.1) return null;
        return {
            left: l,
            top: t,
            right: r,
            bottom: bt,
            w: w,
            h: h,
            cx: (l + r) / 2,
            cy: (t + bt) / 2,
            area: w * h,
            items: sourceItem ? [sourceItem] : []
        };
    }

    function getDirectChildren(group) {
        var out = [];
        var items, i;
        try { items = group.pageItems; } catch (e) { return out; }
        for (i = 0; i < items.length; i++) {
            try {
                if (items[i].parent === group) out.push(items[i]);
            } catch (e2) {}
        }
        return out;
    }

    function getEffectiveBounds(item) {
        var i, children, child, b;
        if (!item) return null;
        if (item.typename === "GroupItem") {
            try {
                if (item.clipped) {
                    children = getDirectChildren(item);
                    for (i = 0; i < children.length; i++) {
                        child = children[i];
                        try {
                            if (child.typename === "PathItem" && child.clipping) {
                                b = geom(child);
                                if (b) return b;
                            }
                            if (child.typename === "CompoundPathItem" &&
                                child.pathItems.length > 0 &&
                                child.pathItems[0].clipping) {
                                b = geom(child);
                                if (b) return b;
                            }
                        } catch (eC) {}
                    }
                }
            } catch (eG) {}
        }
        return geom(item);
    }

    //===========================================
    // SETTINGS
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

    //===========================================
    // FRAME DETECTION
    //===========================================

    function looksLikeLine(w, h, minPt) {
        var mn = Math.min(w, h);
        var mx = Math.max(w, h);
        if (mn < minPt * 0.35 && mx / Math.max(mn, 0.01) > 6) return true;
        if (mn < mmToPt(1.0)) return true;
        return false;
    }

    function isPathVisibleOrClipping(pathItem, allowUnstyled) {
        try {
            if (pathItem.clipping) return true;
            if (pathItem.filled || pathItem.stroked) return true;
        } catch (e) {}
        return !!allowUnstyled;
    }

    function isAxisAlignedRectPath(pathItem, minPt, allowUnstyled) {
        var b, r, pts, n, i, a, tol, onLR, onTB, areaRatio;
        if (!pathItem || pathItem.typename !== "PathItem") return null;
        if (isHiddenItem(pathItem) || isGuideItem(pathItem) || isNamedUtility(pathItem)) return null;
        try {
            if (!pathItem.closed) return null;
        } catch (e1) { return null; }

        if (!isPathVisibleOrClipping(pathItem, allowUnstyled)) return null;

        b = geom(pathItem);
        r = makeRectObj(b, pathItem);
        if (!r) return null;
        if (r.w < minPt || r.h < minPt) return null;
        if (looksLikeLine(r.w, r.h, minPt)) return null;

        try {
            pts = pathItem.pathPoints;
            n = pts.length;
        } catch (e2) { return null; }

        if (n < 4 || n > 16) return null;

        tol = Math.max(0.75, Math.min(r.w, r.h) * 0.025);

        if (n === 4) {
            for (i = 0; i < 4; i++) {
                a = pts[i].anchor;
                onLR = Math.abs(a[0] - r.left) <= tol || Math.abs(a[0] - r.right) <= tol;
                onTB = Math.abs(a[1] - r.top) <= tol || Math.abs(a[1] - r.bottom) <= tol;
                if (!onLR || !onTB) return null;
            }
            return r;
        }

        // Hình chữ nhật bo góc (thường 8 điểm) hoặc khung có thêm điểm neo trên cạnh
        for (i = 0; i < n; i++) {
            a = pts[i].anchor;
            onLR = Math.abs(a[0] - r.left) <= tol || Math.abs(a[0] - r.right) <= tol;
            onTB = Math.abs(a[1] - r.top) <= tol || Math.abs(a[1] - r.bottom) <= tol;
            if (!onLR && !onTB) return null;
        }

        try {
            areaRatio = Math.abs(pathItem.area) / r.area;
            if (areaRatio < 0.78) return null;
        } catch (e3) {}

        return r;
    }

    function collectRectCandidatesFromItem(item, minPt, allowUnstyled, out) {
        var t, children, i, r, cpItems, cpRect, subR;
        if (!item) return;
        if (isHiddenItem(item) || isGuideItem(item) || isNamedUtility(item)) return;
        if (skipLayerName(itemLayerName(item))) return;

        t = item.typename;
        if (t === "TextFrame") return;

        if (t === "PathItem") {
            r = isAxisAlignedRectPath(item, minPt, allowUnstyled);
            if (r) out.push(r);
            return;
        }

        if (t === "CompoundPathItem") {
            cpRect = makeRectObj(geom(item), item);
            if (!cpRect || cpRect.w < minPt || cpRect.h < minPt) return;
            try {
                cpItems = item.pathItems;
                for (i = 0; i < cpItems.length; i++) {
                    subR = isAxisAlignedRectPath(cpItems[i], minPt, allowUnstyled);
                    if (subR &&
                        Math.abs(subR.left - cpRect.left) <= 1.0 &&
                        Math.abs(subR.top - cpRect.top) <= 1.0 &&
                        Math.abs(subR.right - cpRect.right) <= 1.0 &&
                        Math.abs(subR.bottom - cpRect.bottom) <= 1.0) {
                        out.push(cpRect);
                        return;
                    }
                }
            } catch (eCP) {}
            return;
        }

        if (t === "GroupItem") {
            children = getDirectChildren(item);
            for (i = 0; i < children.length; i++) {
                collectRectCandidatesFromItem(children[i], minPt, allowUnstyled, out);
            }
        }
    }

    function collectTopLevelDocItems(doc) {
        var out = [];
        var li, layer, items, i;
        for (li = 0; li < doc.layers.length; li++) {
            layer = doc.layers[li];
            if (!layer.visible) continue;
            if (skipLayerName(layer.name)) continue;
            items = layer.pageItems;
            for (i = 0; i < items.length; i++) {
                try {
                    if (items[i].parent === layer) out.push(items[i]);
                } catch (e) {}
            }
        }
        return out;
    }

    function isSameRect(a, b, tol) {
        return Math.abs(a.left - b.left) <= tol &&
            Math.abs(a.top - b.top) <= tol &&
            Math.abs(a.right - b.right) <= tol &&
            Math.abs(a.bottom - b.bottom) <= tol;
    }

    function deduplicateRects(rects, tol) {
        var out = [];
        var i, j, k, dup;
        for (i = 0; i < rects.length; i++) {
            dup = false;
            for (j = 0; j < out.length; j++) {
                if (isSameRect(rects[i], out[j], tol)) {
                    if (rects[i].items && rects[i].items.length) {
                        for (k = 0; k < rects[i].items.length; k++) {
                            out[j].items.push(rects[i].items[k]);
                        }
                    }
                    dup = true;
                    break;
                }
            }
            if (!dup) out.push(rects[i]);
        }
        return out;
    }

    function rectStrictlyContains(outer, inner, tol) {
        if (outer.area <= inner.area * 1.02) return false;
        return inner.left >= outer.left - tol &&
            inner.right <= outer.right + tol &&
            inner.top <= outer.top + tol &&
            inner.bottom >= outer.bottom - tol;
    }

    function rectsOverlapSignificantly(a, b) {
        var ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        var oy = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
        if (ox <= 0 || oy <= 0) return false;
        var inter = ox * oy;
        var minArea = Math.min(a.area, b.area);
        return inter > minArea * 0.25;
    }

    function countNonOverlapping(list) {
        var picked = [];
        var i, j, clash;
        for (i = 0; i < list.length; i++) {
            clash = false;
            for (j = 0; j < picked.length; j++) {
                if (rectsOverlapSignificantly(list[i], picked[j])) {
                    clash = true;
                    break;
                }
            }
            if (!clash) picked.push(list[i]);
        }
        return picked.length;
    }

    function similarSize(a, b, ratioTol) {
        var dw = Math.abs(a.w - b.w) / Math.max(a.w, b.w, 1);
        var dh = Math.abs(a.h - b.h) / Math.max(a.h, b.h, 1);
        return dw <= ratioTol && dh <= ratioTol;
    }

    function filterFrameHierarchy(rawRects) {
        var rects = deduplicateRects(rawRects, 1.0);
        if (rects.length <= 1) return rects;

        var containTol = 1.5;
        var changed = true;
        var guard = 0;
        var i, j, parentIdx, bestParentArea, roots, childrenOf, rIdx, kids;
        var hasSimilarSibling, k, unwrapSet, nextRects;

        // Lặp bóc vỏ khung trang/khung bao ngoài (nếu có)
        while (changed && guard < 10) {
            changed = false;
            guard++;

            parentIdx = [];
            for (i = 0; i < rects.length; i++) {
                parentIdx[i] = -1;
                bestParentArea = Infinity;
                for (j = 0; j < rects.length; j++) {
                    if (i === j) continue;
                    if (rectStrictlyContains(rects[j], rects[i], containTol)) {
                        if (rects[j].area < bestParentArea) {
                            bestParentArea = rects[j].area;
                            parentIdx[i] = j;
                        }
                    }
                }
            }

            roots = [];
            childrenOf = {};
            for (i = 0; i < rects.length; i++) {
                if (parentIdx[i] === -1) {
                    roots.push(i);
                } else {
                    if (!childrenOf[parentIdx[i]]) childrenOf[parentIdx[i]] = [];
                    childrenOf[parentIdx[i]].push(rects[i]);
                }
            }

            unwrapSet = {};
            for (i = 0; i < roots.length; i++) {
                rIdx = roots[i];
                kids = childrenOf[rIdx] || [];
                if (kids.length < 2) continue;
                if (countNonOverlapping(kids) < 2) continue;

                // Nếu chỉ có 1 khung gốc duy nhất bao >= 2 khung con -> đó là khung trang/sheet
                if (roots.length === 1) {
                    unwrapSet[rIdx] = true;
                    changed = true;
                    continue;
                }

                // Nếu khung gốc này không có anh em cùng kích thước, nhưng lại bao >= 2 khung con cùng cỡ -> khung nhóm/trang
                hasSimilarSibling = false;
                for (k = 0; k < roots.length; k++) {
                    if (k === i) continue;
                    if (similarSize(rects[rIdx], rects[roots[k]], 0.15)) {
                        hasSimilarSibling = true;
                        break;
                    }
                }
                if (!hasSimilarSibling) {
                    unwrapSet[rIdx] = true;
                    changed = true;
                }
            }

            if (changed) {
                nextRects = [];
                for (i = 0; i < rects.length; i++) {
                    if (!unwrapSet[i]) nextRects.push(rects[i]);
                }
                rects = nextRects;
            }
        }

        // Sau khi bỏ khung trang, giữ lại các khung gốc (loại bỏ các khung nhỏ nằm bên trong con tem)
        var finalRects = [];
        var isInner;
        for (i = 0; i < rects.length; i++) {
            isInner = false;
            for (j = 0; j < rects.length; j++) {
                if (i === j) continue;
                if (rectStrictlyContains(rects[j], rects[i], containTol)) {
                    isInner = true;
                    break;
                }
            }
            if (!isInner) finalRects.push(rects[i]);
        }

        return finalRects;
    }

    function detectFrames(doc, useSelection, modeIndex, minMm) {
        var minPt = mmToPt(minMm);
        var roots = useSelection ? selectionToArray(doc.selection) : collectTopLevelDocItems(doc);
        var out = [];
        var i, b, r;

        if (roots.length === 0) {
            return {
                rects: [],
                error: useSelection ? "Chưa chọn đối tượng nào." : "Không tìm thấy đối tượng nào trên các layer đang hiện."
            };
        }

        // Chế độ 1: Mỗi đối tượng / Group đang chọn là 1 artboard
        if (modeIndex === 1) {
            for (i = 0; i < roots.length; i++) {
                if (isHiddenItem(roots[i]) || isGuideItem(roots[i])) continue;
                b = getEffectiveBounds(roots[i]);
                r = makeRectObj(b, roots[i]);
                if (r) out.push(r);
            }
            out = deduplicateRects(out, 0.5);
            if (out.length === 0) {
                return { rects: [], error: "Không đọc được kích thước của đối tượng." };
            }
            return { rects: out, error: null };
        }

        // Chế độ 0: Tự động tìm khung chữ nhật
        for (i = 0; i < roots.length; i++) {
            collectRectCandidatesFromItem(roots[i], minPt, false, out);
        }

        // Fallback nếu toàn bộ khung đều không có fill & không có stroke (khung tàng hình)
        if (out.length === 0) {
            for (i = 0; i < roots.length; i++) {
                collectRectCandidatesFromItem(roots[i], minPt, true, out);
            }
        }

        out = filterFrameHierarchy(out);

        if (out.length === 0) {
            return {
                rects: [],
                error: "Không tìm thấy khung chữ nhật nào (tối thiểu " + round2(minMm) + " mm)."
            };
        }

        return { rects: out, error: null };
    }

    //===========================================
    // SORTING
    //===========================================

    function sortRects(rects, orderIndex) {
        var list = [];
        var i, j;
        for (i = 0; i < rects.length; i++) list.push(rects[i]);
        if (list.length <= 1) return list;

        // orderIndex:
        // 0 = Trái -> Phải, Trên -> Dưới (theo hàng)
        // 1 = Trên -> Dưới, Trái -> Phải (theo cột)
        // 2 = Phải -> Trái, Trên -> Dưới (theo hàng ngược)

        if (orderIndex === 1) {
            // Gom theo cột (X tăng dần), trong cột sắp Y giảm dần (trên -> dưới)
            list.sort(function (a, b) { return a.cx - b.cx; });
            var cols = [];
            for (i = 0; i < list.length; i++) {
                var itemC = list[i];
                var placedC = false;
                for (j = 0; j < cols.length; j++) {
                    var refC = cols[j][0];
                    var tolX = Math.min(itemC.w, refC.w) * 0.5;
                    if (Math.abs(itemC.cx - refC.cx) <= tolX) {
                        cols[j].push(itemC);
                        placedC = true;
                        break;
                    }
                }
                if (!placedC) cols.push([itemC]);
            }
            cols.sort(function (c1, c2) { return c1[0].cx - c2[0].cx; });
            var resC = [];
            for (i = 0; i < cols.length; i++) {
                cols[i].sort(function (a, b) { return b.cy - a.cy; });
                for (j = 0; j < cols[i].length; j++) resC.push(cols[i][j]);
            }
            return resC;
        }

        // Gom theo hàng (Y giảm dần = từ trên xuống dưới trong Illustrator)
        list.sort(function (a, b) { return b.cy - a.cy; });
        var rows = [];
        for (i = 0; i < list.length; i++) {
            var item = list[i];
            var placed = false;
            for (j = 0; j < rows.length; j++) {
                var ref = rows[j][0];
                var tolY = Math.min(item.h, ref.h) * 0.5;
                if (Math.abs(item.cy - ref.cy) <= tolY) {
                    rows[j].push(item);
                    placed = true;
                    break;
                }
            }
            if (!placed) rows.push([item]);
        }

        rows.sort(function (r1, r2) { return r2[0].cy - r1[0].cy; });

        var res = [];
        for (i = 0; i < rows.length; i++) {
            if (orderIndex === 2) {
                rows[i].sort(function (a, b) { return b.cx - a.cx; });
            } else {
                rows[i].sort(function (a, b) { return a.cx - b.cx; });
            }
            for (j = 0; j < rows[i].length; j++) res.push(rows[i][j]);
        }
        return res;
    }

    function describeSizes(rects) {
        if (!rects || rects.length === 0) return "";
        var minW = rects[0].w, maxW = rects[0].w;
        var minH = rects[0].h, maxH = rects[0].h;
        var i;
        for (i = 1; i < rects.length; i++) {
            if (rects[i].w < minW) minW = rects[i].w;
            if (rects[i].w > maxW) maxW = rects[i].w;
            if (rects[i].h < minH) minH = rects[i].h;
            if (rects[i].h > maxH) maxH = rects[i].h;
        }
        var sameW = Math.abs(maxW - minW) <= 0.5;
        var sameH = Math.abs(maxH - minH) <= 0.5;
        if (sameW && sameH) {
            return round2(ptToMm(minW)) + " × " + round2(ptToMm(minH)) + " mm";
        }
        return round2(ptToMm(minW)) + "–" + round2(ptToMm(maxW)) + " × " +
            round2(ptToMm(minH)) + "–" + round2(ptToMm(maxH)) + " mm";
    }

    function turnOffItemStroke(item) {
        var changed = false;
        var i, sub;
        if (!item) return false;
        try {
            if (item.locked) return false;
            if (item.layer && item.layer.locked) return false;
        } catch (eL) {}

        if (item.typename === "PathItem") {
            try {
                if (item.stroked) {
                    item.stroked = false;
                    try { item.strokeColor = new NoColor(); } catch (eNC) {}
                    changed = true;
                }
            } catch (eP) {}
            return changed;
        }

        if (item.typename === "CompoundPathItem") {
            try {
                for (i = 0; i < item.pathItems.length; i++) {
                    sub = item.pathItems[i];
                    if (sub.stroked) {
                        sub.stroked = false;
                        try { sub.strokeColor = new NoColor(); } catch (eNC2) {}
                        changed = true;
                    }
                }
            } catch (eCP) {}
            return changed;
        }

        return false;
    }

    function turnOffMatchingFrameStrokeInGroup(group, targetRect, tol) {
        var changed = false;
        var children = getDirectChildren(group);
        var i, ch, b, r;
        for (i = 0; i < children.length; i++) {
            ch = children[i];
            if (!ch || isHiddenItem(ch) || isGuideItem(ch)) continue;
            if (ch.typename === "PathItem" || ch.typename === "CompoundPathItem") {
                b = geom(ch);
                r = makeRectObj(b);
                if (r && isSameRect(r, targetRect, tol)) {
                    if (turnOffItemStroke(ch)) changed = true;
                }
            } else if (ch.typename === "GroupItem") {
                if (turnOffMatchingFrameStrokeInGroup(ch, targetRect, tol)) changed = true;
            }
        }
        return changed;
    }

    function clearFrameStrokes(rects) {
        var count = 0;
        var i, j, r, items, it, frameChanged;
        for (i = 0; i < rects.length; i++) {
            r = rects[i];
            items = r.items || [];
            frameChanged = false;
            for (j = 0; j < items.length; j++) {
                it = items[j];
                if (!it) continue;
                if (it.typename === "GroupItem") {
                    if (turnOffMatchingFrameStrokeInGroup(it, r, 1.5)) frameChanged = true;
                } else {
                    if (turnOffItemStroke(it)) frameChanged = true;
                }
            }
            if (frameChanged) count++;
        }
        return count;
    }

    //===========================================
    // UI
    //===========================================

    var doc = app.activeDocument;
    var hasSel = doc.selection && doc.selection.length > 0;
    var cfg = loadSettings();

    var w = new Window("dialog", "Tạo Artboard theo khung tem");
    w.orientation = "column";
    w.alignChildren = "fill";
    w.margins = 14;
    w.spacing = 10;

    // Panel 1: Phạm vi & Cách tìm khung
    var pScan = w.add("panel", undefined, "Phạm vi & Nhận diện khung");
    pScan.orientation = "column";
    pScan.alignChildren = "fill";
    pScan.margins = [12, 16, 12, 10];
    pScan.spacing = 8;

    var gScope = pScan.add("group");
    gScope.orientation = "row";
    var rbSel = gScope.add("radiobutton", undefined, "Đang chọn (" + (hasSel ? doc.selection.length : 0) + ")");
    var rbAll = gScope.add("radiobutton", undefined, "Toàn bộ tài liệu");
    if (hasSel) {
        rbSel.value = true;
    } else {
        rbAll.value = true;
        rbSel.enabled = false;
    }

    var gMode = pScan.add("group");
    gMode.orientation = "row";
    var lblMode = gMode.add("statictext", undefined, "Cách nhận diện:");
    lblMode.preferredSize.width = 105;
    var ddMode = gMode.add("dropdownlist", undefined, [
        "Tự động tìm khung chữ nhật",
        "Mỗi đối tượng / Group là 1 artboard"
    ]);
    var savedMode = parseInt(sv(cfg, "mode", "0"), 10);
    ddMode.selection = (savedMode === 1) ? 1 : 0;

    var gMin = pScan.add("group");
    gMin.orientation = "row";
    var lblMin = gMin.add("statictext", undefined, "Khung tối thiểu (mm):");
    lblMin.preferredSize.width = 135;
    var etMin = gMin.add("edittext", undefined, sv(cfg, "minMm", "5"));
    etMin.characters = 7;

    // Panel 2: Cấu hình Artboard
    var pAB = w.add("panel", undefined, "Tùy chọn Artboard");
    pAB.orientation = "column";
    pAB.alignChildren = "fill";
    pAB.margins = [12, 16, 12, 10];
    pAB.spacing = 8;

    var gMargin = pAB.add("group");
    gMargin.orientation = "row";
    var lblMargin = gMargin.add("statictext", undefined, "Lề mở rộng (mm):");
    lblMargin.preferredSize.width = 135;
    var etMargin = gMargin.add("edittext", undefined, sv(cfg, "marginMm", "0"));
    etMargin.characters = 7;
    gMargin.add("statictext", undefined, "(0 = vừa khít khung)");

    var gName = pAB.add("group");
    gName.orientation = "row";
    var lblPrefix = gName.add("statictext", undefined, "Tên Artboard:");
    lblPrefix.preferredSize.width = 135;
    var etPrefix = gName.add("edittext", undefined, sv(cfg, "prefix", "Artboard "));
    etPrefix.characters = 14;
    gName.add("statictext", undefined, "Bắt đầu:");
    var etStart = gName.add("edittext", undefined, sv(cfg, "startNum", "1"));
    etStart.characters = 4;

    var gOrder = pAB.add("group");
    gOrder.orientation = "row";
    var lblOrder = gOrder.add("statictext", undefined, "Thứ tự sắp xếp:");
    lblOrder.preferredSize.width = 135;
    var ddOrder = gOrder.add("dropdownlist", undefined, [
        "Trái → Phải, Trên → Dưới",
        "Trên → Dưới, Trái → Phải",
        "Phải → Trái, Trên → Dưới"
    ]);
    var savedOrder = parseInt(sv(cfg, "order", "0"), 10);
    ddOrder.selection = (savedOrder >= 0 && savedOrder <= 2) ? savedOrder : 0;

    var chkReplace = pAB.add("checkbox", undefined, "Xóa artboard cũ (thay thế hoàn toàn)");
    chkReplace.value = sv(cfg, "replace", "1") !== "0";

    var chkNoStroke = pAB.add("checkbox", undefined, "Tắt màu viền của các khung");
    chkNoStroke.value = true;

    // Preview info
    var pInfo = w.add("panel", undefined, "Kết quả dự kiến");
    pInfo.orientation = "column";
    pInfo.alignChildren = "fill";
    pInfo.margins = [12, 14, 12, 10];
    var stInfo = pInfo.add("statictext", undefined, "", { multiline: true });
    stInfo.preferredSize = [350, 44];

    function getUiParams() {
        var minMm = parseNum(etMin.text, false);
        if (isNaN(minMm) || minMm < 0.5) minMm = 5;
        var marginMm = parseNum(etMargin.text, true);
        if (isNaN(marginMm)) marginMm = 0;
        var startNum = parseInt(trimStr(etStart.text), 10);
        if (isNaN(startNum)) startNum = 1;
        return {
            useSelection: rbSel.value,
            modeIndex: ddMode.selection ? ddMode.selection.index : 0,
            minMm: minMm,
            marginMm: marginMm,
            prefix: etPrefix.text,
            startNum: startNum,
            orderIndex: ddOrder.selection ? ddOrder.selection.index : 0,
            replace: chkReplace.value,
            noStroke: chkNoStroke.value
        };
    }

    function updatePreview() {
        var p = getUiParams();
        etMin.enabled = (p.modeIndex === 0);
        var res = detectFrames(doc, p.useSelection, p.modeIndex, p.minMm);
        if (res.error) {
            stInfo.text = res.error;
            return;
        }
        var count = res.rects.length;
        var firstName = p.prefix + p.startNum;
        var lastName = p.prefix + (p.startNum + count - 1);
        var nameNote = (count === 1) ? firstName : (firstName + " → " + lastName);
        stInfo.text = "Tìm thấy " + count + " khung tem (" + describeSizes(res.rects) + ").\n" +
            "Sẽ tạo " + count + " artboard: " + nameNote;
    }

    rbSel.onClick = updatePreview;
    rbAll.onClick = updatePreview;
    ddMode.onChange = updatePreview;
    etMin.onChange = updatePreview;
    etPrefix.onChange = updatePreview;
    etStart.onChange = updatePreview;
    ddOrder.onChange = updatePreview;
    chkReplace.onClick = updatePreview;

    updatePreview();

    // Buttons
    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Tạo Artboard");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        try {
            var p = getUiParams();
            var minMmCheck = parseNum(etMin.text, false);
            if (p.modeIndex === 0 && (isNaN(minMmCheck) || minMmCheck < 0.5)) {
                alert("Kích thước khung tối thiểu phải >= 0.5 mm.");
                return;
            }
            var marginCheck = parseNum(etMargin.text, true);
            if (isNaN(marginCheck)) {
                alert("Giá trị lề mở rộng (mm) không hợp lệ.");
                return;
            }

            var res = detectFrames(doc, p.useSelection, p.modeIndex, p.minMm);
            if (res.error) {
                alert(res.error);
                return;
            }

            var sorted = sortRects(res.rects, p.orderIndex);
            var targetTotal = p.replace ? sorted.length : (doc.artboards.length + sorted.length);
            if (targetTotal > MAX_ARTBOARDS) {
                alert("Tổng số Artboard (" + targetTotal + ") vượt quá giới hạn tối đa của Illustrator (" + MAX_ARTBOARDS + ").");
                return;
            }

            if (sorted.length > 200) {
                if (!confirm("Sẽ tạo " + sorted.length + " artboard. Tiếp tục?")) return;
            }

            pending = {
                rects: sorted,
                params: p
            };

            saveSettings({
                mode: String(p.modeIndex),
                minMm: String(p.minMm),
                marginMm: String(p.marginMm),
                prefix: p.prefix,
                startNum: String(p.startNum),
                order: String(p.orderIndex),
                replace: p.replace ? "1" : "0"
            });

            w.close(1);
        } catch (eUI) {
            alert("Lỗi giao diện: " + eUI.message);
        }
    };

    closeBtn.onClick = function () {
        w.close(0);
    };

    if (w.show() !== 1 || !pending) return;

    //===========================================
    // CREATE ARTBOARDS
    //===========================================

    var oldCS = null;
    try {
        oldCS = app.coordinateSystem;
        app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    } catch (eCS) {}

    try {
        var rects = pending.rects;
        var prm = pending.params;
        var padPt = mmToPt(prm.marginMm);
        var abRects = [];
        var i, r, l, t, rt, bt, ab;

        for (i = 0; i < rects.length; i++) {
            r = rects[i];
            l = r.left - padPt;
            t = r.top + padPt;
            rt = r.right + padPt;
            bt = r.bottom - padPt;
            if (rt <= l + 0.5 || t <= bt + 0.5) {
                throw new Error("Lề mở rộng âm quá lớn làm artboard bị mất kích thước.");
            }
            abRects.push([l, t, rt, bt]);
        }

        if (prm.replace) {
            // Xóa các artboard cũ từ cuối về index 1, giữ lại index 0 để cập nhật thành artboard đầu tiên
            for (i = doc.artboards.length - 1; i >= 1; i--) {
                doc.artboards.remove(i);
            }
            ab = doc.artboards[0];
            ab.artboardRect = abRects[0];
            ab.name = prm.prefix + prm.startNum;

            for (i = 1; i < abRects.length; i++) {
                ab = doc.artboards.add(abRects[i]);
                ab.name = prm.prefix + (prm.startNum + i);
            }
        } else {
            for (i = 0; i < abRects.length; i++) {
                ab = doc.artboards.add(abRects[i]);
                ab.name = prm.prefix + (prm.startNum + i);
            }
        }

        var strokeCleared = 0;
        if (prm.noStroke) {
            strokeCleared = clearFrameStrokes(rects);
        }

        try { doc.artboards.setActiveArtboardIndex(0); } catch (eAct) {}
        app.redraw();

        var firstNm = prm.prefix + prm.startNum;
        var lastNm = prm.prefix + (prm.startNum + abRects.length - 1);
        var msg = "Đã tạo " + abRects.length + " artboard (" + firstNm + " → " + lastNm + ").";
        if (prm.noStroke) {
            msg += "\nĐã tắt màu viền của " + strokeCleared + " khung.";
        }
        alert(msg);
    } catch (eRun) {
        alert("Không tạo được Artboard.\n" + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

})();
