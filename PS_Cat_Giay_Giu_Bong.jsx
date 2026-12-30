#target photoshop
/*
    Cắt hình giày + giữ nguyên bóng gốc (nền trong suốt)
    Adobe Photoshop ExtendScript (ES3)

    Chức năng:
    - Tách riêng đôi giày (layer "Giay" có Layer Mask không phá hủy) bằng AI Select Subject
      (hoặc tách theo màu nền góc ảnh).
    - Tự động trích xuất bóng thật dưới đế giày từ nền studio trắng/xám sáng thành
      layer "Bong_Giay" trong suốt thực sự (Layer Mask từ độ sáng — xuất PNG không bị viền trắng,
      đặt lên nền màu nào cũng đẹp tự nhiên).
    - Hỗ trợ chạy cho ảnh đang mở (1 bước Ctrl+Z) hoặc xử lý hàng loạt cả thư mục (xuất PNG / PSD).
*/

(function () {

    var SETTINGS_NAME = "PSCatGiayGiuBong.ini";

    //===========================================
    // HELPERS
    //===========================================

    function trimStr(s) {
        return String(s).replace(/^\s+|\s+$/g, "");
    }

    function parseNum(text, allowNegative) {
        var n = parseFloat(trimStr(text).replace(",", "."));
        if (isNaN(n) || n === Infinity || n === -Infinity) return NaN;
        if (!allowNegative && n < 0) return NaN;
        return n;
    }

    function clamp(v, mn, mx) {
        if (v < mn) return mn;
        if (v > mx) return mx;
        return v;
    }

    function makeRGBColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r;
        c.rgb.green = g;
        c.rgb.blue = b;
        return c;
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
    // PHOTOSHOP ACTION MANAGER HELPERS
    //===========================================

    function hasSelection(doc) {
        try {
            var b = doc.selection.bounds;
            if (!b || b.length < 4) return false;
            return (b[2].as("px") - b[0].as("px") > 1) && (b[3].as("px") - b[1].as("px") > 1);
        } catch (e) {
            return false;
        }
    }

    function selectSubjectAI() {
        var desc = new ActionDescriptor();
        desc.putBoolean(stringIDToTypeID("sampleAllLayers"), false);
        executeAction(stringIDToTypeID("autoCutout"), desc, DialogModes.NO);
    }

    function magicWandPoint(x, y, tolerance, addToSel) {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
        desc.putReference(charIDToTypeID("null"), ref);
        var ptDesc = new ActionDescriptor();
        ptDesc.putUnitDouble(charIDToTypeID("Hrzn"), charIDToTypeID("#Pxl"), x);
        ptDesc.putUnitDouble(charIDToTypeID("Vrtc"), charIDToTypeID("#Pxl"), y);
        desc.putObject(charIDToTypeID("T   "), charIDToTypeID("Pnt "), ptDesc);
        desc.putInteger(charIDToTypeID("Tlrn"), tolerance);
        desc.putBoolean(charIDToTypeID("AntA"), true);
        desc.putBoolean(charIDToTypeID("Cntg"), true);
        executeAction(charIDToTypeID(addToSel ? "AddT" : "setd"), desc, DialogModes.NO);
    }

    function selectByCornersMagicWand(doc, tolerance) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var m = Math.min(8, Math.max(1, Math.floor(Math.min(w, h) * 0.01)));
        doc.selection.deselect();
        magicWandPoint(m, m, tolerance, false);
        magicWandPoint(w - 1 - m, m, tolerance, true);
        magicWandPoint(m, h - 1 - m, tolerance, true);
        magicWandPoint(w - 1 - m, h - 1 - m, tolerance, true);
        if (hasSelection(doc)) {
            doc.selection.invert();
        }
    }

    function addLayerMaskFromSelection() {
        var desc = new ActionDescriptor();
        desc.putClass(charIDToTypeID("Nw  "), charIDToTypeID("Chnl"));
        var ref = new ActionReference();
        ref.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("Msk "));
        desc.putReference(charIDToTypeID("At  "), ref);
        desc.putEnumerated(charIDToTypeID("Usng"), charIDToTypeID("UsrM"), charIDToTypeID("RvlS"));
        executeAction(charIDToTypeID("Mk  "), desc, DialogModes.NO);
    }

    function loadLuminositySelection() {
        var desc = new ActionDescriptor();
        var refSet = new ActionReference();
        refSet.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
        desc.putReference(charIDToTypeID("null"), refSet);
        var refRgb = new ActionReference();
        refRgb.putEnumerated(charIDToTypeID("Chnl"), charIDToTypeID("Chnl"), charIDToTypeID("RGB "));
        desc.putReference(charIDToTypeID("T   "), refRgb);
        executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
    }

    function stampVisibleLayer(doc) {
        // Tạo 1 layer mới gộp toàn bộ hiển thị hiện tại mà không phá layer gốc
        var merged = doc.artLayers.add();
        merged.name = "__TMP_SOURCE__";
        merged.move(doc, ElementPlacement.PLACEATBEGINNING);
        doc.activeLayer = merged;
        var desc = new ActionDescriptor();
        desc.putBoolean(charIDToTypeID("Dplc"), true);
        executeAction(charIDToTypeID("MrgV"), desc, DialogModes.NO);
        return doc.activeLayer;
    }

    function sampleBackgroundLuma(doc) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var mx = Math.min(12, Math.max(2, Math.floor(w * 0.01)));
        var my = Math.min(12, Math.max(2, Math.floor(h * 0.01)));

        var pts = [
            [mx, my],
            [w - 1 - mx, my],
            [Math.floor(w / 2), my],
            [mx, Math.floor(h * 0.25)],
            [w - 1 - mx, Math.floor(h * 0.25)],
            [mx, h - 1 - my],
            [w - 1 - mx, h - 1 - my]
        ];

        var lumas = [];
        var i, sampler, rgb, luma;
        try { doc.colorSamplers.removeAll(); } catch (e0) {}

        for (i = 0; i < pts.length; i++) {
            try {
                sampler = doc.colorSamplers.add([
                    UnitValue(pts[i][0], "px"),
                    UnitValue(pts[i][1], "px")
                ]);
                rgb = sampler.color.rgb;
                luma = 0.299 * rgb.red + 0.587 * rgb.green + 0.114 * rgb.blue;
                lumas.push(luma);
            } catch (eS) {}
            try { doc.colorSamplers.removeAll(); } catch (e1) {}
        }

        if (lumas.length === 0) return 246;

        // Sắp tăng dần và lấy phân vị ~30% (đủ thấp để phủ các góc tối nhẹ, tránh lấy nhầm điểm bụi/vật thể)
        lumas.sort(function (a, b) { return a - b; });
        var idx = Math.floor(lumas.length * 0.3);
        return lumas[idx];
    }

    function removeChannelSafe(ch) {
        if (!ch) return;
        try { ch.remove(); } catch (e) {}
    }

    function removeLayerSafe(lyr) {
        if (!lyr) return;
        try { lyr.remove(); } catch (e) {}
    }

    function setAllTopLayersVisible(doc, vis) {
        var i;
        for (i = 0; i < doc.layers.length; i++) {
            try { doc.layers[i].visible = vis; } catch (e) {}
        }
    }

    //===========================================
    // CORE CUTOUT + SHADOW EXTRACTION
    //===========================================

    function processDocument(doc, opts) {
        var i, origLayer, shoeLayer, shadowWork, shadowLayer, whiteBgLayer;
        var shoeChan = null;
        var shadowChan = null;

        try {
            // Đảm bảo RGB 8-bit để Levels và kênh độ sáng hoạt động chuẩn 0-255
            if (doc.mode !== DocumentMode.RGB) {
                doc.changeMode(ChangeMode.RGB);
            }
            if (doc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
                doc.bitsPerChannel = BitsPerChannelType.EIGHT;
            }

            doc.selection.deselect();

            // Chuẩn bị layer nguồn
            if (doc.layers.length === 1 && doc.activeLayer.isBackgroundLayer) {
                doc.activeLayer.isBackgroundLayer = false;
                origLayer = doc.activeLayer;
                origLayer.name = "Anh_Goc";
            } else if (doc.layers.length === 1 && doc.layers[0].typename === "ArtLayer") {
                origLayer = doc.layers[0];
                origLayer.name = "Anh_Goc";
            } else {
                origLayer = stampVisibleLayer(doc);
                origLayer.name = "Anh_Goc";
            }

            // Ẩn các layer khác (nếu có) để đo màu nền sạch
            setAllTopLayersVisible(doc, false);
            origLayer.visible = true;
            doc.activeLayer = origLayer;

            // Đo độ sáng màu nền studio từ các góc ảnh
            var bgLuma = sampleBackgroundLuma(doc);

            // Nhân đôi tạo 2 layer: Giay (trên) và shadowWork (dưới)
            shadowWork = origLayer.duplicate(origLayer, ElementPlacement.PLACEBEFORE);
            shadowWork.name = "__TMP_SHADOW_WORK__";

            shoeLayer = origLayer.duplicate(shadowWork, ElementPlacement.PLACEBEFORE);
            shoeLayer.name = "Giay";

            origLayer.visible = false;
            shadowWork.visible = false;
            shoeLayer.visible = true;
            doc.activeLayer = shoeLayer;

            //---------------------------------------
            // BƯỚC 1: TÁCH GIÀY
            //---------------------------------------
            var gotSel = false;
            if (opts.cutMode === 0) {
                try {
                    selectSubjectAI();
                    gotSel = hasSelection(doc);
                } catch (eAI) {
                    gotSel = false;
                }
                if (!gotSel) {
                    // Fallback Magic Wand nếu Photoshop phiên bản cũ chưa có Select Subject
                    selectByCornersMagicWand(doc, opts.wandTol);
                    gotSel = hasSelection(doc);
                }
            } else {
                selectByCornersMagicWand(doc, opts.wandTol);
                gotSel = hasSelection(doc);
            }

            if (!gotSel) {
                throw new Error("Không tự động chọn được đôi giày trong ảnh.");
            }

            // Chỉnh biên chọn giày (nếu người dùng cài đặt)
            if (opts.contractPx > 0) {
                doc.selection.contract(UnitValue(opts.contractPx, "px"));
            }
            if (opts.featherPx > 0) {
                doc.selection.feather(UnitValue(opts.featherPx, "px"));
            }

            // Lưu vùng chọn giày vào kênh tạm + lấy khung bao giày
            var sb = doc.selection.bounds;
            var sx1 = sb[0].as("px");
            var sy1 = sb[1].as("px");
            var sx2 = sb[2].as("px");
            var sy2 = sb[3].as("px");
            var sw = sx2 - sx1;
            var sh = sy2 - sy1;

            shoeChan = doc.channels.add();
            shoeChan.name = "__TMP_SHOE__";
            doc.selection.store(shoeChan);

            // Gắn Layer Mask cho layer Giay (không phá hủy ảnh)
            doc.activeLayer = shoeLayer;
            addLayerMaskFromSelection();
            doc.selection.deselect();

            //---------------------------------------
            // BƯỚC 2: TRÍCH XUẤT BÓNG THẬT TRONG SUỐT
            //---------------------------------------
            if (opts.keepShadow) {
                var docW = doc.width.as("px");
                var docH = doc.height.as("px");
                var whiteColor = makeRGBColor(255, 255, 255);
                var blackColor = makeRGBColor(0, 0, 0);

                shoeLayer.visible = false;
                origLayer.visible = false;
                shadowWork.visible = true;
                doc.activeLayer = shadowWork;
                try {
                    if (shadowWork.kind !== LayerKind.NORMAL) {
                        shadowWork.rasterize(RasterizeType.ENTIRELAYER);
                    }
                } catch (eRast) {}

                // Khử màu để lấy bóng trung tính
                shadowWork.desaturate();

                // Đẩy nền studio về trắng tinh 255 bằng Levels, giữ nguyên độ chuyển mềm của bóng
                var inputWhite = Math.floor(bgLuma - opts.bgCleanMargin);
                inputWhite = clamp(inputWhite, 140, 255);
                var gamma = clamp(opts.shadowGamma, 0.35, 2.5);
                if (inputWhite < 255 || Math.abs(gamma - 1.0) > 0.01) {
                    shadowWork.adjustLevels(0, inputWhite, gamma, 0, 255);
                }

                // Giới hạn vùng giữ bóng để không còn quầng mờ quanh phần mũi/cổ/dây giày và các góc ảnh
                doc.selection.deselect();
                if (opts.shadowZone === 0) {
                    // Dưới đế giày (giày chụp ngang / 3/4)
                    var zx1 = Math.max(0, Math.floor(sx1 - sw * 0.14));
                    var zx2 = Math.min(docW, Math.ceil(sx2 + sw * 0.14));
                    var zy1 = Math.max(0, Math.floor(sy2 - sh * 0.24));
                    var zy2 = Math.min(docH, Math.ceil(sy2 + sh * 0.28));
                    var zoneFeather = Math.max(8, Math.round(sh * 0.06));

                    doc.selection.select([
                        [zx1, zy1],
                        [zx2, zy1],
                        [zx2, zy2],
                        [zx1, zy2]
                    ]);
                    doc.selection.feather(UnitValue(zoneFeather, "px"));
                    doc.selection.invert();
                    if (hasSelection(doc)) {
                        doc.selection.fill(whiteColor, ColorBlendMode.NORMAL, 100, false);
                    }
                    doc.selection.deselect();
                } else {
                    // Xung quanh toàn bộ giày (chụp từ trên xuống / 360)
                    var expPx = Math.max(25, Math.round(Math.max(sw, sh) * 0.16));
                    var expFeather = Math.max(12, Math.round(expPx * 0.45));
                    doc.selection.load(shoeChan, SelectionType.REPLACE, false);
                    doc.selection.expand(UnitValue(expPx, "px"));
                    doc.selection.feather(UnitValue(expFeather, "px"));
                    doc.selection.invert();
                    if (hasSelection(doc)) {
                        doc.selection.fill(whiteColor, ColorBlendMode.NORMAL, 100, false);
                    }
                    doc.selection.deselect();
                }

                // Làm sạch phần ruột bên trong thân giày (co vào trong vài px để giữ tiếp xúc sát đế, không hở khe sáng)
                var innerContract = Math.max(3, Math.round(Math.min(sw, sh) * 0.012));
                doc.selection.load(shoeChan, SelectionType.REPLACE, false);
                try {
                    doc.selection.contract(UnitValue(innerContract, "px"));
                    if (hasSelection(doc)) {
                        doc.selection.feather(UnitValue(2, "px"));
                        doc.selection.fill(whiteColor, ColorBlendMode.NORMAL, 100, false);
                    }
                } catch (eIn) {}
                doc.selection.deselect();

                // Chuyển thang xám -> Alpha trong suốt thực sự (nền 255 = 0% opacity, bóng = đen bán trong suốt)
                loadLuminositySelection();
                doc.selection.invert();

                if (hasSelection(doc)) {
                    shadowChan = doc.channels.add();
                    shadowChan.name = "__TMP_SHADOW__";
                    doc.selection.store(shadowChan);
                    doc.selection.deselect();

                    // Tạo layer Bong_Giay tô đen toàn bộ trước, rồi mới gắn Layer Mask (đảm bảo 100% không tô nhầm vào Mask)
                    shadowLayer = doc.artLayers.add();
                    shadowLayer.name = "Bong_Giay";
                    shadowLayer.move(shoeLayer, ElementPlacement.PLACEAFTER);
                    doc.activeLayer = shadowLayer;

                    doc.selection.selectAll();
                    doc.selection.fill(blackColor, ColorBlendMode.NORMAL, 100, false);
                    doc.selection.deselect();

                    doc.selection.load(shadowChan, SelectionType.REPLACE, false);
                    addLayerMaskFromSelection();
                    doc.selection.deselect();

                    shadowLayer.opacity = clamp(opts.shadowOpacity, 0, 100);
                }

                removeLayerSafe(shadowWork);
                shadowWork = null;
            } else {
                removeLayerSafe(shadowWork);
                shadowWork = null;
            }

            // Dọn kênh tạm
            removeChannelSafe(shoeChan);
            shoeChan = null;
            removeChannelSafe(shadowChan);
            shadowChan = null;

            // Hiển thị kết quả
            shoeLayer.visible = true;
            if (shadowLayer) shadowLayer.visible = true;

            if (!opts.keepOrig) {
                removeLayerSafe(origLayer);
                origLayer = null;
            } else {
                origLayer.visible = false;
            }

            // Cắt gọn viền trong suốt (nếu bật)
            if (opts.autoTrim) {
                doc.trim(TrimType.TRANSPARENT, true, true, true, true);
                if (opts.trimPadPx > 0) {
                    var nw = doc.width.as("px") + opts.trimPadPx * 2;
                    var nh = doc.height.as("px") + opts.trimPadPx * 2;
                    doc.resizeCanvas(
                        UnitValue(nw, "px"),
                        UnitValue(nh, "px"),
                        AnchorPosition.MIDDLECENTER
                    );
                }
            }

            // Thêm nền trắng phía dưới (nếu người dùng muốn kiểm tra hoặc xuất nền trắng)
            if (opts.addWhiteBg) {
                whiteBgLayer = doc.artLayers.add();
                whiteBgLayer.name = "Nen_Trang";
                whiteBgLayer.move(doc, ElementPlacement.PLACEATEND);
                doc.activeLayer = whiteBgLayer;
                doc.selection.selectAll();
                doc.selection.fill(makeRGBColor(255, 255, 255), ColorBlendMode.NORMAL, 100, false);
                doc.selection.deselect();
            }

            doc.activeLayer = shoeLayer;
        } catch (err) {
            removeChannelSafe(shoeChan);
            removeChannelSafe(shadowChan);
            removeLayerSafe(shadowWork);
            throw err;
        }
    }

    function saveOutputFiles(doc, outFolder, baseName, formatIndex) {
        // formatIndex: 0 = PNG, 1 = PSD, 2 = PNG + PSD
        if (formatIndex === 0 || formatIndex === 2) {
            var pngFile = new File(outFolder.fsName + "/" + baseName + ".png");
            var pngOpt = new PNGSaveOptions();
            pngOpt.compression = 6;
            pngOpt.interlaced = false;
            doc.saveAs(pngFile, pngOpt, true, Extension.LOWERCASE);
        }
        if (formatIndex === 1 || formatIndex === 2) {
            var psdFile = new File(outFolder.fsName + "/" + baseName + ".psd");
            var psdOpt = new PhotoshopSaveOptions();
            psdOpt.layers = true;
            psdOpt.alphaChannels = true;
            psdOpt.embedColorProfile = true;
            doc.saveAs(psdFile, psdOpt, true, Extension.LOWERCASE);
        }
    }

    function collectImageFiles(folder) {
        var all = folder.getFiles();
        var out = [];
        var i, f;
        for (i = 0; i < all.length; i++) {
            f = all[i];
            if (f instanceof File && /\.(jpg|jpeg|png|tif|tiff|psd|webp|bmp)$/i.test(f.name)) {
                out.push(f);
            }
        }
        return out;
    }

    //===========================================
    // UI
    //===========================================

    var hasDoc = app.documents.length > 0;
    var cfg = loadSettings();

    var w = new Window("dialog", "Cắt hình giày + giữ bóng (Photoshop)");
    w.orientation = "column";
    w.alignChildren = "fill";
    w.margins = 14;
    w.spacing = 10;

    // Panel 1: Phạm vi
    var pScope = w.add("panel", undefined, "Phạm vi xử lý");
    pScope.orientation = "column";
    pScope.alignChildren = "fill";
    pScope.margins = [12, 16, 12, 10];
    pScope.spacing = 8;

    var gScope = pScope.add("group");
    gScope.orientation = "row";
    var rbActive = gScope.add("radiobutton", undefined, "Ảnh đang mở");
    var rbBatch = gScope.add("radiobutton", undefined, "Hàng loạt cả thư mục");
    if (hasDoc) {
        rbActive.value = true;
    } else {
        rbBatch.value = true;
        rbActive.enabled = false;
    }

    var gIn = pScope.add("group");
    gIn.orientation = "row";
    var lblIn = gIn.add("statictext", undefined, "Thư mục ảnh gốc:");
    lblIn.preferredSize.width = 115;
    var etIn = gIn.add("edittext", undefined, sv(cfg, "inDir", ""));
    etIn.preferredSize.width = 210;
    var btnIn = gIn.add("button", undefined, "Chọn...");

    var gOut = pScope.add("group");
    gOut.orientation = "row";
    var lblOut = gOut.add("statictext", undefined, "Thư mục lưu:");
    lblOut.preferredSize.width = 115;
    var etOut = gOut.add("edittext", undefined, sv(cfg, "outDir", ""));
    etOut.preferredSize.width = 210;
    var btnOut = gOut.add("button", undefined, "Chọn...");

    var gFmt = pScope.add("group");
    gFmt.orientation = "row";
    var lblFmt = gFmt.add("statictext", undefined, "Định dạng xuất:");
    lblFmt.preferredSize.width = 115;
    var ddFmt = gFmt.add("dropdownlist", undefined, [
        "PNG (nền trong suốt)",
        "PSD (giữ layer chỉnh sửa)",
        "Cả PNG + PSD"
    ]);
    var savedFmt = parseInt(sv(cfg, "batchFmt", "0"), 10);
    ddFmt.selection = (savedFmt >= 0 && savedFmt <= 2) ? savedFmt : 0;

    // Panel 2: Tách giày
    var pCut = w.add("panel", undefined, "Tách đôi giày");
    pCut.orientation = "column";
    pCut.alignChildren = "fill";
    pCut.margins = [12, 16, 12, 10];
    pCut.spacing = 8;

    var gCutMode = pCut.add("group");
    gCutMode.orientation = "row";
    var lblCut = gCutMode.add("statictext", undefined, "Cách tách giày:");
    lblCut.preferredSize.width = 125;
    var ddCutMode = gCutMode.add("dropdownlist", undefined, [
        "AI Select Subject (khuyến nghị)",
        "Magic Wand từ 4 góc ảnh"
    ]);
    var savedCut = parseInt(sv(cfg, "cutMode", "0"), 10);
    ddCutMode.selection = (savedCut === 1) ? 1 : 0;

    var gEdge = pCut.add("group");
    gEdge.orientation = "row";
    gEdge.add("statictext", undefined, "Co viền (px):");
    var etContract = gEdge.add("edittext", undefined, sv(cfg, "contractPx", "0"));
    etContract.characters = 5;
    gEdge.add("statictext", undefined, "   Làm mịn (px):");
    var etFeather = gEdge.add("edittext", undefined, sv(cfg, "featherPx", "0"));
    etFeather.characters = 5;
    gEdge.add("statictext", undefined, "   Wand Tol:");
    var etWandTol = gEdge.add("edittext", undefined, sv(cfg, "wandTol", "12"));
    etWandTol.characters = 4;

    // Panel 3: Giữ bóng giày
    var pShadow = w.add("panel", undefined, "Giữ bóng thật của giày (nền trong suốt)");
    pShadow.orientation = "column";
    pShadow.alignChildren = "fill";
    pShadow.margins = [12, 16, 12, 10];
    pShadow.spacing = 8;

    var chkShadow = pShadow.add("checkbox", undefined, "Giữ bóng gốc của giày (layer Bong_Giay tách riêng)");
    chkShadow.value = sv(cfg, "keepShadow", "1") !== "0";

    var gZone = pShadow.add("group");
    gZone.orientation = "row";
    var lblZone = gZone.add("statictext", undefined, "Vùng giữ bóng:");
    lblZone.preferredSize.width = 125;
    var ddZone = gZone.add("dropdownlist", undefined, [
        "Dưới đế giày (chụp ngang / 3/4)",
        "Xung quanh toàn bộ giày (chụp trên xuống)"
    ]);
    var savedZone = parseInt(sv(cfg, "shadowZone", "0"), 10);
    ddZone.selection = (savedZone === 1) ? 1 : 0;

    var gShParam = pShadow.add("group");
    gShParam.orientation = "row";
    gShParam.add("statictext", undefined, "Độ đậm bóng (%):");
    var etOpacity = gShParam.add("edittext", undefined, sv(cfg, "shadowOpacity", "100"));
    etOpacity.characters = 5;
    gShParam.add("statictext", undefined, "   Lọc nền sạch (0–15):");
    var etClean = gShParam.add("edittext", undefined, sv(cfg, "bgCleanMargin", "2"));
    etClean.characters = 4;

    var gGamma = pShadow.add("group");
    gGamma.orientation = "row";
    var lblGamma = gGamma.add("statictext", undefined, "Tăng tương phản bóng:");
    lblGamma.preferredSize.width = 140;
    var etGamma = gGamma.add("edittext", undefined, sv(cfg, "shadowGamma", "0.95"));
    etGamma.characters = 5;
    gGamma.add("statictext", undefined, "(1.0 = gốc, <1 = bóng đậm hơn)");

    // Panel 4: Hoàn thiện
    var pFinish = w.add("panel", undefined, "Hoàn thiện");
    pFinish.orientation = "column";
    pFinish.alignChildren = "left";
    pFinish.margins = [12, 16, 12, 10];
    pFinish.spacing = 6;

    var gTrim = pFinish.add("group");
    gTrim.orientation = "row";
    var chkTrim = gTrim.add("checkbox", undefined, "Cắt gọn viền trống (Trim)   Lề (px):");
    chkTrim.value = sv(cfg, "autoTrim", "0") === "1";
    var etTrimPad = gTrim.add("edittext", undefined, sv(cfg, "trimPadPx", "20"));
    etTrimPad.characters = 5;

    var chkKeepOrig = pFinish.add("checkbox", undefined, "Giữ lại layer Anh_Goc (ẩn phía dưới để so sánh)");
    chkKeepOrig.value = sv(cfg, "keepOrig", "1") !== "0";

    var chkWhiteBg = pFinish.add("checkbox", undefined, "Thêm layer nền trắng (Nen_Trang) phía dưới");
    chkWhiteBg.value = sv(cfg, "addWhiteBg", "0") === "1";

    function updateUiState() {
        var isBatch = rbBatch.value;
        gIn.enabled = isBatch;
        gOut.enabled = isBatch;
        gFmt.enabled = isBatch;

        etWandTol.enabled = (ddCutMode.selection && ddCutMode.selection.index === 1);

        var shOn = chkShadow.value;
        gZone.enabled = shOn;
        gShParam.enabled = shOn;
        gGamma.enabled = shOn;

        etTrimPad.enabled = chkTrim.value;
    }

    rbActive.onClick = updateUiState;
    rbBatch.onClick = updateUiState;
    ddCutMode.onChange = updateUiState;
    chkShadow.onClick = updateUiState;
    chkTrim.onClick = updateUiState;

    btnIn.onClick = function () {
        var f = Folder.selectDialog("Chọn thư mục chứa ảnh giày gốc");
        if (f) {
            etIn.text = f.fsName;
            if (!trimStr(etOut.text)) {
                etOut.text = f.fsName + "/Cat_Giay_PNG";
            }
        }
    };

    btnOut.onClick = function () {
        var f = Folder.selectDialog("Chọn thư mục lưu ảnh sau khi cắt");
        if (f) etOut.text = f.fsName;
    };

    updateUiState();

    // Buttons
    var btnRow = w.add("group");
    btnRow.alignment = "center";
    var runBtn = btnRow.add("button", undefined, "Cắt giày");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        var contractPx = parseNum(etContract.text, false);
        var featherPx = parseNum(etFeather.text, false);
        var wandTol = parseNum(etWandTol.text, false);
        var shadowOpacity = parseNum(etOpacity.text, false);
        var bgCleanMargin = parseNum(etClean.text, false);
        var shadowGamma = parseNum(etGamma.text, false);
        var trimPadPx = parseNum(etTrimPad.text, false);

        if (isNaN(contractPx) || contractPx > 30) { alert("Co viền (px) không hợp lệ (0–30)."); return; }
        if (isNaN(featherPx) || featherPx > 20) { alert("Làm mịn (px) không hợp lệ (0–20)."); return; }
        if (isNaN(wandTol) || wandTol > 100) { alert("Wand Tolerance không hợp lệ (0–100)."); return; }
        if (isNaN(shadowOpacity) || shadowOpacity > 100) { alert("Độ đậm bóng (%) phải từ 0 đến 100."); return; }
        if (isNaN(bgCleanMargin) || bgCleanMargin > 40) { alert("Lọc nền sạch không hợp lệ (0–40)."); return; }
        if (isNaN(shadowGamma) || shadowGamma < 0.35 || shadowGamma > 2.5) { alert("Tăng tương phản bóng phải từ 0.35 đến 2.5."); return; }
        if (isNaN(trimPadPx)) { alert("Lề Trim (px) không hợp lệ."); return; }

        if (rbBatch.value) {
            if (!trimStr(etIn.text) || !(new Folder(etIn.text).exists)) {
                alert("Hãy chọn thư mục ảnh gốc hợp lệ.");
                return;
            }
            if (!trimStr(etOut.text)) {
                alert("Hãy chọn thư mục lưu kết quả.");
                return;
            }
        }

        pending = {
            isBatch: rbBatch.value,
            inDir: trimStr(etIn.text),
            outDir: trimStr(etOut.text),
            batchFmt: ddFmt.selection ? ddFmt.selection.index : 0,
            cutMode: ddCutMode.selection ? ddCutMode.selection.index : 0,
            contractPx: contractPx,
            featherPx: featherPx,
            wandTol: Math.round(wandTol),
            keepShadow: chkShadow.value,
            shadowZone: ddZone.selection ? ddZone.selection.index : 0,
            shadowOpacity: shadowOpacity,
            bgCleanMargin: bgCleanMargin,
            shadowGamma: shadowGamma,
            autoTrim: chkTrim.value,
            trimPadPx: Math.round(trimPadPx),
            keepOrig: chkKeepOrig.value,
            addWhiteBg: chkWhiteBg.value
        };

        saveSettings({
            inDir: pending.inDir,
            outDir: pending.outDir,
            batchFmt: String(pending.batchFmt),
            cutMode: String(pending.cutMode),
            contractPx: String(pending.contractPx),
            featherPx: String(pending.featherPx),
            wandTol: String(pending.wandTol),
            keepShadow: pending.keepShadow ? "1" : "0",
            shadowZone: String(pending.shadowZone),
            shadowOpacity: String(pending.shadowOpacity),
            bgCleanMargin: String(pending.bgCleanMargin),
            shadowGamma: String(pending.shadowGamma),
            autoTrim: pending.autoTrim ? "1" : "0",
            trimPadPx: String(pending.trimPadPx),
            keepOrig: pending.keepOrig ? "1" : "0",
            addWhiteBg: pending.addWhiteBg ? "1" : "0"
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

    var oldUnits = app.preferences.rulerUnits;
    var oldDialogs = app.displayDialogs;
    app.preferences.rulerUnits = Units.PIXELS;
    app.displayDialogs = DialogModes.NO;

    try {
        if (!pending.isBatch) {
            if (app.documents.length === 0) {
                throw new Error("Không có ảnh nào đang mở.");
            }
            var activeDoc = app.activeDocument;
            $.global.__psShoeCutRunner = function () {
                processDocument(activeDoc, pending);
            };
            try {
                activeDoc.suspendHistory("Cắt giày + giữ bóng", "$.global.__psShoeCutRunner();");
            } finally {
                try { delete $.global.__psShoeCutRunner; } catch (eDel) {}
            }
            alert(
                "Đã cắt xong hình giày" +
                (pending.keepShadow ? " và giữ bóng gốc (layer Giay + Bong_Giay)." : " (layer Giay).")
            );
        } else {
            var inFolder = new Folder(pending.inDir);
            var outFolder = new Folder(pending.outDir);
            if (!outFolder.exists) outFolder.create();

            var files = collectImageFiles(inFolder);
            if (files.length === 0) {
                alert("Không tìm thấy file ảnh nào trong thư mục gốc.");
            } else {
                var okCount = 0;
                var errList = [];
                var i, f, d, baseName;

                for (i = 0; i < files.length; i++) {
                    f = files[i];
                    d = null;
                    try {
                        d = app.open(f);
                        processDocument(d, pending);
                        baseName = decodeURI(f.name).replace(/\.[^\.]+$/, "");
                        saveOutputFiles(d, outFolder, baseName, pending.batchFmt);
                        d.close(SaveOptions.DONOTSAVECHANGES);
                        d = null;
                        okCount++;
                    } catch (eFile) {
                        errList.push(decodeURI(f.name) + ": " + eFile.message);
                        if (d) {
                            try { d.close(SaveOptions.DONOTSAVECHANGES); } catch (eCl) {}
                        }
                    }
                }

                var summary = "Hoàn tất hàng loạt: " + okCount + " / " + files.length + " ảnh.\nThư mục lưu: " + outFolder.fsName;
                if (errList.length > 0) {
                    summary += "\n\nLỗi (" + errList.length + " ảnh):\n" + errList.slice(0, 8).join("\n");
                }
                alert(summary);
            }
        }
    } catch (eRun) {
        alert("Lỗi khi cắt hình giày:\n" + eRun.message);
    } finally {
        app.preferences.rulerUnits = oldUnits;
        app.displayDialogs = oldDialogs;
    }

})();
