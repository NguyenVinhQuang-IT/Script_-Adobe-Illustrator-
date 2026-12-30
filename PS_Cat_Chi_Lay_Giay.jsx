#target photoshop
/*
    Cắt hình chỉ lấy đôi giày (bỏ nền + bỏ đế/giá đỡ, không giữ bóng)
    Adobe Photoshop ExtendScript (ES3)

    Chức năng:
    - Tách riêng đôi giày (layer "Giay" có Layer Mask không phá hủy) bằng AI Select Subject
      (hoặc Magic Wand từ 4 góc).
    - Tự động nhận diện & cắt bỏ hộp kê / đế / giá đỡ nằm dưới đế giày (phân tích bề rộng
      theo lát cắt ngang để tìm đúng đường tiếp xúc giữa đế giày và vật kê).
    - Tự động loại bỏ viền tối của hộp chụp sát mép trái/phải nếu bị dính rời bên ngoài giày.
    - Hỗ trợ dùng vùng chọn khoanh sẵn (nếu người dùng đã quét khung quanh giày trước khi chạy).
    - Không tạo bóng — chỉ giữ sạch đôi giày trên nền trong suốt (tùy chọn Trim gọn + nền trắng).
    - Hỗ trợ chạy ảnh đang mở (1 bước Ctrl+Z) hoặc xử lý hàng loạt cả thư mục (PNG / PSD / JPG).
*/

(function () {

    var SETTINGS_NAME = "PSCatChiLayGiay.ini";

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
    // PHOTOSHOP ACTION MANAGER & SELECTION HELPERS
    //===========================================

    function getSelectionBoundsPx(doc) {
        try {
            var b = doc.selection.bounds;
            if (!b || b.length < 4) return null;
            var x1 = b[0].as("px");
            var y1 = b[1].as("px");
            var x2 = b[2].as("px");
            var y2 = b[3].as("px");
            if (x2 - x1 <= 0.5 || y2 - y1 <= 0.5) return null;
            return [x1, y1, x2, y2];
        } catch (e) {
            return null;
        }
    }

    function hasSelection(doc) {
        return getSelectionBoundsPx(doc) !== null;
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

    function activateRGBChannels(doc) {
        try {
            doc.activeChannels = doc.componentChannels;
        } catch (e) {}
    }

    function magicWandPointExact(x, y) {
        var desc = new ActionDescriptor();
        var ref = new ActionReference();
        ref.putProperty(charIDToTypeID("Chnl"), charIDToTypeID("fsel"));
        desc.putReference(charIDToTypeID("null"), ref);
        var ptDesc = new ActionDescriptor();
        ptDesc.putUnitDouble(charIDToTypeID("Hrzn"), charIDToTypeID("#Pxl"), x);
        ptDesc.putUnitDouble(charIDToTypeID("Vrtc"), charIDToTypeID("#Pxl"), y);
        desc.putObject(charIDToTypeID("T   "), charIDToTypeID("Pnt "), ptDesc);
        desc.putInteger(charIDToTypeID("Tlrn"), 0);
        desc.putBoolean(charIDToTypeID("AntA"), false);
        desc.putBoolean(charIDToTypeID("Cntg"), true);
        desc.putBoolean(charIDToTypeID("Mrgd"), false);
        executeAction(charIDToTypeID("setd"), desc, DialogModes.NO);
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

    function applyThreshold(layer, level) {
        var lv = clamp(Math.round(level), 1, 255);
        try {
            layer.threshold(lv);
            return;
        } catch (eDom) {}
        var desc = new ActionDescriptor();
        desc.putInteger(charIDToTypeID("Lvl "), lv);
        executeAction(charIDToTypeID("Thrs"), desc, DialogModes.NO);
    }

    function sampleRowMedianLuma(doc, y, x1, x2, count) {
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var py = clamp(Math.round(y), 0, docH - 1);
        var lx1 = clamp(Math.round(x1), 0, docW - 1);
        var lx2 = clamp(Math.round(x2), 0, docW - 1);
        if (lx2 <= lx1 + 2) return null;
        var n = Math.max(3, count || 7);
        var lumas = [];
        var i, px, sampler, rgb, luma;
        try { doc.colorSamplers.removeAll(); } catch (e0) {}
        for (i = 0; i < n; i++) {
            px = Math.round(lx1 + (lx2 - lx1) * (i + 0.5) / n);
            try {
                sampler = doc.colorSamplers.add([
                    UnitValue(px, "px"),
                    UnitValue(py, "px")
                ]);
                rgb = sampler.color.rgb;
                luma = 0.299 * rgb.red + 0.587 * rgb.green + 0.114 * rgb.blue;
                lumas.push(luma);
            } catch (eS) {}
            try { doc.colorSamplers.removeAll(); } catch (e1) {}
        }
        if (lumas.length === 0) return null;
        lumas.sort(function (a, b) { return a - b; });
        return lumas[Math.floor(lumas.length / 2)];
    }

    function selectByCornersMagicWand(doc, tolerance) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var mx = Math.min(20, Math.max(2, Math.floor(w * 0.16)));
        var my = Math.min(20, Math.max(2, Math.floor(h * 0.04)));
        doc.selection.deselect();
        // Lấy mẫu cả 4 góc và vùng nền phía trên giữa (phòng trường hợp hộp chụp tối ở 2 mép)
        magicWandPoint(mx, my, tolerance, false);
        magicWandPoint(w - 1 - mx, my, tolerance, true);
        magicWandPoint(Math.floor(w / 2), my, tolerance, true);
        magicWandPoint(mx, h - 1 - my, tolerance, true);
        magicWandPoint(w - 1 - mx, h - 1 - my, tolerance, true);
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

    function stampVisibleLayer(doc) {
        var merged = doc.artLayers.add();
        merged.name = "__TMP_SOURCE__";
        merged.move(doc, ElementPlacement.PLACEATBEGINNING);
        doc.activeLayer = merged;
        var desc = new ActionDescriptor();
        desc.putBoolean(charIDToTypeID("Dplc"), true);
        executeAction(charIDToTypeID("MrgV"), desc, DialogModes.NO);
        return doc.activeLayer;
    }

    function sampleStudioBgColor(doc) {
        var w = doc.width.as("px");
        var h = doc.height.as("px");
        var pts = [
            [Math.floor(w * 0.5), Math.max(4, Math.floor(h * 0.06))],
            [Math.floor(w * 0.3), Math.max(4, Math.floor(h * 0.08))],
            [Math.floor(w * 0.7), Math.max(4, Math.floor(h * 0.08))]
        ];
        var sumR = 0, sumG = 0, sumB = 0, cnt = 0, i, sampler, rgb;
        try { doc.colorSamplers.removeAll(); } catch (e0) {}
        for (i = 0; i < pts.length; i++) {
            try {
                sampler = doc.colorSamplers.add([
                    UnitValue(pts[i][0], "px"),
                    UnitValue(pts[i][1], "px")
                ]);
                rgb = sampler.color.rgb;
                sumR += rgb.red;
                sumG += rgb.green;
                sumB += rgb.blue;
                cnt++;
            } catch (eS) {}
            try { doc.colorSamplers.removeAll(); } catch (e1) {}
        }
        if (cnt === 0) return makeRGBColor(235, 235, 235);
        return makeRGBColor(
            Math.round(sumR / cnt),
            Math.round(sumG / cnt),
            Math.round(sumB / cnt)
        );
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

    function measureStripInChannel(doc, chan, x1, y1, x2, y2) {
        doc.selection.load(chan, SelectionType.REPLACE, false);
        try {
            doc.selection.select([
                [x1, y1],
                [x2, y1],
                [x2, y2],
                [x1, y2]
            ], SelectionType.INTERSECT, 0, false);
        } catch (eSel) {
            return null;
        }
        return getSelectionBoundsPx(doc);
    }

    //===========================================
    // LOẠI BỎ VIỀN HỘP CHỤP RỜI SÁT MÉP TRÁI/PHẢI
    //===========================================

    function removeDisconnectedSideEdges(doc, rawChan) {
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        doc.selection.load(rawChan, SelectionType.REPLACE, false);
        var rb = getSelectionBoundsPx(doc);
        if (!rb) return;

        var rx1 = rb[0], rx2 = rb[2];
        var colStep = Math.max(4, Math.round(docW * 0.015));
        var maxScanX = Math.round(docW * 0.24);
        var x, sb, leftCutX = -1, rightCutX = -1;

        // Nếu vùng chọn chạm sát mép trái -> tìm khe trống ngăn cách với đôi giày
        if (rx1 <= 3) {
            for (x = colStep; x < maxScanX; x += colStep) {
                sb = measureStripInChannel(doc, rawChan, x, 0, Math.min(docW, x + colStep), docH);
                if (!sb) {
                    leftCutX = x + colStep;
                    break;
                }
            }
        }

        // Nếu vùng chọn chạm sát mép phải -> tìm khe trống ngăn cách với đôi giày
        if (rx2 >= docW - 3) {
            for (x = docW - colStep; x > docW - maxScanX; x -= colStep) {
                sb = measureStripInChannel(doc, rawChan, Math.max(0, x - colStep), 0, x, docH);
                if (!sb) {
                    rightCutX = x - colStep;
                    break;
                }
            }
        }

        if (leftCutX > 0 || rightCutX > 0) {
            doc.selection.load(rawChan, SelectionType.REPLACE, false);
            if (leftCutX > 0) {
                try {
                    doc.selection.select([
                        [0, 0],
                        [leftCutX, 0],
                        [leftCutX, docH],
                        [0, docH]
                    ], SelectionType.DIMINISH, 0, false);
                } catch (eL) {}
            }
            if (rightCutX > 0) {
                try {
                    doc.selection.select([
                        [rightCutX, 0],
                        [docW, 0],
                        [docW, docH],
                        [rightCutX, docH]
                    ], SelectionType.DIMINISH, 0, false);
                } catch (eR) {}
            }
            if (hasSelection(doc)) {
                doc.selection.store(rawChan);
            }
        }
    }

    //===========================================
    // TỰ ĐỘNG PHÁT HIỆN & CẮT ĐẾ / GIÁ ĐỠ DƯỚI GIÀY
    //===========================================

    function removeStandBelowShoe(doc, rawChan, opts) {
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");

        doc.selection.load(rawChan, SelectionType.REPLACE, false);
        var rb = getSelectionBoundsPx(doc);
        if (!rb) return null;

        var rx1 = rb[0], ry1 = rb[1], rx2 = rb[2], ry2 = rb[3];
        var totalW = rx2 - rx1;
        var totalH = ry2 - ry1;
        if (totalW < 40 || totalH < 40) return null;

        // Quét ~44 lát cắt ngang từ trên xuống dưới vùng chọn
        var step = Math.max(2, Math.round(totalH / 44));
        var strips = [];
        var y, yEnd, sb, w;
        var maxW = 0;
        var peakIdx = -1;
        var peakLimitY = ry1 + totalH * 0.78;

        for (y = ry1; y < ry2; y += step) {
            yEnd = Math.min(ry2, y + step);
            sb = measureStripInChannel(doc, rawChan, rx1, y, rx2, yEnd);
            if (!sb) continue;
            w = sb[2] - sb[0];
            strips.push({ y: y, y2: yEnd, l: sb[0], r: sb[2], w: w });
            if (y <= peakLimitY && w > maxW) {
                maxW = w;
                peakIdx = strips.length - 1;
            }
        }

        if (strips.length < 10 || peakIdx < 0 || maxW < 40) return null;

        // Đi ngược từ đáy lên tìm đoạn đuôi hẹp (giá đỡ / hộp kê hẹp hơn tỷ lệ standMaxRatio * maxW)
        var maxStandRatio = clamp(opts.standMaxRatio, 0.30, 0.78);
        var narrowThreshold = maxW * maxStandRatio;
        var tailStart = strips.length;
        var i;

        for (i = strips.length - 1; i > peakIdx; i--) {
            if (strips[i].w <= narrowThreshold) {
                tailStart = i;
            } else {
                break;
            }
        }

        if (tailStart >= strips.length - 1) return null;

        // Kiểm tra chiều cao phần đuôi hẹp: phải đủ dài (>= 11% tổng chiều cao) mới là đế/giá đỡ thật
        var tailHeight = ry2 - strips[tailStart].y;
        if (tailHeight < totalH * 0.11) return null;

        // Tinh chỉnh xuống đúng đường chuyển từ độ cong đế giày sang cạnh thẳng của hộp/giá đỡ:
        // Nếu lát đầu của đoạn hẹp vẫn đang thu hẹp nhanh (> 4.5% maxW so với lát kế tiếp) -> đó là mép dưới đế giày
        var cutIdx = tailStart;
        var maxRefineSteps = Math.min(4, strips.length - 2 - tailStart);
        var rStep;
        for (rStep = 0; rStep < maxRefineSteps; rStep++) {
            if (strips[cutIdx].w - strips[cutIdx + 1].w > maxW * 0.045) {
                cutIdx++;
            } else {
                break;
            }
        }

        // Kiểm tra lại chiều cao còn lại sau khi trượt qua mép đế
        if (ry2 - strips[cutIdx].y < totalH * 0.09) return null;

        // Quét mịn từng 2 px quanh vị trí chuyển tiếp [prevY .. nextY] để tìm đúng đường tiếp xúc
        var coarseY = strips[cutIdx].y;
        var standRefW = strips[cutIdx].w;
        var scanTop = Math.max(ry1, (cutIdx > 0 ? strips[cutIdx - 1].y : coarseY - step));
        var scanBot = Math.min(ry2, coarseY + step);
        var fineStep = Math.max(1, Math.round(step / 6));
        var bestCutY = coarseY;
        var fy, fb, fw;
        var fineTol = Math.max(8, maxW * 0.025);

        for (fy = scanTop; fy <= scanBot; fy += fineStep) {
            fb = measureStripInChannel(doc, rawChan, rx1, fy, rx2, Math.min(ry2, fy + fineStep));
            if (!fb) continue;
            fw = fb[2] - fb[0];
            if (fw <= standRefW + fineTol) {
                bestCutY = fy;
                break;
            }
        }

        // Áp dụng độ dịch thủ công người dùng nhập (âm = cắt lên cao thêm, dương = giữ thấp xuống)
        bestCutY = Math.round(clamp(bestCutY + opts.standOffsetPx, ry1 + 10, ry2));

        // Tìm bề ngang tối đa của phần giá đỡ bên dưới bestCutY
        var standL = rx2, standR = rx1;
        for (i = cutIdx; i < strips.length; i++) {
            if (strips[i].y >= bestCutY - step) {
                if (strips[i].l < standL) standL = strips[i].l;
                if (strips[i].r > standR) standR = strips[i].r;
            }
        }

        // Kiểm tra xem bên trái hoặc bên phải ngoài vùng giá đỡ có phần mũi/gót giày thõng xuống thấp hơn bestCutY không
        var padX = Math.max(8, Math.round(maxW * 0.015));
        var hasLeftHang = false;
        var hasRightHang = false;
        if (standL - padX > rx1 + 4) {
            hasLeftHang = measureStripInChannel(doc, rawChan, rx1, bestCutY, standL - padX, ry2) !== null;
        }
        if (standR + padX < rx2 - 4) {
            hasRightHang = measureStripInChannel(doc, rawChan, standR + padX, bestCutY, rx2, ry2) !== null;
        }

        // Cắt bỏ giá đỡ khỏi vùng chọn
        doc.selection.load(rawChan, SelectionType.REPLACE, false);
        var cutL = hasLeftHang ? Math.max(0, standL - padX) : 0;
        var cutR = hasRightHang ? Math.min(docW, standR + padX) : docW;

        try {
            doc.selection.select([
                [cutL, bestCutY],
                [cutR, bestCutY],
                [cutR, docH],
                [cutL, docH]
            ], SelectionType.DIMINISH, 0, false);
        } catch (eCut) {
            return null;
        }

        if (hasSelection(doc)) {
            doc.selection.store(rawChan);
            return {
                cutY: bestCutY,
                standL: standL,
                standR: standR,
                maxW: maxW,
                shoeH: Math.max(40, bestCutY - ry1)
            };
        }
        return null;
    }

    //===========================================
    // LỌC BÓNG TỐI & MÉP HỘP KÊ DÍNH DƯỚI VÒM ĐẾ GIÀY
    //===========================================

    function cleanArchContactShadow(doc, shoeLayer, rawChan, standInfo, opts) {
        if (!standInfo) return false;
        var docW = doc.width.as("px");
        var docH = doc.height.as("px");
        var cutY = standInfo.cutY;
        var standL = standInfo.standL;
        var standR = standInfo.standR;
        var maxW = standInfo.maxW;
        var shoeH = standInfo.shoeH;
        if (cutY >= docH - 3 || cutY <= 20) return false;

        var bandH = Math.max(18, Math.min(64, Math.round(shoeH * 0.08)));
        var yTop = Math.max(0, cutY - bandH);
        var marginX = Math.max(10, Math.round((standR - standL) * 0.06));
        var sampleX1 = Math.min(standR - 4, standL + marginX);
        var sampleX2 = Math.max(sampleX1 + 4, standR - marginX);

        // Đo độ sáng đế giày ngay phía trên vòm đế vs độ sáng vùng tiếp xúc sát đường cắt
        activateRGBChannels(doc);
        shoeLayer.visible = true;
        doc.activeLayer = shoeLayer;
        doc.selection.deselect();

        var soleLuma = sampleRowMedianLuma(doc, Math.max(2, yTop - 8), sampleX1, sampleX2, 9);
        var contactLuma = sampleRowMedianLuma(doc, Math.max(2, cutY - 3), sampleX1, sampleX2, 9);
        if (soleLuma === null || contactLuma === null) return false;

        // Chỉ kích hoạt khi vùng tiếp xúc tối rõ rệt hơn phần đế phía trên (tránh ăn vào đế giày đen)
        var diff = soleLuma - contactLuma;
        if (diff < 22) return false;

        var strength = clamp(opts.archStrength, 0.10, 0.80);
        var thresh = clamp(Math.round(contactLuma + diff * strength), 35, 225);

        var padX = Math.max(24, Math.round(maxW * 0.05));
        var bandL = Math.max(0, Math.floor(standL - padX));
        var bandR = Math.min(docW, Math.ceil(standR + padX));
        var whiteColor = makeRGBColor(255, 255, 255);
        var blackColor = makeRGBColor(0, 0, 0);

        var archWork = null;
        var cutChan = null;
        try {
            archWork = shoeLayer.duplicate(shoeLayer, ElementPlacement.PLACEBEFORE);
            archWork.name = "__TMP_ARCH_CLEAN__";
            shoeLayer.visible = false;
            archWork.visible = true;
            doc.activeLayer = archWork;
            activateRGBChannels(doc);
            try {
                if (archWork.kind !== LayerKind.NORMAL) {
                    archWork.rasterize(RasterizeType.ENTIRELAYER);
                }
            } catch (eR) {}

            archWork.desaturate();

            // Làm mịn nhẹ trước khi tách ngưỡng để không cắn răng cưa vào từng rãnh nhỏ của gai đế
            try { archWork.applyGaussianBlur(2.0); } catch (ePreB) {}

            // Giữ nguyên duy nhất dải mỏng ở gầm đế giày [bandL..bandR, yTop..cutY], che trắng toàn bộ phần còn lại
            doc.selection.select([
                [bandL, yTop],
                [bandR, yTop],
                [bandR, cutY],
                [bandL, cutY]
            ], SelectionType.REPLACE, 0, false);
            doc.selection.invert();
            if (hasSelection(doc)) {
                doc.selection.fill(whiteColor, ColorBlendMode.NORMAL, 100, false);
            }
            doc.selection.deselect();

            // Đổ đen toàn bộ phần dưới đường cắt cutY để làm gốc loang liên thông lên các hốc tối gầm đế
            doc.selection.select([
                [0, cutY],
                [docW, cutY],
                [docW, docH],
                [0, docH]
            ], SelectionType.REPLACE, 0, false);
            if (hasSelection(doc)) {
                doc.selection.fill(blackColor, ColorBlendMode.NORMAL, 100, false);
            }
            doc.selection.deselect();

            // Nhị phân hóa theo ngưỡng động: bóng tối / mép hộp kê -> đen (0), đế giày sáng -> trắng (255)
            applyThreshold(archWork, thresh);

            // Chọn vùng đen liên thông từ ngay dưới đường cắt -> chỉ ăn đúng bóng tối & mép hộp kê chạm đáy
            var seedX = clamp(Math.floor((standL + standR) / 2), 1, docW - 2);
            var seedY = clamp(cutY + 2, 1, docH - 2);
            magicWandPointExact(seedX, seedY);

            if (hasSelection(doc)) {
                // Chuyển vùng cắt gầm đế thành mặt nạ mượt (Blur 3px + Levels 105..150) để hết hoàn toàn răng cưa
                cutChan = doc.channels.add();
                cutChan.name = "__TMP_ARCH_CUT__";
                doc.selection.store(cutChan);
                doc.selection.deselect();
                activateRGBChannels(doc);
                doc.activeLayer = archWork;

                doc.selection.selectAll();
                doc.selection.fill(blackColor, ColorBlendMode.NORMAL, 100, false);
                doc.selection.load(cutChan, SelectionType.REPLACE, false);
                if (hasSelection(doc)) {
                    doc.selection.fill(whiteColor, ColorBlendMode.NORMAL, 100, false);
                }
                doc.selection.deselect();

                try {
                    archWork.applyGaussianBlur(3.0);
                    archWork.adjustLevels(105, 150, 1.0, 0, 255);
                    loadLuminositySelection();
                    if (hasSelection(doc)) {
                        doc.selection.store(cutChan);
                        activateRGBChannels(doc);
                    }
                } catch (eSmMask) {}

                doc.selection.load(rawChan, SelectionType.REPLACE, false);
                doc.selection.load(cutChan, SelectionType.DIMINISH, false);
                if (hasSelection(doc)) {
                    doc.selection.store(rawChan);
                }
                removeChannelSafe(cutChan);
                cutChan = null;
                removeLayerSafe(archWork);
                archWork = null;
                activateRGBChannels(doc);
                shoeLayer.visible = true;
                doc.activeLayer = shoeLayer;
                return true;
            }
        } catch (eArch) {
            removeChannelSafe(cutChan);
            removeLayerSafe(archWork);
            activateRGBChannels(doc);
            shoeLayer.visible = true;
            doc.activeLayer = shoeLayer;
            return false;
        }

        removeChannelSafe(cutChan);
        removeLayerSafe(archWork);
        activateRGBChannels(doc);
        shoeLayer.visible = true;
        doc.activeLayer = shoeLayer;
        return false;
    }

    //===========================================
    // BƯỚC 2B: CHẠY LẠI AI SELECT SUBJECT LẦN 2 SAU KHI XÓA GIÁ ĐỠ
    //===========================================

    function refineWithSecondPassAI(doc, shoeLayer, rawChan) {
        var pass2Layer = null;
        try {
            doc.selection.load(rawChan, SelectionType.REPLACE, false);
            var b1 = getSelectionBoundsPx(doc);
            if (!b1) return false;
            var w1 = b1[2] - b1[0];
            var h1 = b1[3] - b1[1];
            doc.selection.deselect();

            activateRGBChannels(doc);
            shoeLayer.visible = true;
            doc.activeLayer = shoeLayer;
            var bgCol = sampleStudioBgColor(doc);

            pass2Layer = shoeLayer.duplicate(shoeLayer, ElementPlacement.PLACEBEFORE);
            pass2Layer.name = "__TMP_AI_PASS2__";
            shoeLayer.visible = false;
            pass2Layer.visible = true;
            doc.activeLayer = pass2Layer;
            activateRGBChannels(doc);

            // Che sạch hộp kê, giá đỡ, bóng gầm đế và viền tối bằng màu nền studio
            doc.selection.load(rawChan, SelectionType.REPLACE, false);
            doc.selection.invert();
            if (hasSelection(doc)) {
                try { doc.selection.feather(UnitValue(1, "px")); } catch (eF) {}
                doc.selection.fill(bgCol, ColorBlendMode.NORMAL, 100, false);
            }
            doc.selection.deselect();

            // Chạy lại AI Select Subject trên ảnh chỉ còn đôi giày lơ lửng trên nền sạch
            selectSubjectAI();
            var b2 = getSelectionBoundsPx(doc);
            if (b2 && (b2[2] - b2[0]) >= w1 * 0.85 && (b2[3] - b2[1]) >= h1 * 0.80) {
                // Giao với rawChan để tuyệt đối không lấy lại bất kỳ phần nào của giá đỡ
                doc.selection.load(rawChan, SelectionType.INTERSECT, false);
                if (hasSelection(doc)) {
                    doc.selection.store(rawChan);
                    activateRGBChannels(doc);
                    removeLayerSafe(pass2Layer);
                    pass2Layer = null;
                    shoeLayer.visible = true;
                    doc.activeLayer = shoeLayer;
                    return true;
                }
            }
        } catch (eP2) {}

        removeLayerSafe(pass2Layer);
        activateRGBChannels(doc);
        shoeLayer.visible = true;
        doc.activeLayer = shoeLayer;
        return false;
    }

    //===========================================
    // CORE: CẮT CHỈ LẤY GIÀY (KHÔNG BÓNG)
    //===========================================

    function processDocument(doc, opts) {
        var origLayer = null;
        var shoeLayer = null;
        var aiWorkLayer = null;
        var whiteBgLayer = null;
        var userROI = null;
        var rawChan = null;
        var standRemoved = false;

        try {
            if (doc.mode !== DocumentMode.RGB) {
                doc.changeMode(ChangeMode.RGB);
            }
            if (doc.bitsPerChannel !== BitsPerChannelType.EIGHT) {
                doc.bitsPerChannel = BitsPerChannelType.EIGHT;
            }

            // Nếu người dùng đã khoanh vùng sẵn quanh đôi giày trước khi chạy (ảnh đơn) -> lưu lại ROI
            if (!opts.isBatch && opts.useExistingSel && hasSelection(doc)) {
                userROI = doc.channels.add();
                userROI.name = "__TMP_USER_ROI__";
                doc.selection.store(userROI);
                activateRGBChannels(doc);
            }

            doc.selection.deselect();

            // Chuẩn bị layer gốc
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

            setAllTopLayersVisible(doc, false);
            origLayer.visible = true;
            doc.activeLayer = origLayer;

            // Tạo layer Giay phía trên layer gốc
            shoeLayer = origLayer.duplicate(origLayer, ElementPlacement.PLACEBEFORE);
            shoeLayer.name = "Giay";
            origLayer.visible = false;
            shoeLayer.visible = true;
            doc.activeLayer = shoeLayer;

            // Nếu có vùng chọn khoanh sẵn từ người dùng -> tạo bản tạm che vùng ngoài bằng màu nền studio
            // để AI Select Subject chỉ tập trung đúng vào đôi giày (không bị nhiễu giá đỡ/viền hộp)
            var detectLayer = shoeLayer;
            if (userROI) {
                var bgCol = sampleStudioBgColor(doc);
                aiWorkLayer = shoeLayer.duplicate(shoeLayer, ElementPlacement.PLACEBEFORE);
                aiWorkLayer.name = "__TMP_AI_WORK__";
                shoeLayer.visible = false;
                aiWorkLayer.visible = true;
                doc.activeLayer = aiWorkLayer;

                doc.selection.load(userROI, SelectionType.REPLACE, false);
                doc.selection.invert();
                if (hasSelection(doc)) {
                    doc.selection.fill(bgCol, ColorBlendMode.NORMAL, 100, false);
                }
                doc.selection.deselect();
                detectLayer = aiWorkLayer;
            }

            //---------------------------------------
            // BƯỚC 1: TÁCH CHỦ THỂ
            //---------------------------------------
            doc.activeLayer = detectLayer;
            var gotSel = false;
            if (opts.cutMode === 0) {
                try {
                    selectSubjectAI();
                    gotSel = hasSelection(doc);
                } catch (eAI) {
                    gotSel = false;
                }
                if (!gotSel) {
                    selectByCornersMagicWand(doc, opts.wandTol);
                    gotSel = hasSelection(doc);
                }
            } else {
                selectByCornersMagicWand(doc, opts.wandTol);
                gotSel = hasSelection(doc);
            }

            if (aiWorkLayer) {
                removeLayerSafe(aiWorkLayer);
                aiWorkLayer = null;
                shoeLayer.visible = true;
                doc.activeLayer = shoeLayer;
            }

            if (!gotSel) {
                throw new Error("Không tự động chọn được đôi giày trong ảnh.");
            }

            // Nếu có vùng chọn khoanh sẵn -> giao với vùng khoanh để loại tuyệt đối phần thừa bên ngoài
            if (userROI) {
                doc.selection.load(userROI, SelectionType.INTERSECT, false);
                if (!hasSelection(doc)) {
                    throw new Error("Không tìm thấy đôi giày nằm trong vùng bạn đã khoanh.");
                }
            }

            rawChan = doc.channels.add();
            rawChan.name = "__TMP_RAW_SHOE__";
            doc.selection.store(rawChan);
            activateRGBChannels(doc);

            //---------------------------------------
            // BƯỚC 2: DỌN VIỀN HỘP CHỤP & CẮT BỎ ĐẾ/GIÁ ĐỠ DƯỚI GIÀY
            //---------------------------------------
            if (!userROI && opts.cleanSideEdges) {
                removeDisconnectedSideEdges(doc, rawChan);
            }

            var standInfo = null;
            if (!userROI && opts.removeStand) {
                standInfo = removeStandBelowShoe(doc, rawChan, opts);
                standRemoved = (standInfo !== null);
            }

            if (standInfo && opts.cleanArchShadow) {
                cleanArchContactShadow(doc, shoeLayer, rawChan, standInfo, opts);
            }

            // Khi đã xóa giá đỡ bằng AI, chạy lại AI Select Subject lần 2 trên nền sạch để bo chuẩn viền đế giày
            if (!userROI && opts.cutMode === 0 && standRemoved) {
                refineWithSecondPassAI(doc, shoeLayer, rawChan);
            }

            // Nạp lại vùng chọn sạch chỉ còn đôi giày
            doc.selection.load(rawChan, SelectionType.REPLACE, false);
            if (!hasSelection(doc)) {
                throw new Error("Vùng chọn bị rỗng sau khi lọc đế/giá đỡ.");
            }

            // Làm mịn & co viền chống hào quang xám/trắng quanh giày
            if (opts.smoothPx > 0) {
                try { doc.selection.smooth(Math.round(opts.smoothPx)); } catch (eSm) {}
            }
            if (opts.contractPx > 0) {
                try { doc.selection.contract(UnitValue(opts.contractPx, "px")); } catch (eCt) {}
            }
            if (opts.featherPx > 0) {
                try { doc.selection.feather(UnitValue(opts.featherPx, "px")); } catch (eFt) {}
            }

            // Gắn Layer Mask không phá hủy lên layer Giay
            activateRGBChannels(doc);
            shoeLayer.visible = true;
            doc.activeLayer = shoeLayer;
            addLayerMaskFromSelection();
            doc.selection.deselect();

            // Dọn kênh tạm
            removeChannelSafe(rawChan);
            rawChan = null;
            removeChannelSafe(userROI);
            userROI = null;

            // Giữ hoặc xóa layer gốc
            shoeLayer.visible = true;
            if (!opts.keepOrig) {
                removeLayerSafe(origLayer);
                origLayer = null;
            } else {
                origLayer.visible = false;
            }

            // Cắt gọn viền trống (Trim) + chừa lề đều xung quanh giày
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

            // Thêm nền trắng nếu người dùng chọn (hoặc khi xuất JPG hàng loạt)
            var needWhiteBg = opts.addWhiteBg || (opts.isBatch && opts.batchFmt === 3);
            if (needWhiteBg) {
                whiteBgLayer = doc.artLayers.add();
                whiteBgLayer.name = "Nen_Trang";
                whiteBgLayer.move(doc, ElementPlacement.PLACEATEND);
                doc.activeLayer = whiteBgLayer;
                doc.selection.selectAll();
                doc.selection.fill(makeRGBColor(255, 255, 255), ColorBlendMode.NORMAL, 100, false);
                doc.selection.deselect();
            }

            doc.activeLayer = shoeLayer;
            return { standRemoved: standRemoved, usedROI: !!opts.hadUserROI };
        } catch (err) {
            removeChannelSafe(rawChan);
            removeChannelSafe(userROI);
            removeLayerSafe(aiWorkLayer);
            throw err;
        }
    }

    function saveOutputFiles(doc, outFolder, baseName, formatIndex) {
        // formatIndex: 0 = PNG, 1 = PSD, 2 = PNG + PSD, 3 = JPG (nền trắng)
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
        if (formatIndex === 3) {
            var jpgFile = new File(outFolder.fsName + "/" + baseName + ".jpg");
            var jpgOpt = new JPEGSaveOptions();
            jpgOpt.quality = 11;
            jpgOpt.embedColorProfile = true;
            jpgOpt.formatOptions = FormatOptions.STANDARDBASELINE;
            doc.saveAs(jpgFile, jpgOpt, true, Extension.LOWERCASE);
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
    var hasInitSel = false;
    if (hasDoc) {
        try {
            var oldU0 = app.preferences.rulerUnits;
            app.preferences.rulerUnits = Units.PIXELS;
            hasInitSel = hasSelection(app.activeDocument);
            app.preferences.rulerUnits = oldU0;
        } catch (eS0) {}
    }

    var cfg = loadSettings();

    var w = new Window("dialog", "Cắt chỉ lấy giày — Bỏ nền & giá đỡ (Photoshop)");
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
    etIn.preferredSize.width = 220;
    var btnIn = gIn.add("button", undefined, "Chọn...");

    var gOut = pScope.add("group");
    gOut.orientation = "row";
    var lblOut = gOut.add("statictext", undefined, "Thư mục lưu:");
    lblOut.preferredSize.width = 115;
    var etOut = gOut.add("edittext", undefined, sv(cfg, "outDir", ""));
    etOut.preferredSize.width = 220;
    var btnOut = gOut.add("button", undefined, "Chọn...");

    var gFmt = pScope.add("group");
    gFmt.orientation = "row";
    var lblFmt = gFmt.add("statictext", undefined, "Định dạng xuất:");
    lblFmt.preferredSize.width = 115;
    var ddFmt = gFmt.add("dropdownlist", undefined, [
        "PNG (nền trong suốt)",
        "PSD (giữ Layer Mask chỉnh sửa)",
        "Cả PNG + PSD",
        "JPG (nền trắng)"
    ]);
    var savedFmt = parseInt(sv(cfg, "batchFmt", "0"), 10);
    ddFmt.selection = (savedFmt >= 0 && savedFmt <= 3) ? savedFmt : 0;

    // Panel 2: Tách giày & bỏ giá đỡ
    var pCut = w.add("panel", undefined, "Tách giày & loại bỏ đế/giá đỡ");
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
        "Magic Wand từ vùng nền sáng"
    ]);
    var savedCut = parseInt(sv(cfg, "cutMode", "0"), 10);
    ddCutMode.selection = (savedCut === 1) ? 1 : 0;

    var chkUseSel = pCut.add("checkbox", undefined,
        hasInitSel
            ? "Dùng vùng chọn bạn đã khoanh sẵn (chỉ lấy giày bên trong khung)"
            : "Dùng vùng chọn khoanh sẵn (chưa có vùng chọn — đang chạy tự động)"
    );
    chkUseSel.value = hasInitSel;
    chkUseSel.enabled = hasInitSel;

    var chkRemoveStand = pCut.add("checkbox", undefined, "Tự động cắt bỏ hộp kê / đế / giá đỡ dưới đế giày");
    chkRemoveStand.value = sv(cfg, "removeStand", "1") !== "0";

    var gStand = pCut.add("group");
    gStand.orientation = "row";
    gStand.add("statictext", undefined, "Tỷ lệ rộng giá đỡ (<% giày):");
    var etStandRatio = gStand.add("edittext", undefined, sv(cfg, "standRatioPct", "55"));
    etStandRatio.characters = 4;
    gStand.add("statictext", undefined, "%   Dịch đường cắt (px):");
    var etStandOff = gStand.add("edittext", undefined, sv(cfg, "standOffsetPx", "0"));
    etStandOff.characters = 5;

    var gArch = pCut.add("group");
    gArch.orientation = "row";
    var chkArchShadow = gArch.add("checkbox", undefined, "Lọc bóng tối & mép hộp dưới vòm đế   Độ mạnh (%):");
    chkArchShadow.value = sv(cfg, "cleanArchShadow", "1") !== "0";
    var etArchStrength = gArch.add("edittext", undefined, sv(cfg, "archStrengthPct", "26"));
    etArchStrength.characters = 4;

    var chkSideEdges = pCut.add("checkbox", undefined, "Tự loại bỏ viền tối hộp chụp sát mép trái/phải (nếu bị dính)");
    chkSideEdges.value = sv(cfg, "cleanSideEdges", "1") !== "0";

    var gEdge = pCut.add("group");
    gEdge.orientation = "row";
    gEdge.add("statictext", undefined, "Co viền (px):");
    var etContract = gEdge.add("edittext", undefined, sv(cfg, "contractPx", "1"));
    etContract.characters = 4;
    gEdge.add("statictext", undefined, "  Làm mịn (px):");
    var etFeather = gEdge.add("edittext", undefined, sv(cfg, "featherPx", "0.5"));
    etFeather.characters = 4;
    gEdge.add("statictext", undefined, "  Smooth:");
    var etSmooth = gEdge.add("edittext", undefined, sv(cfg, "smoothPx", "0"));
    etSmooth.characters = 3;
    gEdge.add("statictext", undefined, "  Wand:");
    var etWandTol = gEdge.add("edittext", undefined, sv(cfg, "wandTol", "15"));
    etWandTol.characters = 3;

    // Panel 3: Hoàn thiện
    var pFinish = w.add("panel", undefined, "Hoàn thiện (chỉ giữ đôi giày, không giữ bóng)");
    pFinish.orientation = "column";
    pFinish.alignChildren = "left";
    pFinish.margins = [12, 16, 12, 10];
    pFinish.spacing = 6;

    var gTrim = pFinish.add("group");
    gTrim.orientation = "row";
    var chkTrim = gTrim.add("checkbox", undefined, "Cắt gọn viền trống quanh giày (Trim)   Lề (px):");
    chkTrim.value = sv(cfg, "autoTrim", "1") !== "0";
    var etTrimPad = gTrim.add("edittext", undefined, sv(cfg, "trimPadPx", "30"));
    etTrimPad.characters = 5;

    var chkKeepOrig = pFinish.add("checkbox", undefined, "Giữ lại layer Anh_Goc (ẩn bên dưới để chỉnh mask khi cần)");
    chkKeepOrig.value = sv(cfg, "keepOrig", "1") !== "0";

    var chkWhiteBg = pFinish.add("checkbox", undefined, "Thêm layer nền trắng (Nen_Trang) phía dưới");
    chkWhiteBg.value = sv(cfg, "addWhiteBg", "0") === "1";

    function updateUiState() {
        var isBatch = rbBatch.value;
        gIn.enabled = isBatch;
        gOut.enabled = isBatch;
        gFmt.enabled = isBatch;

        chkUseSel.enabled = (!isBatch && hasInitSel);
        var roiOn = (!isBatch && hasInitSel && chkUseSel.value);

        etWandTol.enabled = (ddCutMode.selection && ddCutMode.selection.index === 1);
        chkRemoveStand.enabled = !roiOn;
        gStand.enabled = (!roiOn && chkRemoveStand.value);
        gArch.enabled = (!roiOn && chkRemoveStand.value);
        etArchStrength.enabled = (!roiOn && chkRemoveStand.value && chkArchShadow.value);
        chkSideEdges.enabled = !roiOn;
        etTrimPad.enabled = chkTrim.value;
    }

    rbActive.onClick = updateUiState;
    rbBatch.onClick = updateUiState;
    ddCutMode.onChange = updateUiState;
    chkUseSel.onClick = updateUiState;
    chkRemoveStand.onClick = updateUiState;
    chkArchShadow.onClick = updateUiState;
    chkTrim.onClick = updateUiState;

    btnIn.onClick = function () {
        var f = Folder.selectDialog("Chọn thư mục chứa ảnh giày gốc");
        if (f) {
            etIn.text = f.fsName;
            if (!trimStr(etOut.text)) {
                etOut.text = f.fsName + "/Chi_Lay_Giay";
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
    var runBtn = btnRow.add("button", undefined, "Cắt chỉ lấy giày");
    var closeBtn = btnRow.add("button", undefined, "Đóng");
    w.defaultElement = runBtn;
    w.cancelElement = closeBtn;

    var pending = null;

    runBtn.onClick = function () {
        var contractPx = parseNum(etContract.text, false);
        var featherPx = parseNum(etFeather.text, false);
        var smoothPx = parseNum(etSmooth.text, false);
        var wandTol = parseNum(etWandTol.text, false);
        var standRatioPct = parseNum(etStandRatio.text, false);
        var standOffsetPx = parseNum(etStandOff.text, true);
        var archStrengthPct = parseNum(etArchStrength.text, false);
        var trimPadPx = parseNum(etTrimPad.text, false);

        if (isNaN(contractPx) || contractPx > 30) { alert("Co viền (px) không hợp lệ (0–30)."); return; }
        if (isNaN(featherPx) || featherPx > 20) { alert("Làm mịn (px) không hợp lệ (0–20)."); return; }
        if (isNaN(smoothPx) || smoothPx > 20) { alert("Smooth (px) không hợp lệ (0–20)."); return; }
        if (isNaN(wandTol) || wandTol > 100) { alert("Wand Tolerance không hợp lệ (0–100)."); return; }
        if (isNaN(standRatioPct) || standRatioPct < 30 || standRatioPct > 78) {
            alert("Tỷ lệ rộng giá đỡ phải từ 30% đến 78%.");
            return;
        }
        if (isNaN(standOffsetPx) || standOffsetPx < -200 || standOffsetPx > 200) {
            alert("Dịch đường cắt đế (px) không hợp lệ (-200 đến 200).");
            return;
        }
        if (isNaN(archStrengthPct) || archStrengthPct < 10 || archStrengthPct > 80) {
            alert("Độ mạnh lọc gầm đế phải từ 10% đến 80%.");
            return;
        }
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
            useExistingSel: (!rbBatch.value && hasInitSel && chkUseSel.value),
            hadUserROI: (!rbBatch.value && hasInitSel && chkUseSel.value),
            removeStand: chkRemoveStand.value,
            standMaxRatio: standRatioPct / 100.0,
            standOffsetPx: standOffsetPx,
            cleanArchShadow: chkArchShadow.value,
            archStrength: archStrengthPct / 100.0,
            cleanSideEdges: chkSideEdges.value,
            contractPx: contractPx,
            featherPx: featherPx,
            smoothPx: smoothPx,
            wandTol: Math.round(wandTol),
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
            removeStand: pending.removeStand ? "1" : "0",
            standRatioPct: String(standRatioPct),
            standOffsetPx: String(standOffsetPx),
            cleanArchShadow: pending.cleanArchShadow ? "1" : "0",
            archStrengthPct: String(archStrengthPct),
            cleanSideEdges: pending.cleanSideEdges ? "1" : "0",
            contractPx: String(pending.contractPx),
            featherPx: String(pending.featherPx),
            smoothPx: String(pending.smoothPx),
            wandTol: String(pending.wandTol),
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
            var resObj = null;
            var innerErr = null;
            $.global.__psShoeOnlyRunner = function () {
                try {
                    resObj = processDocument(activeDoc, pending);
                } catch (eIn) {
                    innerErr = eIn;
                }
            };
            try {
                activeDoc.suspendHistory("Cắt chỉ lấy giày", "$.global.__psShoeOnlyRunner();");
            } finally {
                try { delete $.global.__psShoeOnlyRunner; } catch (eDel) {}
            }
            if (innerErr) throw innerErr;
            var note = "";
            if (resObj && resObj.usedROI) {
                note = "\n(Đã cắt theo vùng bạn khoanh sẵn.)";
            } else if (resObj && resObj.standRemoved) {
                note = "\n(Đã tự động phát hiện và cắt bỏ hộp kê/giá đỡ dưới đế giày.)";
            }
            alert("Đã cắt xong — chỉ giữ đôi giày (layer Giay)." + note);
        } else {
            var inFolder = new Folder(pending.inDir);
            var outFolder = new Folder(pending.outDir);
            if (!outFolder.exists) outFolder.create();

            var files = collectImageFiles(inFolder);
            if (files.length === 0) {
                alert("Không tìm thấy file ảnh nào trong thư mục gốc.");
            } else {
                var okCount = 0;
                var standCutCount = 0;
                var errList = [];
                var i, f, d, baseName, r;

                for (i = 0; i < files.length; i++) {
                    f = files[i];
                    d = null;
                    try {
                        d = app.open(f);
                        r = processDocument(d, pending);
                        if (r && r.standRemoved) standCutCount++;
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

                var summary =
                    "Hoàn tất hàng loạt: " + okCount + " / " + files.length + " ảnh.\n" +
                    "Đã tự động cắt bỏ đế/giá đỡ: " + standCutCount + " ảnh.\n" +
                    "Thư mục lưu: " + outFolder.fsName;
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
