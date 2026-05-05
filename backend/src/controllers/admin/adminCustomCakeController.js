/**
 * ADMIN CUSTOM CAKE CONTROLLER
 * ─────────────────────────────────────────────────────────────────────────────
 * GET    /admin/custom-cakes           → Danh sách tất cả request
 * GET    /admin/custom-cakes/:id       → Chi tiết
 * PUT    /admin/custom-cakes/:id/quote → Báo giá
 * PUT    /admin/custom-cakes/:id/accept→ Chấp nhận + TRỪ KHO (transaction)
 * PUT    /admin/custom-cakes/:id/reject→ Từ chối
 * PUT    /admin/custom-cakes/:id/start → Bắt đầu làm (in_progress)
 * PUT    /admin/custom-cakes/:id/complete → Hoàn thành
 */

import mongoose from "mongoose";
import CustomCakeRequest from "../../models/CustomCakeRequest.js";
import CustomCakeImage from "../../models/CustomCakeImage.js";
import User from "../../models/User.js";
import { deductIngredients } from "../customCakeController.js";

// ═══════════════════════════════════════════════════════════════════════════════
// GET /admin/custom-cakes
// ═══════════════════════════════════════════════════════════════════════════════
export const getAllCustomCakeRequests = async (req, res) => {
  try {
    const { status, userId } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (userId) filter.user = userId;

    const requests = await CustomCakeRequest.find(filter)
      .populate("user", "displayName email phone")
      .sort({ createdAt: -1 });

    res.json(requests);
  } catch (error) {
    console.error("getAllCustomCakeRequests error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// GET /admin/custom-cakes/:id
// ═══════════════════════════════════════════════════════════════════════════════
export const getCustomCakeDetail = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findById(req.params.id).populate(
      "user",
      "displayName email phone",
    );

    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    const images = await CustomCakeImage.find({ customRequest: request._id });
    res.json({ request, images });
  } catch (error) {
    console.error("getCustomCakeDetail error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /admin/custom-cakes/:id/quote — Admin báo giá
// Body: { price, note }
// ═══════════════════════════════════════════════════════════════════════════════
export const quoteCustomCake = async (req, res) => {
  try {
    const { price, note } = req.body;
    const request = await CustomCakeRequest.findById(req.params.id);
    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    request.quotedPrice = price;
    request.adminNote = note;
    request.status = "quoted";
    await request.save();

    res.json({ message: "Đã báo giá cho khách" });
  } catch (error) {
    console.error("quoteCustomCake error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /admin/custom-cakes/:id/accept
// Chấp nhận đơn → TRỪ KHO (transaction) → chuyển sang accepted
// ═══════════════════════════════════════════════════════════════════════════════
export const acceptCustomCake = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const request = await CustomCakeRequest.findById(req.params.id).session(
      session,
    );
    if (!request) {
      await session.abortTransaction();
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });
    }

    if (!["pending", "quoted"].includes(request.status)) {
      await session.abortTransaction();
      return res
        .status(400)
        .json({ message: "Không thể chấp nhận đơn ở trạng thái này" });
    }

    // Trừ kho nguyên liệu (transaction)
    if (!request.inventoryDeducted) {
      await deductIngredients(
        request.size,
        request.toppings ?? [],
        session,
        request._id.toString(),
      );
      request.inventoryDeducted = true;
    }

    request.status = "accepted";
    request.adminNote = req.body.note ?? request.adminNote;
    await request.save({ session });

    await session.commitTransaction();
    res.json({ message: "Đã chấp nhận đơn và trừ kho nguyên liệu" });
  } catch (error) {
    await session.abortTransaction();
    console.error("acceptCustomCake error:", error);
    res.status(500).json({ message: "Lỗi hệ thống: " + error.message });
  } finally {
    session.endSession();
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /admin/custom-cakes/:id/reject — Từ chối
// Body: { reason }
// ═══════════════════════════════════════════════════════════════════════════════
export const rejectCustomCake = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findById(req.params.id);
    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    request.status = "rejected";
    request.adminNote = req.body.reason || "Không thể thực hiện yêu cầu";
    await request.save();

    res.json({ message: "Đã từ chối yêu cầu bánh" });
  } catch (error) {
    console.error("rejectCustomCake error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /admin/custom-cakes/:id/start — Bắt đầu làm bánh
// ═══════════════════════════════════════════════════════════════════════════════
export const startCustomCake = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findById(req.params.id);
    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    if (request.status !== "accepted") {
      return res
        .status(400)
        .json({ message: "Chỉ có thể bắt đầu khi đơn đã được chấp nhận" });
    }

    request.status = "in_progress";
    await request.save();

    res.json({ message: "Bắt đầu làm bánh" });
  } catch (error) {
    console.error("startCustomCake error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};

// ═══════════════════════════════════════════════════════════════════════════════
// PUT /admin/custom-cakes/:id/complete — Hoàn thành
// ═══════════════════════════════════════════════════════════════════════════════
export const completeCustomCake = async (req, res) => {
  try {
    const request = await CustomCakeRequest.findById(req.params.id);
    if (!request)
      return res.status(404).json({ message: "Yêu cầu không tồn tại" });

    request.status = "completed";
    await request.save();

    res.json({ message: "Đã hoàn thành bánh custom" });
  } catch (error) {
    console.error("completeCustomCake error:", error);
    res.status(500).json({ message: "Lỗi hệ thống" });
  }
};
