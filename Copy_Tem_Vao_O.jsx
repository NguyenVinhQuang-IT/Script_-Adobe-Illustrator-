#target illustrator
/*
    Copy tem vào ô có sẵn
    Adobe Illustrator ExtendScript

    Ô đen = tem đang chọn.
    Khung ô = các hình chữ nhật/vuông đã có trên artboard (hoặc các ô chọn thêm).
    Duplicate tem, căn giữa từng ô. Không sửa khung, không scale.
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var MM_FALLBACK = 2.834645669;
    var SETTINGS_NAME = "CopyTemVaoO.ini";
    var COPY_LAYER = "Tem";
    var COPY_NAME = "Tem";
    var MIN_FRAME_MM = 4;

    var SKIP_LAYERS = {
        CropMarks: 1,
        TenFile: 1,
        Tem: 1,
        TemVaoO: 1,
        TemThuNghiem: 1,
        PhanCuon: 1,
        DauFeilin: 1,
        TieuDeFeilin: 1,
        DauChuyenIn: 1,
        DauI: 1,
        OVuongTemDan: 1
    };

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

    function selectionToArray(sel) {
        var out = [];
        var i;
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

    function geom(item) {
        if (!item) return null;
        if (item.isVirtual && item.bounds && item.bounds.length === 4) return item.bounds;
        try { return item.geometricBounds; } catch (e) { return null; }
    }

    function centerOf(b) {
        return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    }

    function sizeOf(b) {
        return { w: b[2] - b[0], h: b[1] - b[3] };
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

    function getDirectChildren(group) {
        var out = [];
        var items, i;
        try { items = group.pageItems; } catch (e) { return out; }
        for (i = 0; i < items.length; i++) {
            out.push(items[i]);
        }
        return out;
    }

    function activeArtboardRect(doc) {
        var idx = 0;
        try { idx = doc.artboards.getActiveArtboardIndex(); } catch (e) {}
        return doc.artboards[idx].artboardRect;
    }

    function centerOnArtboard(b, ab) {
        var c = centerOf(b);
        return c[0] >= ab[0] - 0.5 && c[0] <= ab[2] + 0.5 &&
            c[1] <= ab[1] + 0.5 && c[1] >= ab[3] - 0.5;
    }

    function isDarkFill(item) {
        var filled = false;
        var c, k, avg;
        try { filled = item.filled; } catch (e) { return false; }
        if (!filled) return false;
        try { c = item.fillColor; } catch (e2) { return false; }
        if (!c) return false;
        try {
            if (c.typename === "NoColor") return false;
            if (c.typename === "CMYKColor") {
                k = c.black;
                return k >= 40 || (c.cyan + c.magenta + c.yellow + k) >= 180;
            }
            if (c.typename === "RGBColor") {
                avg = (c.red + c.green + c.blue) / 3;
                return avg <= 80;
            }
            if (c.typename === "GrayColor") return c.gray >= 40;
        } catch (e3) {}
        return false;
    }

    function looksLikeLine(w, h, minPt) {
        var mn = Math.min(w, h);
        var mx = Math.max(w, h);
        if (mn < minPt * 0.35 && mx / Math.max(mn, 0.01) > 6) return true;
        if (mn < mmToPt(1.2)) return true;
        return false;
    }

    function isCropMarkName(item) {
        try {
            var nm = item.name || "";
            return nm === "CropMark" || nm === "CropMarks";
        } catch (e) {}
        return false;
    }

    function looksLikeFrame(item, minPt, ignoreSkipLayer) {
        var b, s, t;
        if (!item) return false;
        if (isHiddenItem(item)) return false;
        t = item.typename;
        if (t === "TextFrame") return false;
        if (!ignoreSkipLayer && skipLayerName(itemLayerName(item))) return false;
        if (isCropMarkName(item)) return false;
        if (t !== "PathItem" && t !== "CompoundPathItem" && t !== "GroupItem") return false;
        b = geom(item);
        if (!b) return false;
        s = sizeOf(b);
        if (s.w < minPt || s.h < minPt) return false;
        if (looksLikeLine(s.w, s.h, minPt)) return false;
        if (t === "PathItem") {
            try {
                if (!item.closed && (!item.pathPoints || item.pathPoints.length < 4)) return false;
            } catch (ePts) {}
            if (isDarkFill(item) && !isGuideItem(item)) return false;
        }
        return true;
    }

    function collectFromLayer(layer, out, ignoreSkipLayer) {
        var items, subs, i;
        if (!layer || !layer.visible) return;
        if (!ignoreSkipLayer) {
            if (skipLayerName(layer.name)) return;
        } else {
            if (layer.name === COPY_LAYER || layer.name === "TenFile") return;
        }
        try {
            items = layer.pageItems;
            for (i = 0; i < items.length; i++) {
                out.push(items[i]);
            }
        } catch (e2) {}
        try {
            subs = layer.layers;
            for (i = 0; i < subs.length; i++) {
                collectFromLayer(subs[i], out, ignoreSkipLayer);
            }
        } catch (e3) {}
    }

    function collectTopLevel(doc, ignoreSkipLayer) {
        var out = [];
        var li;
        for (li = 0; li < doc.layers.length; li++) {
            collectFromLayer(doc.layers[li], out, ignoreSkipLayer);
        }
        return out;
    }

    function expandCompoundFrames(item, minPt, out, ignoreSkipLayer) {
        var ps, i, p, found;
        try { ps = item.pathItems; } catch (e) { return false; }
        if (!ps || ps.length < 2) return false;
        found = [];
        for (i = 0; i < ps.length; i++) {
            p = ps[i];
            if (looksLikeFrame(p, minPt, ignoreSkipLayer)) found.push(p);
        }
        if (found.length < 2) return false;
        for (i = 0; i < found.length; i++) out.push(found[i]);
        return true;
    }

    function expandFrameGroup(item, minPt, src, out, ignoreSkipLayer) {
        var kids, frameKids, i, k;
        if (!item || item === src) return;
        if (isHiddenItem(item)) return;
        if (isCropMarkName(item)) return;
        if (item.typename === "CompoundPathItem") {
            if (expandCompoundFrames(item, minPt, out, ignoreSkipLayer)) return;
            if (looksLikeFrame(item, minPt, ignoreSkipLayer)) out.push(item);
            return;
        }
        if (item.typename !== "GroupItem") {
            if (looksLikeFrame(item, minPt, ignoreSkipLayer)) out.push(item);
            return;
        }
        kids = getDirectChildren(item);
        frameKids = [];
        for (i = 0; i < kids.length; i++) {
            k = kids[i];
            if (k === src) continue;
            if (isHiddenItem(k)) continue;
            if (k.typename === "GroupItem") {
                expandFrameGroup(k, minPt, src, out, ignoreSkipLayer);
            } else if (k.typename === "CompoundPathItem") {
                if (!expandCompoundFrames(k, minPt, out, ignoreSkipLayer) && looksLikeFrame(k, minPt, ignoreSkipLayer)) {
                    frameKids.push(k);
                }
            } else if (looksLikeFrame(k, minPt, ignoreSkipLayer)) {
                frameKids.push(k);
            }
        }
        if (frameKids.length >= 2) {
            for (i = 0; i < frameKids.length; i++) out.push(frameKids[i]);
            return;
        }
        if (frameKids.length === 1 && kids.length === 1) {
            out.push(frameKids[0]);
            return;
        }
        if (looksLikeFrame(item, minPt, ignoreSkipLayer) && !isDarkFill(item)) out.push(item);
    }

    function collectOrthogonalSegments(item, minPt, src, hSegs, vSegs, state, ignoreSkipLayer) {
        var t, kids, ps, i, pts, n, p1, p2, a1, a2, dx, dy;
        if (!item || item === src) return;
        if (state.count > 15000) return;
        if (isHiddenItem(item)) return;
        if (!ignoreSkipLayer && skipLayerName(itemLayerName(item))) return;
        if (isCropMarkName(item)) return;
        t = item.typename;
        if (t === "GroupItem") {
            kids = getDirectChildren(item);
            for (i = 0; i < kids.length; i++) {
                collectOrthogonalSegments(kids[i], minPt, src, hSegs, vSegs, state, ignoreSkipLayer);
            }
            return;
        }
        if (t === "CompoundPathItem") {
            try { ps = item.pathItems; } catch (e) { ps = null; }
            if (ps) {
                for (i = 0; i < ps.length; i++) {
                    collectOrthogonalSegments(ps[i], minPt, src, hSegs, vSegs, state, ignoreSkipLayer);
                }
            }
            return;
        }
        if (t !== "PathItem") return;
        state.count++;
        try { pts = item.pathPoints; } catch (e2) { return; }
        if (!pts || pts.length < 2) return;
        n = pts.length;
        for (i = 0; i < n; i++) {
            if (i === n - 1 && !item.closed) break;
            p1 = pts[i];
            p2 = pts[(i + 1) % n];
            a1 = p1.anchor;
            a2 = p2.anchor;
            dx = Math.abs(a2[0] - a1[0]);
            dy = Math.abs(a2[1] - a1[1]);
            if (dy <= 0.6 && dx >= minPt) {
                hSegs.push({
                    y: (a1[1] + a2[1]) / 2,
                    x1: Math.min(a1[0], a2[0]),
                    x2: Math.max(a1[0], a2[0])
                });
            } else if (dx <= 0.6 && dy >= minPt) {
                vSegs.push({
                    x: (a1[0] + a2[0]) / 2,
                    y1: Math.min(a1[1], a2[1]),
                    y2: Math.max(a1[1], a2[1])
                });
            }
        }
    }

    function mergeCollinearSegments(segs, axisKey, startKey, endKey, axisTol, gapTol) {
        var groups = [];
        var i, j, s, g, out, cur;
        if (!segs.length) return [];
        segs.sort(function (a, b) { return a[axisKey] - b[axisKey]; });
        for (i = 0; i < segs.length; i++) {
            s = segs[i];
            if (!groups.length || Math.abs(s[axisKey] - groups[groups.length - 1].coord) > axisTol) {
                groups.push({ coord: s[axisKey], sum: s[axisKey], count: 1, list: [s] });
            } else {
                g = groups[groups.length - 1];
                g.sum += s[axisKey];
                g.count++;
                g.coord = g.sum / g.count;
                g.list.push(s);
            }
        }
        out = [];
        for (i = 0; i < groups.length; i++) {
            g = groups[i];
            g.list.sort(function (a, b) { return a[startKey] - b[startKey]; });
            cur = {};
            cur[axisKey] = g.coord;
            cur[startKey] = g.list[0][startKey];
            cur[endKey] = g.list[0][endKey];
            for (j = 1; j < g.list.length; j++) {
                s = g.list[j];
                if (s[startKey] <= cur[endKey] + gapTol) {
                    if (s[endKey] > cur[endKey]) cur[endKey] = s[endKey];
                } else {
                    out.push(cur);
                    cur = {};
                    cur[axisKey] = g.coord;
                    cur[startKey] = s[startKey];
                    cur[endKey] = s[endKey];
                }
            }
            out.push(cur);
        }
        return out;
    }

    function segsIntersect(h, v, tol) {
        return v.x >= h.x1 - tol && v.x <= h.x2 + tol &&
            h.y >= v.y1 - tol && h.y <= v.y2 + tol;
    }

    function uniqueSorted(vals, tol, desc) {
        var out = [];
        var i;
        vals.sort(function (a, b) { return desc ? (b - a) : (a - b); });
        for (i = 0; i < vals.length; i++) {
            if (!out.length || Math.abs(vals[i] - out[out.length - 1]) > tol) {
                out.push(vals[i]);
            }
        }
        return out;
    }

    function framesFromGridLines(items, minPt, src, ab, ignoreSkipLayer) {
        var hRaw = [];
        var vRaw = [];
        var state = { count: 0 };
        var i, b;
        for (i = 0; i < items.length; i++) {
            if (items[i] === src) continue;
            b = geom(items[i]);
            if (ab && b && !rectsOverlap(b, ab)) continue;
            collectOrthogonalSegments(items[i], minPt, src, hRaw, vRaw, state, ignoreSkipLayer);
        }
        if (hRaw.length < 2 || vRaw.length < 2) return [];

        var hSegs = mergeCollinearSegments(hRaw, "y", "x1", "x2", 0.9, 1.5);
        var vSegs = mergeCollinearSegments(vRaw, "x", "y1", "y2", 0.9, 1.5);
        var tol = 1.5;
        var hVis = [];
        var vVis = [];
        var cells = [];
        var hi, vi, q, node, ch, cv, xs, ys, r, c, x1, x2, yTop, yBot;

        function hasH(compH, y, xa, xb) {
            var k, seg;
            for (k = 0; k < compH.length; k++) {
                seg = compH[k];
                if (Math.abs(seg.y - y) <= tol && seg.x1 <= xa + tol && seg.x2 >= xb - tol) return true;
            }
            return false;
        }

        function hasV(compV, x, yb, yt) {
            var k, seg;
            for (k = 0; k < compV.length; k++) {
                seg = compV[k];
                if (Math.abs(seg.x - x) <= tol && seg.y1 <= yb + tol && seg.y2 >= yt - tol) return true;
            }
            return false;
        }

        for (hi = 0; hi < hSegs.length; hi++) {
            if (hVis[hi]) continue;
            ch = [];
            cv = [];
            q = [{ type: "h", idx: hi }];
            hVis[hi] = 1;
            while (q.length) {
                node = q.pop();
                if (node.type === "h") {
                    ch.push(hSegs[node.idx]);
                    for (vi = 0; vi < vSegs.length; vi++) {
                        if (!vVis[vi] && segsIntersect(hSegs[node.idx], vSegs[vi], tol)) {
                            vVis[vi] = 1;
                            q.push({ type: "v", idx: vi });
                        }
                    }
                } else {
                    cv.push(vSegs[node.idx]);
                    for (i = 0; i < hSegs.length; i++) {
                        if (!hVis[i] && segsIntersect(hSegs[i], vSegs[node.idx], tol)) {
                            hVis[i] = 1;
                            q.push({ type: "h", idx: i });
                        }
                    }
                }
            }
            if (ch.length < 2 || cv.length < 2) continue;
            xs = [];
            ys = [];
            for (i = 0; i < cv.length; i++) xs.push(cv[i].x);
            for (i = 0; i < ch.length; i++) ys.push(ch[i].y);
            xs = uniqueSorted(xs, 1.0, false);
            ys = uniqueSorted(ys, 1.0, true);
            if (xs.length < 2 || ys.length < 2) continue;

            for (r = 0; r < ys.length - 1; r++) {
                yTop = ys[r];
                yBot = ys[r + 1];
                if (yTop - yBot < minPt) continue;
                for (c = 0; c < xs.length - 1; c++) {
                    x1 = xs[c];
                    x2 = xs[c + 1];
                    if (x2 - x1 < minPt) continue;
                    if (hasH(ch, yTop, x1, x2) && hasH(ch, yBot, x1, x2) &&
                        hasV(cv, x1, yBot, yTop) && hasV(cv, x2, yBot, yTop)) {
                        b = [x1, yTop, x2, yBot];
                        if (!ab || centerOnArtboard(b, ab)) {
                            cells.push({
                                isVirtual: true,
                                bounds: b
                            });
                        }
                    }
                }
            }
        }
        return cells;
    }

    function dedupeFrames(frames) {
        var out = [];
        var i, j, ba, bb, ca, cb, sa, sb, dup;
        for (i = 0; i < frames.length; i++) {
            ba = geom(frames[i]);
            if (!ba) continue;
            ca = centerOf(ba);
            sa = sizeOf(ba);
            dup = false;
            for (j = 0; j < out.length; j++) {
                bb = geom(out[j]);
                cb = centerOf(bb);
                sb = sizeOf(bb);
                if (Math.abs(ca[0] - cb[0]) <= 1.5 && Math.abs(ca[1] - cb[1]) <= 1.5 &&
                    Math.abs(sa.w - sb.w) <= 1.5 && Math.abs(sa.h - sb.h) <= 1.5) {
                    dup = true;
                    break;
                }
            }
            if (!dup) out.push(frames[i]);
        }
        return out;
    }

    function rectContainsCenter(outerB, innerB) {
        var c = centerOf(innerB);
        return c[0] > outerB[0] + 0.5 && c[0] < outerB[2] - 0.5 &&
            c[1] < outerB[1] - 0.5 && c[1] > outerB[3] + 0.5;
    }

    function dropOuterContainers(frames) {
        if (frames.length <= 2) return frames;
        var out = [];
        var i, j, k, bi, bj, si, sj, areaI, innerList, cj, ck, merged, totalInnerArea;
        for (i = 0; i < frames.length; i++) {
            bi = geom(frames[i]);
            if (!bi) continue;
            si = sizeOf(bi);
            areaI = si.w * si.h;
            if (areaI <= 0) continue;
            innerList = [];
            for (j = 0; j < frames.length; j++) {
                if (i === j) continue;
                bj = geom(frames[j]);
                if (!bj) continue;
                sj = sizeOf(bj);
                if (sj.w < si.w - 2 && sj.h < si.h - 2 && rectContainsCenter(bi, bj)) {
                    cj = centerOf(bj);
                    merged = false;
                    for (k = 0; k < innerList.length; k++) {
                        ck = innerList[k].c;
                        if (Math.abs(cj[0] - ck[0]) <= Math.max(2, Math.min(sj.w, innerList[k].w) * 0.5) &&
                            Math.abs(cj[1] - ck[1]) <= Math.max(2, Math.min(sj.h, innerList[k].h) * 0.5)) {
                            if (sj.w * sj.h > innerList[k].area) {
                                innerList[k] = { c: cj, w: sj.w, h: sj.h, area: sj.w * sj.h };
                            }
                            merged = true;
                            break;
                        }
                    }
                    if (!merged) {
                        innerList.push({ c: cj, w: sj.w, h: sj.h, area: sj.w * sj.h });
                    }
                }
            }
            if (innerList.length >= 2) {
                totalInnerArea = 0;
                for (k = 0; k < innerList.length; k++) totalInnerArea += innerList[k].area;
                if (totalInnerArea >= areaI * 0.18) {
                    continue;
                }
            }
            out.push(frames[i]);
        }
        return out.length ? out : frames;
    }

    function dropInnerHoles(frames, src) {
        if (frames.length <= 1) return frames;
        var sb = geom(src);
        var ss = sb ? sizeOf(sb) : null;
        var out = [];
        var i, j, bi, bj, si, sj, isHole;
        for (i = 0; i < frames.length; i++) {
            bi = geom(frames[i]);
            if (!bi) continue;
            si = sizeOf(bi);
            isHole = false;
            for (j = 0; j < frames.length; j++) {
                if (i === j) continue;
                bj = geom(frames[j]);
                if (!bj) continue;
                sj = sizeOf(bj);
                if (si.w < sj.w * 0.35 && si.h < sj.h * 0.35 && rectContainsCenter(bj, bi)) {
                    if (!ss || ss.w > si.w * 1.4 || ss.h > si.h * 1.4) {
                        isHole = true;
                        break;
                    }
                }
            }
            if (!isHole) out.push(frames[i]);
        }
        return out.length ? out : frames;
    }

    function clusterBySize(frames) {
        var clusters = [];
        var i, j, b, s, cl, matched;
        for (i = 0; i < frames.length; i++) {
            b = geom(frames[i]);
            if (!b) continue;
            s = sizeOf(b);
            matched = false;
            for (j = 0; j < clusters.length; j++) {
                cl = clusters[j];
                if (Math.abs(s.w - cl.w) <= cl.w * 0.12 + 1.5 &&
                    Math.abs(s.h - cl.h) <= cl.h * 0.12 + 1.5) {
                    cl.items.push(frames[i]);
                    cl.sumW += s.w;
                    cl.sumH += s.h;
                    cl.w = cl.sumW / cl.items.length;
                    cl.h = cl.sumH / cl.items.length;
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                clusters.push({
                    w: s.w,
                    h: s.h,
                    sumW: s.w,
                    sumH: s.h,
                    items: [frames[i]]
                });
            }
        }
        for (i = 0; i < clusters.length; i++) {
            sortFrames(clusters[i].items);
            b = geom(clusters[i].items[0]);
            clusters[i].topY = b ? b[1] : 0;
            clusters[i].label = round2(ptToMm(clusters[i].w)) + " × " +
                round2(ptToMm(clusters[i].h)) + " mm (" + clusters[i].items.length + " ô)";
        }
        clusters.sort(function (a, b) { return b.topY - a.topY; });
        return clusters;
    }

    function pickBestClusterIndex(clusters, src) {
        if (!clusters.length) return -1;
        if (clusters.length === 1) return 0;
        var sb = geom(src);
        var ss = sb ? sizeOf(sb) : null;
        var bestIdx = 0;
        var bestScore = 1e9;
        var i, cl, score, maxCount = -1, maxIdx = 0;
        for (i = 0; i < clusters.length; i++) {
            cl = clusters[i];
            if (cl.items.length > maxCount) {
                maxCount = cl.items.length;
                maxIdx = i;
            }
            if (ss && ss.w > 0 && ss.h > 0) {
                score = Math.abs(cl.w - ss.w) / Math.max(cl.w, ss.w, 1) +
                    Math.abs(cl.h - ss.h) / Math.max(cl.h, ss.h, 1);
                if (score < bestScore) {
                    bestScore = score;
                    bestIdx = i;
                }
            }
        }
        if (bestScore <= 0.45) return bestIdx;
        return maxIdx;
    }

    function scanAutoFrames(doc, src, onlyActiveAB, ignoreSkipLayer) {
        var minPt = mmToPt(MIN_FRAME_MM);
        var tops = collectTopLevel(doc, ignoreSkipLayer);
        var raw = [];
        var ab = onlyActiveAB ? activeArtboardRect(doc) : null;
        var i, item, b, gridCells, filtered;
        for (i = 0; i < tops.length; i++) {
            item = tops[i];
            if (item === src) continue;
            b = geom(item);
            if (!b) continue;
            if (ab && !rectsOverlap(b, ab)) continue;
            expandFrameGroup(item, minPt, src, raw, ignoreSkipLayer);
        }
        if (ab && raw.length) {
            filtered = [];
            for (i = 0; i < raw.length; i++) {
                b = geom(raw[i]);
                if (b && centerOnArtboard(b, ab)) filtered.push(raw[i]);
            }
            raw = filtered;
        }
        raw = dedupeFrames(raw);
        gridCells = framesFromGridLines(tops, minPt, src, ab, ignoreSkipLayer);
        if (gridCells.length > 0) {
            raw = dedupeFrames(raw.concat(gridCells));
        }
        raw = dropOuterContainers(raw);
        raw = dropInnerHoles(raw, src);
        return raw;
    }

    function autoFrames(doc, src, onlyActiveAB) {
        var raw = scanAutoFrames(doc, src, onlyActiveAB, false);
        if (!raw.length) {
            raw = scanAutoFrames(doc, src, onlyActiveAB, true);
        }
        return raw;
    }

    function isMediaSource(item) {
        if (!item) return false;
        var t = item.typename;
        if (t === "PlacedItem" || t === "RasterItem") return true;
        if (t === "GroupItem") {
            try {
                if (item.placedItems && item.placedItems.length > 0) return true;
                if (item.rasterItems && item.rasterItems.length > 0) return true;
            } catch (e) {}
        }
        return false;
    }

    function pickSource(sel) {
        var i;
        var media = [];
        var dark = [];
        if (sel.length === 1) return sel[0];
        for (i = 0; i < sel.length; i++) {
            if (isMediaSource(sel[i])) media.push(sel[i]);
            if (isDarkFill(sel[i])) dark.push(sel[i]);
        }
        if (media.length >= 1) return media[0];
        if (dark.length >= 1) return dark[0];
        return sel[0];
    }

    function framesFromSelection(sel, src, minPt) {
        var out = [];
        var i, gridCells;
        for (i = 0; i < sel.length; i++) {
            if (sel[i] === src) continue;
            expandFrameGroup(sel[i], minPt, src, out, true);
        }
        out = dedupeFrames(out);
        gridCells = framesFromGridLines(sel, minPt, src, null, true);
        if (gridCells.length > 0) {
            out = dedupeFrames(out.concat(gridCells));
        }
        out = dropOuterContainers(out);
        out = dropInnerHoles(out, src);
        return out;
    }

    function sortFrames(frames) {
        var tol = mmToPt(0.8);
        frames.sort(function (a, b) {
            var ba = geom(a);
            var bb = geom(b);
            if (!ba || !bb) return 0;
            var ya = (ba[1] + ba[3]) / 2;
            var yb = (bb[1] + bb[3]) / 2;
            if (Math.abs(ya - yb) > tol) return (yb - ya);
            var xa = (ba[0] + ba[2]) / 2;
            var xb = (bb[0] + bb[2]) / 2;
            return xa - xb;
        });
        return frames;
    }

    function diagnoseNoFrames(doc, src, onlyActiveAB) {
        var skippedLayers = [];
        var hiddenLayers = [];
        var counts = {};
        var outsideAB = 0;
        var ab = onlyActiveAB ? activeArtboardRect(doc) : null;

        function scanLayer(layer) {
            var i, items, subs, it, b, t;
            if (!layer) return;
            if (!layer.visible) {
                hiddenLayers.push(layer.name);
                return;
            }
            if (skipLayerName(layer.name)) {
                try {
                    if (layer.pageItems.length > 0) skippedLayers.push(layer.name + "(" + layer.pageItems.length + ")");
                } catch (e0) {
                    skippedLayers.push(layer.name);
                }
                return;
            }
            try {
                items = layer.pageItems;
                for (i = 0; i < items.length; i++) {
                    it = items[i];
                    if (it === src) continue;
                    b = geom(it);
                    if (ab && b && !rectsOverlap(b, ab)) {
                        outsideAB++;
                        continue;
                    }
                    t = it.typename || "Unknown";
                    counts[t] = (counts[t] || 0) + 1;
                }
            } catch (e2) {}
            try {
                subs = layer.layers;
                for (i = 0; i < subs.length; i++) scanLayer(subs[i]);
            } catch (e3) {}
        }

        var li, k, parts = [], typeParts = [];
        for (li = 0; li < doc.layers.length; li++) scanLayer(doc.layers[li]);

        for (k in counts) {
            if (counts.hasOwnProperty(k)) typeParts.push(k + ":" + counts[k]);
        }
        if (typeParts.length) parts.push("Trên artboard thấy: " + typeParts.join(", "));
        if (outsideAB > 0) parts.push("Ngoài artboard hiện tại: " + outsideAB + " đối tượng");
        if (skippedLayers.length) parts.push("Layer bỏ qua: " + skippedLayers.join(", "));
        if (hiddenLayers.length) parts.push("Layer đang ẩn: " + hiddenLayers.join(", "));
        if (counts.PlacedItem || counts.RasterItem || counts.SymbolItem || counts.PluginItem) {
            parts.push("Gợi ý: khung là file liên kết/ảnh/Symbol thì cần Embed/Expand trước.");
        }
        return parts.join("\n");
    }

    function resolve(doc, onlyActiveAB) {
        var oldCS = null;
        try {
            oldCS = app.coordinateSystem;
            app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
        } catch (eCS) {}

        var result;
        try {
            if (!doc.selection || doc.selection.length === 0) {
                result = { error: "Hãy chọn tem (hoặc ảnh)." };
            } else {
                var sel = selectionToArray(doc.selection);
                var src = pickSource(sel);
                var minPt = mmToPt(MIN_FRAME_MM);
                var frames = [];
                if (sel.length > 1) {
                    frames = framesFromSelection(sel, src, minPt);
                }
                if (!frames.length) {
                    frames = autoFrames(doc, src, onlyActiveAB);
                }
                if (!frames.length) {
                    var diag = diagnoseNoFrames(doc, src, onlyActiveAB);
                    result = {
                        error: "Không tìm thấy khung ô.\nChọn tem, hoặc chọn tem + các ô." + (diag ? ("\n" + diag) : ""),
                        src: src,
                        frames: [],
                        clusters: []
                    };
                } else {
                    var clusters = clusterBySize(frames);
                    result = {
                        src: src,
                        frames: sortFrames(frames),
                        clusters: clusters,
                        defaultClusterIdx: pickBestClusterIndex(clusters, src),
                        error: ""
                    };
                }
            }
        } catch (eRes) {
            result = { error: "Lỗi quét khung: " + eRes.message, frames: [], clusters: [] };
        }

        try {
            if (oldCS !== null) app.coordinateSystem = oldCS;
        } catch (eCS2) {}

        return result;
    }

    function isSelfOrAncestor(item, target) {
        var cur = target;
        while (cur) {
            if (cur === item) return true;
            try { cur = cur.parent; } catch (e) { break; }
            if (!cur || cur.typename === "Document" || cur.typename === "Application") break;
        }
        return false;
    }

    function collectLayerDirectItems(layer) {
        var kids = [];
        var items = layer.pageItems;
        var i;
        for (i = 0; i < items.length; i++) {
            try {
                if (items[i].parent === layer) kids.push(items[i]);
            } catch (e) {}
        }
        return kids;
    }

    function rectsOverlap(a, b) {
        if (!a || !b) return false;
        return a[0] < b[2] + 0.5 && a[2] > b[0] - 0.5 &&
            a[1] > b[3] - 0.5 && a[3] < b[1] + 0.5;
    }

    function removeOldCopiesOnArtboard(item, ab, src, keepGroup) {
        if (!item || item === keepGroup || item === src) return;
        var b = geom(item);
        if (!b) return;
        if (!rectsOverlap(b, ab)) return;
        if (centerOnArtboard(b, ab)) {
            if (isSelfOrAncestor(item, src) && (item.name || "") !== COPY_NAME) return;
            try { item.remove(); } catch (e1) {}
            return;
        }
        // Nếu là group cũ trải dài nhiều artboard -> chỉ xóa các con nằm trên artboard hiện tại
        if (item.typename === "GroupItem") {
            var kids = getDirectChildren(item);
            var k, kb;
            for (k = kids.length - 1; k >= 0; k--) {
                if (kids[k] === keepGroup || kids[k] === src) continue;
                kb = geom(kids[k]);
                if (kb && centerOnArtboard(kb, ab)) {
                    try { kids[k].remove(); } catch (e2) {}
                }
            }
            try {
                if (item.pageItems.length === 0) item.remove();
            } catch (e3) {}
        }
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Copy tem vào ô");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 430;

    w.add("statictext", undefined, "Chọn tem/ảnh cần dàn. Khung ô: nét/outline, lưới đường thẳng, guides, layer template. Bỏ crop mark và dấu tâm nhỏ.", { multiline: true });

    var chkAB = w.add("checkbox", undefined, "Chỉ artboard đang dùng");
    chkAB.value = sv(saved, "onlyAB", "1") !== "0";

    var chkReplace = w.add("checkbox", undefined, "Xóa bản copy cũ trên artboard này (layer Tem)");
    chkReplace.value = sv(saved, "replace", "1") !== "0";

    function syncReplaceLabel() {
        chkReplace.text = chkAB.value
            ? "Xóa bản copy cũ trên artboard này (layer Tem)"
            : "Xóa toàn bộ bản copy cũ trên mọi trang (layer Tem)";
    }
    syncReplaceLabel();

    var groupRow = w.add("group");
    groupRow.orientation = "row";
    groupRow.alignChildren = ["left", "center"];
    groupRow.add("statictext", undefined, "Nhóm ô:");
    var ddGroup = groupRow.add("dropdownlist", undefined, []);
    ddGroup.preferredSize.width = 320;

    var info = w.add("statictext", undefined, "", { multiline: true });
    info.preferredSize = [400, 76];

    var lastResolved = null;

    function activeFramesFromSelection() {
        if (!lastResolved || lastResolved.error) return [];
        var clusters = lastResolved.clusters || [];
        if (clusters.length <= 1) return lastResolved.frames;
        var selIdx = ddGroup.selection ? ddGroup.selection.index : 0;
        if (selIdx >= 0 && selIdx < clusters.length) {
            return clusters[selIdx].items;
        }
        return lastResolved.frames;
    }

    function updateInfoText() {
        if (!lastResolved || lastResolved.error) {
            info.text = lastResolved ? lastResolved.error : "";
            return;
        }
        var frames = activeFramesFromSelection();
        var sb = geom(lastResolved.src);
        var ss = sb ? sizeOf(sb) : { w: 0, h: 0 };
        info.text = "Tem " + round2(ptToMm(ss.w)) + " × " + round2(ptToMm(ss.h)) +
            " mm\nSẽ copy vào " + frames.length + " ô (căn giữa, không scale)";
    }

    function refreshAll() {
        lastResolved = resolve(app.activeDocument, chkAB.value);
        ddGroup.removeAll();
        if (lastResolved.error || !lastResolved.clusters || lastResolved.clusters.length === 0) {
            ddGroup.add("item", "(Không có khung ô)");
            ddGroup.selection = 0;
            ddGroup.enabled = false;
            updateInfoText();
            return;
        }
        var clusters = lastResolved.clusters;
        var i;
        if (clusters.length === 1) {
            ddGroup.add("item", clusters[0].label);
            ddGroup.selection = 0;
            ddGroup.enabled = false;
        } else {
            for (i = 0; i < clusters.length; i++) {
                ddGroup.add("item", clusters[i].label);
            }
            ddGroup.add("item", "Tất cả (" + lastResolved.frames.length + " ô)");
            ddGroup.selection = lastResolved.defaultClusterIdx >= 0 ? lastResolved.defaultClusterIdx : 0;
            ddGroup.enabled = true;
        }
        updateInfoText();
    }

    chkAB.onClick = function () {
        syncReplaceLabel();
        refreshAll();
    };
    chkReplace.onClick = updateInfoText;
    ddGroup.onChange = updateInfoText;
    refreshAll();

    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Copy vào ô");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        try {
            if (!lastResolved) refreshAll();
            if (lastResolved.error) {
                alert(lastResolved.error);
                return;
            }
            var frames = activeFramesFromSelection();
            if (!frames.length) {
                alert("Không tìm thấy khung ô.");
                return;
            }
            if (frames.length > 800) {
                if (!confirm("Sẽ copy vào " + frames.length + " ô. Tiếp tục?")) return;
            }
            pending = {
                src: lastResolved.src,
                frames: frames,
                onlyAB: chkAB.value,
                replace: chkReplace.value
            };
            saveSettings({
                onlyAB: chkAB.value ? "1" : "0",
                replace: chkReplace.value ? "1" : "0"
            });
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

    var prog = null;
    try {
        var doc = app.activeDocument;
        var src = pending.src;
        var frames = pending.frames;
        var srcB = geom(src);
        if (!srcB) throw new Error("Không đọc được tem.");
        var srcC = centerOf(srcB);

        var targets = [];
        var i, fb;
        for (i = 0; i < frames.length; i++) {
            fb = geom(frames[i]);
            if (fb) targets.push(centerOf(fb));
        }
        if (!targets.length) throw new Error("Không đọc được tọa độ khung ô.");

        var layer = getOrCreateLayer(doc, COPY_LAYER);
        var oldItems = pending.replace ? collectLayerDirectItems(layer) : [];
        bringLayerToFront(doc, layer);
        deselectAll(doc);

        var g = layer.groupItems.add();
        g.name = COPY_NAME;

        if (targets.length >= 40) {
            prog = new Window("palette", "Copy tem vào ô");
            prog.alignChildren = "fill";
            prog.st = prog.add("statictext", undefined, "Đang copy...");
            prog.st.preferredSize.width = 240;
            prog.show();
            app.redraw();
        }

        var dup, fc, dx, dy;
        for (i = 0; i < targets.length; i++) {
            fc = targets[i];
            dup = src.duplicate(g, ElementPlacement.PLACEATEND);
            dx = fc[0] - srcC[0];
            dy = fc[1] - srcC[1];
            dup.translate(dx, dy);
            if (prog && (i % 20 === 0)) {
                prog.st.text = "Ô " + (i + 1) + " / " + targets.length;
                app.redraw();
            }
        }

        if (pending.replace && oldItems.length) {
            var curAB = pending.onlyAB ? activeArtboardRect(doc) : null;
            for (i = oldItems.length - 1; i >= 0; i--) {
                try {
                    if (oldItems[i] === g) continue;
                    if (oldItems[i] === src) continue;
                    if (curAB) {
                        removeOldCopiesOnArtboard(oldItems[i], curAB, src, g);
                    } else {
                        if (isSelfOrAncestor(oldItems[i], src) && (oldItems[i].name || "") !== COPY_NAME) continue;
                        oldItems[i].remove();
                    }
                } catch (eRem) {}
            }
        }

        if (prog) {
            try { prog.close(); } catch (eP) {}
            prog = null;
        }
        deselectAll(doc);
        try { doc.selection = [g]; } catch (eSel) {}
        app.redraw();
        alert("Đã copy tem vào " + targets.length + " ô.\nLayer: " + COPY_LAYER);
    } catch (eRun) {
        if (prog) {
            try { prog.close(); } catch (eP2) {}
            prog = null;
        }
        alert("Không copy được.\n" + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

})();
