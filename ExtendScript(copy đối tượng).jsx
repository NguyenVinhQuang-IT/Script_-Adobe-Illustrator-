#target illustrator

    (function () {

        if (app.documents.length === 0) {
            alert("Chưa mở tài liệu.");
            return;
        }

        var MM = 2.834645669;

        //===========================================
        // MENU CHỌN CHỨC NĂNG
        //===========================================

        var menu = new Window("dialog", "Copy & Crop Mark Tool");
        menu.alignChildren = "fill";
        menu.preferredSize = [300, -1];

        var pnl = menu.add("panel", undefined, "Chọn chức năng");
        pnl.orientation = "column";
        pnl.alignChildren = "left";

        var rb1 = pnl.add("radiobutton", undefined, "Copy đối tượng");
        var rb2 = pnl.add("radiobutton", undefined, "Vẽ Crop Mark");
        rb1.value = true;

        var btnGrp = menu.add("group");
        btnGrp.alignment = "center";
        btnGrp.add("button", undefined, "OK", { name: "ok" });
        btnGrp.add("button", undefined, "Cancel", { name: "cancel" });

        if (menu.show() !== 1) return;

        if (rb1.value) {
            runCopyObject();
        } else {
            runCropMarks();
        }

        //===========================================
        // CHỨC NĂNG 1: COPY ĐỐI TƯỢNG
        //===========================================

        function runCopyObject() {

            var doc = app.activeDocument;

            if (doc.selection.length === 0) {
                alert("Hãy chọn ít nhất một đối tượng.");
                return;
            }

            //---------------------------------------
            // Giao diện Copy
            //---------------------------------------

            var w = new Window("dialog", "Copy Object");
            w.alignChildren = "fill";

            var p = w.add("panel", undefined, "Hướng copy");
            p.orientation = "column";

            var rbH = p.add("radiobutton", undefined, "Chiều ngang");
            var rbV = p.add("radiobutton", undefined, "Chiều dọc");
            rbH.value = true;

            var g1 = w.add("group");
            g1.add("statictext", undefined, "Số lượng bản copy:");
            var edtCount = g1.add("edittext", undefined, "5");
            edtCount.characters = 10;

            var g2 = w.add("group");
            g2.add("statictext", undefined, "Khoảng cách (mm):");
            var edtGap = g2.add("edittext", undefined, "10");
            edtGap.characters = 10;

            var btn = w.add("group");
            btn.alignment = "center";
            btn.add("button", undefined, "OK", { name: "ok" });
            btn.add("button", undefined, "Cancel", { name: "cancel" });

            if (w.show() !== 1) return;

            var copies = parseInt(edtCount.text);

            if (isNaN(copies) || copies < 1) {
                alert("Số lượng không hợp lệ.");
                return;
            }

            var gap = parseFloat(edtGap.text);

            if (isNaN(gap)) {
                alert("Khoảng cách không hợp lệ.");
                return;
            }

            gap *= MM;

            //---------------------------------------
            // Group tạm
            //---------------------------------------

            app.executeMenuCommand("group");

            if (!(doc.selection[0] instanceof GroupItem)) {
                alert("Không thể group đối tượng.");
                return;
            }

            var grp = doc.selection[0];

            //---------------------------------------
            // Kích thước group
            // KHÔNG TÍNH STROKE
            //---------------------------------------

            var gb = grp.geometricBounds;

            var width = gb[2] - gb[0];
            var height = gb[1] - gb[3];

            //---------------------------------------
            // Copy
            //---------------------------------------

            for (var i = 1; i <= copies; i++) {

                var dup = grp.duplicate();

                if (rbH.value) {
                    dup.translate((width + gap) * i, 0);
                } else {
                    dup.translate(0, -(height + gap) * i);
                }

            }

            //---------------------------------------
            // Ungroup group gốc
            //---------------------------------------

            doc.selection = [grp];
            app.executeMenuCommand("ungroup");
        }

        //===========================================
        // CHỨC NĂNG 2: VẼ CROP MARK
        //===========================================

        function runCropMarks() {

            var doc = app.activeDocument;

            if (doc.selection.length !== 1 || doc.selection[0].typename !== "GroupItem") {
                alert("Vui lòng chọn đúng 1 nhóm (Group) đối tượng rồi chạy lại script.");
                return;
            }

            var group = doc.selection[0];

            // ---- Helper: mm -> pt ----
            function mm(v) {
                return new UnitValue(v, "mm").as("pt");
            }

            // ---- Thông số cố định ----
            var LINE_COLOR = new CMYKColor();
            LINE_COLOR.cyan = 0;
            LINE_COLOR.magenta = 0;
            LINE_COLOR.yellow = 0;
            LINE_COLOR.black = 100;

            var STROKE_W = mm(0.2);
            var VLINE_LEN = mm(5);
            var HLINE_LEN = mm(5);

            var GAP_EDGE_TB = mm(5.5);
            var GAP_SUBJECT_TB = mm(3);
            var GAP_EDGE_LR = mm(1);
            var GAP_SUBJECT_LR = mm(3);

            var TOL = 0.5;

            // ---- Lấy danh sách item con trực tiếp trong group ----
            var children = [];
            for (var c = 0; c < group.pageItems.length; c++) {
                children.push(group.pageItems[c]);
            }
            if (children.length === 0) {
                alert("Group không có đối tượng con nào bên trong.");
                return;
            }

            // ---- Bounding box tổng của cả group ----
            var gb = group.geometricBounds;
            var gLeft = gb[0], gTop = gb[1], gRight = gb[2], gBottom = gb[3];

            // ---- Kiểm tra cạnh group có giáp đối tượng khác không ----
            function isChildOfGroup(item) {
                var p = item.parent;
                while (p) {
                    if (p === group) return true;
                    p = p.parent;
                }
                return false;
            }

            function groupSideExposed(side) {
                for (var i = 0; i < doc.pageItems.length; i++) {
                    var it = doc.pageItems[i];
                    if (it === group || isChildOfGroup(it)) continue;

                    var ob;
                    try { ob = it.geometricBounds; } catch (e) { continue; }
                    var oLeft = ob[0], oTop = ob[1], oRight = ob[2], oBottom = ob[3];

                    var overlapX = (oLeft < gRight) && (oRight > gLeft);
                    var overlapY = (oBottom < gTop) && (oTop > gBottom);

                    if (side === "top" && Math.abs(oBottom - gTop) < TOL && overlapX) return false;
                    if (side === "bottom" && Math.abs(oTop - gBottom) < TOL && overlapX) return false;
                    if (side === "left" && Math.abs(oRight - gLeft) < TOL && overlapY) return false;
                    if (side === "right" && Math.abs(oLeft - gRight) < TOL && overlapY) return false;
                }
                return true;
            }

            var topExposed = groupSideExposed("top");
            var bottomExposed = groupSideExposed("bottom");
            var leftExposed = groupSideExposed("left");
            var rightExposed = groupSideExposed("right");

            // ---- Vẽ 1 tick ----
            var layer = doc.activeLayer;
            function drawLine(x1, y1, x2, y2) {
                var l = layer.pathItems.add();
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

            for (var k = 0; k < children.length; k++) {
                var item = children[k];
                var ib = item.geometricBounds;
                var iLeft = ib[0], iTop = ib[1], iRight = ib[2], iBottom = ib[3];

                // ---- TOP ----
                if (topExposed && Math.abs(iTop - gTop) < TOL) {
                    var tLineBottom = iTop + GAP_SUBJECT_TB;
                    var tLineTop = tLineBottom + VLINE_LEN;
                    drawLine(iLeft, tLineTop, iLeft, tLineBottom);
                    drawLine(iRight, tLineTop, iRight, tLineBottom);
                    var newTop = tLineTop + GAP_EDGE_TB;
                    topArtEdge = (topArtEdge === null) ? newTop : Math.max(topArtEdge, newTop);
                    madeAny = true;
                }

                // ---- BOTTOM ----
                if (bottomExposed && Math.abs(iBottom - gBottom) < TOL) {
                    var bLineTop = iBottom - GAP_SUBJECT_TB;
                    var bLineBottom = bLineTop - VLINE_LEN;
                    drawLine(iLeft, bLineTop, iLeft, bLineBottom);
                    drawLine(iRight, bLineTop, iRight, bLineBottom);
                    var newBottom = bLineBottom - GAP_EDGE_TB;
                    bottomArtEdge = (bottomArtEdge === null) ? newBottom : Math.min(bottomArtEdge, newBottom);
                    madeAny = true;
                }

                // ---- LEFT ----
                if (leftExposed && Math.abs(iLeft - gLeft) < TOL) {
                    var lLineRight = iLeft - GAP_SUBJECT_LR;
                    var lLineLeft = lLineRight - HLINE_LEN;
                    drawLine(lLineLeft, iTop, lLineRight, iTop);
                    drawLine(lLineLeft, iBottom, lLineRight, iBottom);
                    var newLeft = lLineLeft - GAP_EDGE_LR;
                    leftArtEdge = (leftArtEdge === null) ? newLeft : Math.min(leftArtEdge, newLeft);
                    madeAny = true;
                }

                // ---- RIGHT ----
                if (rightExposed && Math.abs(iRight - gRight) < TOL) {
                    var rLineLeft = iRight + GAP_SUBJECT_LR;
                    var rLineRight = rLineLeft + HLINE_LEN;
                    drawLine(rLineLeft, iTop, rLineRight, iTop);
                    drawLine(rLineLeft, iBottom, rLineRight, iBottom);
                    var newRight = rLineRight + GAP_EDGE_LR;
                    rightArtEdge = (rightArtEdge === null) ? newRight : Math.max(rightArtEdge, newRight);
                    madeAny = true;
                }
            }

            if (!madeAny) {
                alert("Cả 4 cạnh của nhóm đều đang giáp với đối tượng khác, không có mark nào được tạo.");
                return;
            }

            // ---- Resize artboard ----
            var abIdx = doc.artboards.getActiveArtboardIndex();
            var ab = doc.artboards[abIdx];
            var abRect = ab.artboardRect.slice();

            if (topArtEdge !== null) abRect[1] = topArtEdge;
            if (bottomArtEdge !== null) abRect[3] = bottomArtEdge;
            if (leftArtEdge !== null) abRect[0] = leftArtEdge;
            if (rightArtEdge !== null) abRect[2] = rightArtEdge;

            ab.artboardRect = abRect;

            alert("Đã tạo xong crop mark theo từng item và cập nhật kích thước artboard.");
        }

    })();