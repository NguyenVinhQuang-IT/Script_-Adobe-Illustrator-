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
            try {
                if (items[i].parent === group) out.push(items[i]);
            } catch (e2) {}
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
                return k >= 40 || (c.cyan + c.magenta + c.yellow + k) >= 80;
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

    function looksLikeFrame(item, minPt) {
        var b, s, t;
        if (!item) return false;
        if (isHiddenItem(item)) return false;
        t = item.typename;
        if (t === "TextFrame") return false;
        if (skipLayerName(itemLayerName(item))) return false;
        try {
            if ((item.name || "") === "CropMark" || (item.name || "") === "CropMarks") return false;
        } catch (e) {}
        if (t !== "PathItem" && t !== "CompoundPathItem" && t !== "GroupItem") return false;
        b = geom(item);
        if (!b) return false;
        s = sizeOf(b);
        if (s.w < minPt || s.h < minPt) return false;
        if (looksLikeLine(s.w, s.h, minPt)) return false;
        if (t === "PathItem" && isDarkFill(item) && !isGuideItem(item)) return false;
        return true;
    }

    function collectTopLevel(doc) {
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

    function expandCompoundFrames(item, minPt, out) {
        var ps, i, p, found;
        try { ps = item.pathItems; } catch (e) { return false; }
        if (!ps || ps.length < 2) return false;
        found = [];
        for (i = 0; i < ps.length; i++) {
            p = ps[i];
            if (looksLikeFrame(p, minPt)) found.push(p);
        }
        if (found.length < 2) return false;
        for (i = 0; i < found.length; i++) out.push(found[i]);
        return true;
    }

    function expandFrameGroup(item, minPt, src, out) {
        var kids, frameKids, i, k;
        if (item === src) return;
        if (item.typename === "CompoundPathItem") {
            if (expandCompoundFrames(item, minPt, out)) return;
            if (looksLikeFrame(item, minPt)) out.push(item);
            return;
        }
        if (item.typename !== "GroupItem") {
            if (looksLikeFrame(item, minPt)) out.push(item);
            return;
        }
        kids = getDirectChildren(item);
        frameKids = [];
        for (i = 0; i < kids.length; i++) {
            k = kids[i];
            if (k === src) continue;
            if (k.typename === "GroupItem") {
                expandFrameGroup(k, minPt, src, out);
            } else if (looksLikeFrame(k, minPt)) {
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
        if (looksLikeFrame(item, minPt) && !isDarkFill(item)) out.push(item);
    }

    function median(arr) {
        var a = arr.slice(0);
        var m;
        a.sort(function (x, y) { return x - y; });
        m = Math.floor(a.length / 2);
        if (!a.length) return 0;
        if (a.length % 2) return a[m];
        return (a[m - 1] + a[m]) / 2;
    }

    function filterSimilarSize(items) {
        var widths = [];
        var heights = [];
        var i, b, s, mw, mh, out;
        if (items.length <= 2) return items;
        for (i = 0; i < items.length; i++) {
            b = geom(items[i]);
            if (!b) continue;
            s = sizeOf(b);
            widths.push(s.w);
            heights.push(s.h);
        }
        mw = median(widths);
        mh = median(heights);
        out = [];
        for (i = 0; i < items.length; i++) {
            b = geom(items[i]);
            if (!b) continue;
            s = sizeOf(b);
            if (Math.abs(s.w - mw) <= mw * 0.18 + 1 && Math.abs(s.h - mh) <= mh * 0.18 + 1) {
                out.push(items[i]);
            }
        }
        return out.length ? out : items;
    }

    function autoFrames(doc, src, onlyActiveAB) {
        var minPt = mmToPt(MIN_FRAME_MM);
        var tops = collectTopLevel(doc);
        var raw = [];
        var ab = onlyActiveAB ? activeArtboardRect(doc) : null;
        var i, item, b;
        for (i = 0; i < tops.length; i++) {
            item = tops[i];
            if (item === src) continue;
            b = geom(item);
            if (!b) continue;
            if (ab && !centerOnArtboard(b, ab)) continue;
            expandFrameGroup(item, minPt, src, raw);
        }
        return filterSimilarSize(raw);
    }

    function pickSource(sel) {
        var i;
        var dark = [];
        if (sel.length === 1) return sel[0];
        for (i = 0; i < sel.length; i++) {
            if (isDarkFill(sel[i])) dark.push(sel[i]);
        }
        if (dark.length === 1) return dark[0];
        if (dark.length > 1) return dark[0];
        return sel[0];
    }

    function framesFromSelection(sel, src, minPt) {
        var out = [];
        var i;
        for (i = 0; i < sel.length; i++) {
            if (sel[i] === src) continue;
            expandFrameGroup(sel[i], minPt, src, out);
        }
        return filterSimilarSize(out);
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

    function resolve(doc, onlyActiveAB) {
        if (!doc.selection || doc.selection.length === 0) {
            return { error: "Hãy chọn tem (ô đen)." };
        }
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
            return {
                error: "Không tìm thấy khung ô.\nChọn tem, hoặc chọn tem + các ô.",
                src: src,
                frames: []
            };
        }
        return { src: src, frames: sortFrames(frames), error: "" };
    }

    function clearCopyLayer(doc) {
        var layer = getOrCreateLayer(doc, COPY_LAYER);
        var kids = [];
        var items = layer.pageItems;
        var i;
        for (i = 0; i < items.length; i++) {
            try {
                if (items[i].parent === layer) kids.push(items[i]);
            } catch (e) {}
        }
        for (i = kids.length - 1; i >= 0; i--) {
            try { kids[i].remove(); } catch (e2) {}
        }
        return layer;
    }

    var saved = loadSettings();

    var w = new Window("dialog", "Copy tem vào ô");
    w.alignChildren = "fill";
    w.spacing = 8;
    w.margins = 12;
    w.preferredSize.width = 420;

    w.add("statictext", undefined, "Chọn tem (ô đen). Khung ô: nét/outline, guides, layer template. Bỏ crop mark và dấu tâm nhỏ.", { multiline: true });

    var chkAB = w.add("checkbox", undefined, "Chỉ artboard đang dùng");
    chkAB.value = sv(saved, "onlyAB", "1") !== "0";

    var chkReplace = w.add("checkbox", undefined, "Xóa bản copy cũ (layer Tem)");
    chkReplace.value = sv(saved, "replace", "1") !== "0";

    var info = w.add("statictext", undefined, "", { multiline: true });
    info.preferredSize = [390, 48];

    function updateInfo() {
        var r = resolve(app.activeDocument, chkAB.value);
        if (r.error && !r.frames) {
            info.text = r.error;
            return;
        }
        if (r.error) {
            info.text = r.error;
            return;
        }
        var sb = geom(r.src);
        var ss = sb ? sizeOf(sb) : { w: 0, h: 0 };
        info.text = "Tem " + round2(ptToMm(ss.w)) + " × " + round2(ptToMm(ss.h)) +
            " mm\nSẽ copy vào " + r.frames.length + " ô (căn giữa, không scale)";
    }

    chkAB.onClick = updateInfo;
    chkReplace.onClick = updateInfo;
    updateInfo();

    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Copy vào ô");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        try {
            var r = resolve(app.activeDocument, chkAB.value);
            if (r.error) {
                alert(r.error);
                return;
            }
            if (r.frames.length > 800) {
                if (!confirm("Sẽ copy vào " + r.frames.length + " ô. Tiếp tục?")) return;
            }
            pending = {
                src: r.src,
                frames: r.frames,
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

    try {
        var doc = app.activeDocument;
        var src = pending.src;
        var frames = pending.frames;
        var srcB = geom(src);
        if (!srcB) throw new Error("Không đọc được tem.");
        var srcC = centerOf(srcB);

        var layer;
        if (pending.replace) layer = clearCopyLayer(doc);
        else layer = getOrCreateLayer(doc, COPY_LAYER);
        bringLayerToFront(doc, layer);
        deselectAll(doc);

        var g = layer.groupItems.add();
        g.name = COPY_NAME;

        var prog = null;
        if (frames.length >= 40) {
            prog = new Window("palette", "Copy tem vào ô");
            prog.alignChildren = "fill";
            prog.st = prog.add("statictext", undefined, "Đang copy...");
            prog.st.preferredSize.width = 240;
            prog.show();
            app.redraw();
        }

        var i, dup, fb, fc, dx, dy;
        for (i = 0; i < frames.length; i++) {
            fb = geom(frames[i]);
            if (!fb) continue;
            fc = centerOf(fb);
            dup = src.duplicate(g, ElementPlacement.PLACEATEND);
            dx = fc[0] - srcC[0];
            dy = fc[1] - srcC[1];
            dup.translate(dx, dy);
            if (prog && (i % 20 === 0)) {
                prog.st.text = "Ô " + (i + 1) + " / " + frames.length;
                app.redraw();
            }
        }

        if (prog) {
            try { prog.close(); } catch (eP) {}
        }
        deselectAll(doc);
        try { doc.selection = [g]; } catch (eSel) {}
        app.redraw();
        alert("Đã copy tem vào " + frames.length + " ô.\nLayer: " + COPY_LAYER);
    } catch (eRun) {
        alert("Không copy được.\n" + eRun.message);
    }

    try {
        if (oldCS !== null) app.coordinateSystem = oldCS;
    } catch (eCS2) {}

})();
