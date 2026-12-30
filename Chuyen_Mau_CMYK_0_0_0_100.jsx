#target illustrator
/*
    Chuyển màu Fill và Stroke sang CMYK 0-0-0-100 (đen 100% K)
    Adobe Illustrator ExtendScript (ES3)

    Chức năng:
    - Chuyển màu Fill và/hoặc Stroke của Path, CompoundPath, Group, TextFrame
      sang màu CMYK (C=0, M=0, Y=0, K=100).
    - Tự động bỏ qua đường Guide, Clipping Mask, đối tượng ẩn/khóa, và các đối tượng
      không có Fill hoặc không có Stroke.
    - Tùy chọn bỏ qua màu trắng (tránh làm đen nền trắng của con tem) và tùy chọn
      chỉ chuyển các màu đen / Rich Black / xám đậm.
*/

(function () {

    if (app.documents.length === 0) {
        alert("Chưa mở tài liệu.");
        return;
    }

    var SETTINGS_NAME = "ChuyenMauCMYK000100.ini";

    //===========================================
    // HELPERS
    //===========================================

    function makeCMYKBlack() {
        var c = new CMYKColor();
        c.cyan = 0;
        c.magenta = 0;
        c.yellow = 0;
        c.black = 100;
        return c;
    }

    function selectionToArray(sel) {
        var out = [];
        var i;
        if (!sel) return out;
        for (i = 0; i < sel.length; i++) out.push(sel[i]);
        return out;
    }

    function isHiddenOrLocked(item) {
        try {
            if (item.hidden || item.locked) return true;
            if (item.layer && (!item.layer.visible || item.layer.locked)) return true;
        } catch (e) {}
        return false;
    }

    function isGuideItem(item) {
        try { if (item.guides) return true; } catch (e) {}
        return false;
    }

    function isClippingPath(item) {
        try { if (item.clipping) return true; } catch (e) {}
        return false;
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

    function collectTopLevelDocItems(doc) {
        var out = [];
        var li, layer, items, i;
        for (li = 0; li < doc.layers.length; li++) {
            layer = doc.layers[li];
            if (!layer.visible || layer.locked) continue;
            items = layer.pageItems;
            for (i = 0; i < items.length; i++) {
                try {
                    if (items[i].parent === layer) out.push(items[i]);
                } catch (e) {}
            }
        }
        return out;
    }

    //===========================================
    // COLOR CHECKS
    //===========================================

    function isNoColor(col) {
        if (!col) return true;
        try {
            return col.typename === "NoColor";
        } catch (e) {
            return true;
        }
    }

    function isAlreadyPureK(col) {
        if (!col) return false;
        try {
            if (col.typename === "CMYKColor") {
                return Math.abs(col.cyan) < 0.05 &&
                    Math.abs(col.magenta) < 0.05 &&
                    Math.abs(col.yellow) < 0.05 &&
                    Math.abs(col.black - 100) < 0.05;
            }
        } catch (e) {}
        return false;
    }

    function isWhiteColor(col) {
        if (!col) return false;
        try {
            var t = col.typename;
            if (t === "CMYKColor") {
                return col.cyan <= 0.5 && col.magenta <= 0.5 && col.yellow <= 0.5 && col.black <= 0.5;
            }
            if (t === "RGBColor") {
                return col.red >= 254 && col.green >= 254 && col.blue >= 254;
            }
            if (t === "GrayColor") {
                return col.gray <= 0.5;
            }
            if (t === "SpotColor") {
                if (col.tint <= 0.5) return true;
                if (col.spot && col.spot.color) return isWhiteColor(col.spot.color);
            }
        } catch (e) {}
        return false;
    }

    function isDarkOrBlackColor(col) {
        if (!col) return false;
        try {
            var t = col.typename;
            if (t === "CMYKColor") {
                return col.black >= 60 || (col.cyan >= 40 && col.magenta >= 40 && col.yellow >= 40);
            }
            if (t === "RGBColor") {
                return col.red <= 90 && col.green <= 90 && col.blue <= 90;
            }
            if (t === "GrayColor") {
                return col.gray >= 60;
            }
            if (t === "SpotColor") {
                if (col.spot) {
                    if (col.spot.colorType === ColorModel.REGISTRATION) return true;
                    if (col.spot.name && /registration|black/i.test(col.spot.name)) return true;
                    if (col.tint >= 60 && col.spot.color) return isDarkOrBlackColor(col.spot.color);
                }
            }
        } catch (e) {}
        return false;
    }

    function shouldConvertColor(col, opts) {
        if (isNoColor(col)) return false;
        if (opts.skipWhite && isWhiteColor(col)) return false;
        if (opts.onlyDark && !isDarkOrBlackColor(col)) return false;
        return true;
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
    // CONVERSION ENGINE
    //===========================================

    function processPathItem(item, opts, stats) {
        if (!item || isHiddenOrLocked(item) || isGuideItem(item) || isClippingPath(item)) return;

        if (opts.doFill) {
            try {
                if (item.filled && shouldConvertColor(item.fillColor, opts)) {
                    if (!isAlreadyPureK(item.fillColor)) {
                        item.fillColor = makeCMYKBlack();
                        stats.fillChanged++;
                    } else {
                        stats.alreadyK++;
                    }
                }
            } catch (eF) {}
        }

        if (opts.doStroke) {
            try {
                if (item.stroked && shouldConvertColor(item.strokeColor, opts)) {
                    if (!isAlreadyPureK(item.strokeColor)) {
                        item.strokeColor = makeCMYKBlack();
                        stats.strokeChanged++;
                    } else {
                        stats.alreadyK++;
                    }
                }
            } catch (eS) {}
        }
    }

    function processTextAttrs(attrs, opts, stats) {
        var changed = false;
        if (opts.doFill) {
            try {
                var fc = attrs.fillColor;
                if (shouldConvertColor(fc, opts)) {
                    if (!isAlreadyPureK(fc)) {
                        attrs.fillColor = makeCMYKBlack();
                        stats.textFillChanged++;
                        changed = true;
                    } else {
                        stats.alreadyK++;
                    }
                }
            } catch (eTF) {}
        }

        if (opts.doStroke) {
            try {
                var sc = attrs.strokeColor;
                if (shouldConvertColor(sc, opts)) {
                    if (!isAlreadyPureK(sc)) {
                        attrs.strokeColor = makeCMYKBlack();
                        stats.textStrokeChanged++;
                        changed = true;
                    } else {
                        stats.alreadyK++;
                    }
                }
            } catch (eTS) {}
        }
        return changed;
    }

    function processTextFrame(tf, opts, stats) {
        if (!tf || isHiddenOrLocked(tf)) return;

        // Thử xử lý nhanh toàn bộ TextRange nếu đồng nhất màu
        var uniformFill = true;
        var uniformStroke = true;
        var wholeAttrs = null;

        try {
            wholeAttrs = tf.textRange.characterAttributes;
            if (opts.doFill) {
                var testF = wholeAttrs.fillColor;
                if (!testF || !testF.typename) uniformFill = false;
            }
            if (opts.doStroke) {
                var testS = wholeAttrs.strokeColor;
                if (!testS || !testS.typename) uniformStroke = false;
            }
        } catch (eUni) {
            uniformFill = false;
            uniformStroke = false;
        }

        if (wholeAttrs && uniformFill && uniformStroke) {
            processTextAttrs(wholeAttrs, opts, stats);
            return;
        }

        // Nếu text có nhiều màu khác nhau trong cùng khung -> duyệt từng ký tự
        var chars, i, chAttrs, didFill = false, didStroke = false;
        try {
            chars = tf.characters;
            for (i = 0; i < chars.length; i++) {
                chAttrs = chars[i].characterAttributes;
                if (opts.doFill) {
                    try {
                        if (shouldConvertColor(chAttrs.fillColor, opts) && !isAlreadyPureK(chAttrs.fillColor)) {
                            chAttrs.fillColor = makeCMYKBlack();
                            didFill = true;
                        }
                    } catch (eCF) {}
                }
                if (opts.doStroke) {
                    try {
                        if (shouldConvertColor(chAttrs.strokeColor, opts) && !isAlreadyPureK(chAttrs.strokeColor)) {
                            chAttrs.strokeColor = makeCMYKBlack();
                            didStroke = true;
                        }
                    } catch (eCS) {}
                }
            }
            if (didFill) stats.textFillChanged++;
            if (didStroke) stats.textStrokeChanged++;
        } catch (eCh) {}
    }

    function processItemRecursive(item, opts, stats) {
        var t, i, children, paths;
        if (!item || isHiddenOrLocked(item) || isGuideItem(item)) return;

        t = item.typename;

        if (t === "PathItem") {
            processPathItem(item, opts, stats);
            return;
        }

        if (t === "CompoundPathItem") {
            try {
                paths = item.pathItems;
                for (i = 0; i < paths.length; i++) {
                    processPathItem(paths[i], opts, stats);
                }
            } catch (eCP) {}
            return;
        }

        if (t === "TextFrame") {
            processTextFrame(item, opts, stats);
            return;
        }

        if (t === "GroupItem") {
            children = getDirectChildren(item);
            for (i = 0; i < children.length; i++) {
                processItemRecursive(children[i], opts, stats);
            }
        }
    }

    //===========================================
    // UI
    //===========================================

    var doc = app.activeDocument;
    var hasSel = doc.selection && doc.selection.length > 0;
    var isCMYKDoc = true;
    try {
        isCMYKDoc = (doc.documentColorSpace === DocumentColorSpace.CMYK);
    } catch (eCSCheck) {}

    var cfg = loadSettings();

    var w = new Window("dialog", "Chuyển màu sang CMYK (0-0-0-100)");
    w.orientation = "column";
    w.alignChildren = "fill";
    w.margins = 14;
    w.spacing = 10;

    // Panel 1: Phạm vi
    var pScope = w.add("panel", undefined, "Phạm vi áp dụng");
    pScope.orientation = "row";
    pScope.margins = [12, 16, 12, 10];
    pScope.spacing = 16;

    var rbSel = pScope.add("radiobutton", undefined, "Đang chọn (" + (hasSel ? doc.selection.length : 0) + ")");
    var rbAll = pScope.add("radiobutton", undefined, "Toàn bộ tài liệu");
    if (hasSel) {
        rbSel.value = true;
    } else {
        rbAll.value = true;
        rbSel.enabled = false;
    }

    // Panel 2: Tùy chọn
    var pOpt = w.add("panel", undefined, "Tùy chọn chuyển sang CMYK 0-0-0-100");
    pOpt.orientation = "column";
    pOpt.alignChildren = "left";
    pOpt.margins = [12, 16, 12, 10];
    pOpt.spacing = 8;

    var chkFill = pOpt.add("checkbox", undefined, "Đổi màu Fill (nền / chữ)");
    chkFill.value = sv(cfg, "doFill", "1") !== "0";

    var chkStroke = pOpt.add("checkbox", undefined, "Đổi màu Stroke (viền)");
    chkStroke.value = sv(cfg, "doStroke", "1") !== "0";

    var chkSkipWhite = pOpt.add("checkbox", undefined, "Bỏ qua màu trắng (giữ nguyên nền trắng)");
    chkSkipWhite.value = sv(cfg, "skipWhite", "1") !== "0";

    var chkOnlyDark = pOpt.add("checkbox", undefined, "Chỉ chuyển màu đen / Rich Black / xám đậm");
    chkOnlyDark.value = sv(cfg, "onlyDark", "0") === "1";

    var chkConvertDocCMYK = null;
    if (!isCMYKDoc) {
        var pWarn = w.add("panel", undefined, "Hệ màu tài liệu đang là RGB");
        pWarn.orientation = "column";
        pWarn.alignChildren = "left";
        pWarn.margins = [12, 14, 12, 10];
        chkConvertDocCMYK = pWarn.add("checkbox", undefined, "Tự động chuyển hệ màu tài liệu sang CMYK");
        chkConvertDocCMYK.value = true;
    }

    // Buttons
    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Chuyển màu");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        if (!chkFill.value && !chkStroke.value) {
            alert("Hãy tích ít nhất 1 mục: Fill hoặc Stroke.");
            return;
        }
        pending = {
            useSelection: rbSel.value,
            doFill: chkFill.value,
            doStroke: chkStroke.value,
            skipWhite: chkSkipWhite.value,
            onlyDark: chkOnlyDark.value,
            convertDocCMYK: chkConvertDocCMYK ? chkConvertDocCMYK.value : false
        };
        saveSettings({
            doFill: pending.doFill ? "1" : "0",
            doStroke: pending.doStroke ? "1" : "0",
            skipWhite: pending.skipWhite ? "1" : "0",
            onlyDark: pending.onlyDark ? "1" : "0"
        });
        w.close(1);
    };

    closeBtn.onClick = function () {
        w.close(0);
    };

    if (w.show() !== 1 || !pending) return;

    //===========================================
    // RUN
    //===========================================

    try {
        if (app.documents.length === 0) {
            alert("Không tìm thấy tài liệu đang mở.");
            return;
        }
        doc = app.activeDocument;

        if (pending.convertDocCMYK) {
            try { doc.activate(); } catch (eAct) {}
            try { app.executeMenuCommand("doc-color-cmyk"); } catch (eCmd) {}
            try { app.redraw(); } catch (eRd) {}
            // Lấy lại tham chiếu tài liệu mới sau khi đổi hệ màu (tránh lỗi "there is no document")
            if (app.documents.length === 0) {
                alert("Không tìm thấy tài liệu sau khi chuyển hệ màu.");
                return;
            }
            doc = app.activeDocument;
        }

        var targets = pending.useSelection ? selectionToArray(doc.selection) : collectTopLevelDocItems(doc);
        if (targets.length === 0) {
            alert("Không có đối tượng nào để xử lý.");
            return;
        }

        var stats = {
            fillChanged: 0,
            strokeChanged: 0,
            textFillChanged: 0,
            textStrokeChanged: 0,
            alreadyK: 0
        };

        var i;
        for (i = 0; i < targets.length; i++) {
            processItemRecursive(targets[i], pending, stats);
        }

        app.redraw();

        var totalFill = stats.fillChanged + stats.textFillChanged;
        var totalStroke = stats.strokeChanged + stats.textStrokeChanged;
        alert(
            "Đã chuyển sang CMYK (0-0-0-100):\n" +
            "- Fill: " + totalFill + " đối tượng\n" +
            "- Stroke: " + totalStroke + " đối tượng"
        );
    } catch (eRun) {
        alert("Lỗi khi chuyển màu:\n" + eRun.message);
    }

})();
